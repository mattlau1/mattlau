# About
- This is the backend for my personal website, deployed on AWS Lambda via the serverless framework (https://www.serverless.com/)
- Short links (`mattlau.dev/<code>`) are resolved server-side by `GET /r/:code` with a 302, so Discord and other link previewers embed the destination

# Running the Backend
- Use Node.js 16 `nvm use 16` and enter `npm run dev` to start the backend

# Setup Instructions (for myself)
- Local vs Lambda mode is detected automatically (`AWS_LAMBDA_FUNCTION_NAME`)
- Check the CORS origin URL in `app.ts`
- Optional `SITE_URL` env var: where unknown short codes redirect (default `https://www.mattlau.dev`)
- The backend stores data in DynamoDB. `serverless deploy` creates the tables and passes their names to the
  function as `SHORT_URLS_TABLE` and `RATE_LIMITS_TABLE`; no `env.json` is needed.
- For a locally hosted backend, set `SHORT_URLS_TABLE` and `RATE_LIMITS_TABLE` to deployed table names and
  provide AWS credentials and region (for example `AWS_REGION=ap-southeast-2`).
- Use Serverless Framework v3 only (`npx serverless@3`), never v4.

# Abuse & cost protection
- Concurrency is capped by the account's Lambda quota (10 on this account). Reserving concurrency
  at deploy time fails while the quota is 10, because AWS keeps at least 10 unreserved; the kill switch
  below sets and clears reserved concurrency at runtime instead.
- `/shorten` is rate limited in DynamoDB (rate-limits table, items auto-expire via TTL):
  `SHORTEN_LIMIT_PER_IP_HOURLY` (default 20) and `SHORTEN_LIMIT_GLOBAL_DAILY` (default 200).
- Links to `mattlau.dev`, the API's own host and API Gateway URLs are rejected (redirect loops).
  Add more with `BLOCKED_HOSTS` (comma separated).
- Request bodies are capped at 4 KB and URLs at 2048 characters; Lambda timeout is 6 s; logs expire after 14 days.

# Reserved codes and instant replies
- `POST /api/codes/reserve` (bot token only, `{ "count": 1..50 }`) returns `{ codes, expiresAt }`: unbound
  rows that expire through the table TTL (`reservationExpiresAt`) after 30 days. At most about 200 reservations
  may be outstanding (unbound, unexpired); past that the route answers `429`. Rate limits: 30/hour, 200/day.
- `POST /api/shorten` from the bot may add `code` (a reserved code) and `mediaPending: true`. Binding is
  idempotent for the same link; a code bound to another link, unreserved or expired answers `409`. A bind
  that expects media sets `mediaPendingUntil` to now + 10 s and clears it once the video is stored.
- `GET /api/ping` answers `204` without touching DynamoDB, so the bot can warm the Lambda.
- A crawler or visitor that opens an unbound reserved code (whatever its age) or a link still awaiting media
  waits at most 4 s, then gets what is stored. The video appears only if it is stored before the 4 s cap and
  before `mediaPendingUntil`. Every such wait counts against a daily cap of 600 waits (`pending-wait#<day>`
  in RateLimitsTable); once spent, pending codes answer at once. Pending responses are never cached: the
  route sends `Cache-Control: no-store`, CloudFront's backend cache policy has `MinTTL: 0`, and no embed is
  saved while media is pending.
- Cost: waits add no invocations. The cap bounds them at 600 x 4 s x 0.25 GB = 600 GB-s a day,
  18,000 GB-s a month: inside Lambda's 400,000 GB-s free allowance, and about $0.30 at list price without it.
  Polling uses provisioned RCU, so it adds no charge.

# Scrubbing stored links
- `POST /shorten` stores only canonical links: X and Instagram posts are rebuilt from their ids, other X and Instagram links are stored with query and fragment removed, and other hosts have known tracking parameters removed. To clean rows stored earlier, run the owner-only script with the table env set: `npm run build && node scripts/scrub-stored-urls.mjs`.
- It is a dry run that prints counts only (never URLs). Add `--apply` to rewrite changed rows in place (short codes keep working, cached embeds are cleared) and `--apply --resolve-shares` to also resolve Instagram `/share/` rows once; otherwise those are only flagged.

# Deploying behind CloudFront
The backend has no API Gateway. `app` is a Lambda Function URL with `authorizer: aws_iam`, so only
CloudFront (Origin Access Control, SigV4) can invoke it; direct calls get 403.

Deploy order:
1. `npx serverless@3 deploy` (no parameters). Note the `BackendFunctionUrl` stack output.
2. Create the CloudFront distribution with that URL as a Lambda function URL origin and an OAC of
   type `lambda`. CloudFront gives you the distribution ARN.
3. Grant CloudFront permission to invoke, either by redeploying with the ARN
   `npx serverless@3 deploy --param="cloudFrontDistributionArn=arn:aws:cloudfront::<account>:distribution/<id>"`
   or with the two CLI grants below (use one method, not both):
```
aws lambda add-permission --region ap-southeast-2 --function-name mattlau-backend-dev-app \
  --statement-id AllowCloudFrontInvokeFunctionUrl --action lambda:InvokeFunctionUrl \
  --principal cloudfront.amazonaws.com --source-arn <distribution ARN> --function-url-auth-type AWS_IAM
aws lambda add-permission --region ap-southeast-2 --function-name mattlau-backend-dev-app \
  --statement-id AllowCloudFrontInvokeFunction --action lambda:InvokeFunction \
  --principal cloudfront.amazonaws.com --source-arn <distribution ARN>
```
Behaviours that route to this origin (`/r/*`, `/shorten`, `/clicks/*`, `/`):
- Origin request policy `Managed-AllViewerExceptHostHeader` (id `b689b0a8-53d0-40ab-baf2-68738e2966ac`).
  It forwards every viewer header except `Host` (a Function URL needs its own host) plus the
  CloudFront viewer-location headers, including `CloudFront-Viewer-Address` and `User-Agent`
  (needed for crawler detection).
- Cache policy `Managed-CachingOptimized` on every behaviour (the Free plan allows no custom policies). Its key
  is the path only and its minimum TTL is 1 s, so CloudFront may reuse a response for up to 1 s despite
  `Cache-Control: no-store`. The router sends crawlers to `/r/<code>/` and everyone else to `/r/<code>`; both
  match `GET /r/:code`, so a crawler's HTML and a browser's 302 never share a cache key. Only GET and HEAD are
  cached, so `POST /shorten` and its per-IP 429 are never replayed to another viewer. Cached `/clicks/:code` and
  redirects can be up to 1 s stale, and clicks served from cache are not counted.
- All HTTP methods allowed for `/shorten`. With OAC, POST bodies must be signed: the browser must send the
  SHA-256 hex digest of the body in the `x-amz-content-sha256` header.
- Map a 429 from the origin (kill switch engaged) to a friendly error page.

Client IP for rate limiting is `CloudFront-Viewer-Address` (port stripped, IPv6 reduced to its /64),
falling back to the first `X-Forwarded-For` entry, then the socket address. Requests only reach Lambda
through CloudFront (IAM auth), and CloudFront sets `CloudFront-Viewer-Address` itself, so a viewer cannot
choose the value that is used. The `X-Forwarded-For` fallback is client-controllable (CloudFront appends
the real address after anything the viewer sent) and is only reached when the primary header is missing.

# Flat-cost design
Target: stay inside AWS always-free allowances (hard $1/month), even under a flood.
- DynamoDB uses provisioned capacity with auto scaling off. The always-free tier is 25 RCU and 25 WCU per
  region, GSIs included:

  | Object | RCU | WCU |
  | --- | --- | --- |
  | ShortUrlsTable | 14 | 11 |
  | ShortUrlsTable `fullURL-index` | 4 | 3 |
  | RateLimitsTable | 3 | 8 |
  | Total (free: 25 / 25) | 21 | 22 |

  Sizing: an item is the URL (up to 2 KB) plus a stored embed (up to about 5 KB), and a write costs 1 WCU per
  KB, so a click (UpdateItem) costs 1 to 7 WCU: 11 WCU is at least 1.5 clicks/s sustained in the worst case
  and about 10/s typically, with 300 s of burst credit on top. A crawler hit is one strongly consistent
  GetItem (at most 2 RCU), so 14 RCU is 7 crawler hits/s. A hit on a pending code polls every 250 ms for at
  most 4 s (at most 17 reads); the SDK error from a throttled poll is swallowed and the last row is kept. Embed saves are capped at 300 a day by the
  fetch budget. The index is keys-only and is only written when a link is created. RateLimitsTable takes two
  small UpdateItems per `/shorten` (about 4 shortens/s at 8 WCU) and one conditional UpdateItem per embed
  fetch. The spare 4 RCU / 3 WCU keeps the total under the free limit. Exhausted capacity returns `503` with
  `Retry-After` (the embed path falls back to a 302 instead); the SDK retries once (`AWS_MAX_ATTEMPTS=2`).
- Kill switch: alarms `mattlau-backend-dev-invocations-burst` (at least 120 invocations in 60 s) and
  `mattlau-backend-dev-invocations-sustained` (at least 250 invocations in 3600 s) invoke the
  `killSwitch` Lambda, which sets the backend's reserved concurrency to 0 (Function URL then answers 429).
  An EventBridge Scheduler schedule re-enables it daily at 03:00 Australia/Sydney by calling
  `DeleteFunctionConcurrency` directly. Thresholds live under `custom.killSwitch` in `serverless.yml`.
  The kill role may only call `lambda:PutFunctionConcurrency` on the backend function.
- Free allowances: CloudWatch includes 10 standard-resolution alarm metrics a month
  (https://aws.amazon.com/cloudwatch/pricing/); EventBridge Scheduler includes 14,000,000 invocations a month
  (https://aws.amazon.com/eventbridge/pricing/); Lambda includes 1M requests and 400,000 GB-s a month.
- Caveat: under a flood the account's 10 concurrent executions can be taken by the backend, so the
  asynchronous alarm invocation of the kill Lambda may be throttled and retried by Lambda until a slot frees.
  Raising the account concurrency quota above 10 removes the contention.
- Cost guard (stages with the `costGuard: enabled` param; only `e2e` by default, so prod gets no extra
  action): two always-armed triggers that invoke the same `killSwitch` Lambda. Do not disable their
  actions for a big test run; disable the burst or sustained alarm instead and raise
  `custom.costGuard` if a run legitimately needs more.
  - `mattlau-backend-e2e-invocations-ceiling`: at least 2,500 invocations in 3600 s. At about
    $0.0017 per 1,000 invocations (256 MB, ~220 ms average, requests, GB-s and log ingestion at list
    price), 2,500 an hour for a whole day is about $0.10, ten times under the budget below.
  - `mattlau-backend-e2e-account-daily-cost`: an AWS Budgets daily COST budget of $1 for the whole
    account (no cost allocation tag is active, so it cannot be scoped to the stage), credits and refunds
    excluded, ACTUAL above 100% publishes to the `mattlau-backend-e2e-cost-guard` SNS topic, which
    invokes the kill Lambda. Budgets data refreshes up to three times a day, 8 to 12 hours apart
    (https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html), so this
    catches slow leaks and spend outside Lambda, not floods. Budgets without actions are free
    (https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/).
  - The daily re-enable schedule also clears a cost-guard kill.

Manual re-enable (and the check that it is engaged):
```
aws lambda delete-function-concurrency --region ap-southeast-2 --function-name mattlau-backend-dev-app
aws lambda get-function-concurrency --region ap-southeast-2 --function-name mattlau-backend-dev-app
```
Manual kill:
```
aws lambda put-function-concurrency --region ap-southeast-2 --function-name mattlau-backend-dev-app --reserved-concurrent-executions 0
```
