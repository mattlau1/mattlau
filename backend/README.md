# About
- This is the backend for my personal website, deployed on AWS Lambda via the serverless framework (https://www.serverless.com/)
- Short links (`mattlau.dev/<code>`) are resolved server-side by `GET /r/:code` with a 302, so Discord and other link previewers embed the destination

# Running the Backend
- Use Node.js 16 `nvm use 16` and enter `npm run dev` to start the backend

# Setup Instructions (for myself)
- Local vs Lambda mode is detected automatically (`AWS_LAMBDA_FUNCTION_NAME`)
- Check the CORS origin URL in `app.ts`
- Optional `SITE_URL` env var: where unknown short codes redirect (default `https://www.mattlau.dev`)
- Follow instructions at https://github.com/dougmoscrop/serverless-http/issues/34#issuecomment-637040059 for API Gateway configuration
- Check domain DNS records (Domain Forwarding to Backend (api.example.com))
- Check REACT_APP_API environment variable for frontend
- The backend stores data in DynamoDB. `serverless deploy` creates the tables and passes their names to the
  function as `SHORT_URLS_TABLE` and `RATE_LIMITS_TABLE`; no `env.json` is needed.
- For a locally hosted backend, set `SHORT_URLS_TABLE` and `RATE_LIMITS_TABLE` to deployed table names and
  provide AWS credentials and region (for example `AWS_REGION=ap-southeast-2`).
- Deploy with `serverless deploy` after configuration.

# Abuse & cost protection
- Concurrency is capped by the account's Lambda quota (10 on this account). Reserving concurrency
  fails the deploy while the quota is 10, because AWS keeps at least 10 unreserved.
- `/shorten` is rate limited in DynamoDB (rate-limits table, items auto-expire via TTL):
  `SHORTEN_LIMIT_PER_IP_HOURLY` (default 20) and `SHORTEN_LIMIT_GLOBAL_DAILY` (default 200).
- Links to `mattlau.dev`, the API's own host and API Gateway URLs are rejected (redirect loops).
  Add more with `BLOCKED_HOSTS` (comma separated).
- Request bodies are capped at 4 KB and URLs at 2048 characters; Lambda timeout is 6 s; logs expire after 14 days.

# Short link redirects (Amplify)
Short links stay at `mattlau.dev/<code>`, but must be redirected before the React app loads
(link previewers don't run JavaScript). Apply the rules in `frontend/amplify-rewrites.json`
(the `/<code>` target is the backend's API Gateway stage URL):
```
aws amplify update-app --region ap-southeast-2 --app-id d25xmy8akb1mzi --custom-rules file://frontend/amplify-rewrites.json
```
Rule order matters: site pages and static files first, then `/<code>` -> backend, then the SPA fallback.
Any new single-segment page (e.g. `/contact`) needs its own rule above `/<code>`.
If the rules are missing, the React `/:shortURL` route still forwards to the backend as a fallback.
