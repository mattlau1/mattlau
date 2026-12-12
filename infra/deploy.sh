#!/usr/bin/env bash
set -euo pipefail

REGION=us-east-1
STACK=mattlau-site
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TEMPLATE="$ROOT/infra/site.yaml"

fail() {
  echo "deploy.sh: $1" >&2
  exit 1
}

command -v aws >/dev/null || fail "aws CLI not found"
command -v gh >/dev/null || fail "gh CLI not found"

if aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" >/dev/null 2>&1; then
  parameters=$(grep -oE '^  [A-Za-z0-9]+:$' <(sed -n '/^Parameters:/,/^[A-Z][A-Za-z]*:/p' "$TEMPLATE") | tr -d ' :' | awk '{print "ParameterKey=" $1 ",UsePreviousValue=true"}')
  [ -n "$parameters" ] || fail "no parameters found in $TEMPLATE"
  output=$(aws cloudformation update-stack --region "$REGION" --stack-name "$STACK" \
    --template-body "file://$TEMPLATE" --capabilities CAPABILITY_NAMED_IAM \
    --parameters $parameters 2>&1) || {
    case "$output" in
      *"No updates are to be performed"*) echo "stack already up to date" ;;
      *) fail "update-stack failed: $output" ;;
    esac
  }
  aws cloudformation wait stack-update-complete --region "$REGION" --stack-name "$STACK" \
    || fail "stack update did not complete"
else
  : "${CERTIFICATE_ARN:?set CERTIFICATE_ARN to create the stack}"
  : "${BACKEND_HOST:?set BACKEND_HOST to create the stack}"
  overrides=("CertificateArn=$CERTIFICATE_ARN" "BackendFunctionUrlHost=$BACKEND_HOST")
  [ -z "${OIDC_PROVIDER_ARN:-}" ] || overrides+=("GitHubOidcProviderArn=$OIDC_PROVIDER_ARN")
  [ -z "${SUBSCRIBE_TO_FREE_PLAN:-}" ] || overrides+=("SubscribeToFreePlan=$SUBSCRIBE_TO_FREE_PLAN")
  aws cloudformation deploy --region "$REGION" --stack-name "$STACK" --template-file "$TEMPLATE" \
    --capabilities CAPABILITY_NAMED_IAM --parameter-overrides "${overrides[@]}" \
    || fail "stack creation failed"
fi

gh workflow run "Deploy frontend" --ref main || fail "could not start the Deploy frontend workflow"
sleep 10
run_id=$(gh run list --workflow "Deploy frontend" --branch main --limit 1 --json databaseId --jq '.[0].databaseId')
[ -n "$run_id" ] || fail "could not find the Deploy frontend run"
gh run watch "$run_id" --exit-status || fail "Deploy frontend workflow failed: the site assets are missing until it passes"
echo "deploy complete"
