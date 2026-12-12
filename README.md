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
| `/api/*` (router strips `/api`) | backend Lambda Function URL (OAC) | managed CachingOptimized, backend sends `no-store` so 1 s at most |
| `/<code>` single segment, no dot (router rewrites humans to `/r/<code>` and crawlers to `/r/<code>/`) | backend Lambda Function URL (OAC) | managed CachingOptimized, 1 s at most |
| `/`, unknown nested paths | S3 `index.html` (router selects the S3 origin) | managed CachingOptimized, one cache entry |
| `/about`, `/shorten`, `/projects/*` | S3 `index.html` | managed CachingOptimized, one cache entry |
| `*.*` (assets, `/static/*`, `/docs/*`, favicon, manifest) | S3 file, only if listed in the router allowlist, otherwise 404 from the router | managed CachingOptimized |

Every behaviour uses the managed CachingOptimized policy (path-only cache key; custom cache policies are not available on the Free plan). The router answers 404 for any path with a dot that is not a file in the current build and 405 for non-GET/HEAD requests to S3 paths, so unknown URLs never reach S3. Crawlers and humans hitting a short code use different origin paths so their responses never share a cache entry (`CRAWLER_UA` in `infra/router/router.js` must equal the one in `backend/src/routes/redirect.ts`; `npm test` in `infra/` checks it).

The allowlist is generated from `frontend/build` by `infra/router/generate.js` on every deploy and published with `aws cloudfront update-function` and `publish-function` before the cache invalidation. The function must stay under the 10 KB CloudFront Functions limit and the generator fails if it does not. The stack template carries the same router with an empty allowlist so it deploys before the first workflow run; a stack update resets the allowlist until the next frontend deploy, so `infra/deploy.sh` is the only way to update the stack: it reruns the Deploy frontend workflow afterwards.

The Free plan allows 5 behaviours, 5 WAF rules, managed policies only and no custom rule groups. WAF has one rule, `site-per-ip`: at most 1000 requests per 5 minutes per IP on every path (stack parameter `SitePerIpLimit`). The backend's own DynamoDB rate limits and the kill switch in `backend/serverless.yml` cap the backend bill under a flood.

### Updating the stack
Run `infra/deploy.sh` (needs AWS credentials and an authenticated `gh`). It updates `mattlau-site` with every parameter unchanged, waits, then runs the Deploy frontend workflow on `main` and waits for it. Never update the stack any other way.

### First deploy
1. Backend: deploy the Lambda Function URL with `AuthType: AWS_IAM` and note its host.
2. `aws cloudformation deploy --region us-east-1 --stack-name mattlau-cert --template-file infra/certificate.yaml`. It waits for validation: read the CNAME with `aws acm describe-certificate --region us-east-1` and add it at the DNS host (Squarespace).
3. `CERTIFICATE_ARN=<arn> BACKEND_HOST=<host> infra/deploy.sh` creates `mattlau-site`; add `OIDC_PROVIDER_ARN=<arn>` if the account already has the GitHub OIDC provider, and `SUBSCRIBE_TO_FREE_PLAN=false` (then subscribe in the console: CloudFront, the distribution, choose Free) if the account is not eligible for the API. The frontend workflow step fails until step 5 sets the repository variables; set them and rerun the Deploy frontend workflow.
4. Backend: add `lambda:InvokeFunctionUrl` and `lambda:InvokeFunction` permissions for `cloudfront.amazonaws.com` with `aws:SourceArn` set to the `DistributionArn` output.
5. Set the repository variables `SITE_BUCKET`, `DISTRIBUTION_ID`, `AWS_DEPLOY_ROLE_ARN` and `ROUTER_FUNCTION_NAME` from the stack outputs `SiteBucketName`, `DistributionId`, `DeployRoleArn` and `RouterFunctionName` (the workflow skips deploying while any is unset), then run the Deploy frontend workflow.
6. Change the `www` CNAME at Squarespace to the `DistributionDomainName` output. The apex `mattlau.dev` stays on Squarespace forwarding to `www`.
7. Run `infra/smoke.sh https://www.mattlau.dev <short-code>`.
8. After a day of clean traffic delete the Amplify app and the API Gateway stage.

Pushes to `main` that touch `frontend/` build, sync to S3 and invalidate through the deploy role (GitHub OIDC, trusted for `main` only).

### Bot shorten token
A trusted bot can call `POST /api/shorten` with an `x-bot-token` header to use its own global buckets (`BOT_SHORTEN_LIMIT_HOURLY`, default 60, and `BOT_SHORTEN_LIMIT_DAILY`, default 300) instead of the public limits; a wrong token gets 401. The backend deploy reads the token from the SSM SecureString `/mattlau/bot-shorten-token` in `ap-southeast-2` (create it with `aws ssm put-parameter --region ap-southeast-2 --type SecureString --name /mattlau/bot-shorten-token --value <token>`), so the deploying credentials need `ssm:GetParameter` on it. Redeploy the backend after creating or rotating it. While the parameter is missing the bot path is off and any request carrying the header gets 401.
