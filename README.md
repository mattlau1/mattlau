# Matthew's Personal Website
## https://mattlau.dev/
Frontend & backend for my personal website!

## Tech Stack
### Frontend
- React.js
- TypeScript
- Tailwind
- Amazon CloudFront (Free flat-rate plan), S3, AWS WAF

### Backend
- TypeScript
- Express.js
- MongoDB
- AWS Lambda
- Amazon S3

### Prerequisites
- Node.js 16 or later must be installed

### Beautiful Diagram
![Infrastructure](docs/infrastructure.png)

## Deploy

One CloudFront distribution on the Free flat-rate plan serves everything at `https://www.mattlau.dev`. Templates are in `infra/` and the stacks must be created in `us-east-1`.

| Path | Origin | Cache |
| --- | --- | --- |
| `/api/*` (router strips `/api`) | backend Lambda Function URL (OAC) | none |
| `/<code>` single segment, no dot (router rewrites to `/r/<code>`) | backend Lambda Function URL (OAC) | none |
| `/`, unknown nested paths | S3 `index.html` (router selects the S3 origin) | none |
| `/about`, `/shorten`, `/projects/*` | S3 `index.html` | managed CachingOptimized |
| `*.*` (assets, `/static/*`, `/docs/*`, favicon, manifest) | S3 file | managed CachingOptimized |

The Free plan allows 5 behaviours, 5 WAF rules, managed policies only and no custom rule groups. WAF rules: per-IP and global rate limits on backend paths, plus a per-IP limit on everything. Limits are stack parameters; the global backend limit is what caps the backend bill under a flood.

### First deploy
1. Backend: deploy the Lambda Function URL with `AuthType: AWS_IAM` and note its host.
2. `aws cloudformation deploy --region us-east-1 --stack-name mattlau-cert --template-file infra/certificate.yaml`. It waits for validation: read the CNAME with `aws acm describe-certificate --region us-east-1` and add it at the DNS host (Squarespace).
3. `aws cloudformation deploy --region us-east-1 --stack-name mattlau-site --template-file infra/site.yaml --capabilities CAPABILITY_NAMED_IAM --parameter-overrides CertificateArn=<arn> BackendFunctionUrlHost=<host>`. Add `GitHubOidcProviderArn=<arn>` if the account already has the GitHub OIDC provider. Set `SubscribeToFreePlan=false` and subscribe in the console (CloudFront, the distribution, choose Free) if the account is not eligible for the API.
4. Backend: add `lambda:InvokeFunctionUrl` and `lambda:InvokeFunction` permissions for `cloudfront.amazonaws.com` with `aws:SourceArn` set to the `DistributionArn` output.
5. Set the repository variables `SITE_BUCKET`, `DISTRIBUTION_ID` and `AWS_DEPLOY_ROLE_ARN` from the stack outputs, then run the Deploy frontend workflow.
6. Change the `www` CNAME at Squarespace to the `DistributionDomainName` output. The apex `mattlau.dev` stays on Squarespace forwarding to `www`.
7. Run `infra/smoke.sh https://www.mattlau.dev <short-code>`.
8. After a day of clean traffic delete the Amplify app and the API Gateway stage.

Pushes to `main` that touch `frontend/` build, sync to S3 and invalidate through the deploy role (GitHub OIDC, trusted for `main` only).
