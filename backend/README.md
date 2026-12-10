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
- Check backend environment variables
- Check REACT_APP_API environment variable for frontend
- For a locally hosted backend, create a `.env` file with your MongoDB URI inside (`URI=<URI>`). Don't forget to specify which DB to connect to: `.../<DBName>?retryWrites`
```
URI="<URI>"
```
- For a serverless backend (AWS), create an `env.json` file with `URI` as a key instead:
```json
{
    "URI": "<URI>"
}
```
- Deploy with `serverless deploy` after configuration.

# Abuse & cost protection
- `reservedConcurrency: 5` in `serverless.yml` caps concurrent Lambdas (and MongoDB connections).
  New AWS accounts can have a total concurrency quota of 10, which makes reserving any fail the deploy:
  check with `aws lambda get-account-settings` (`ConcurrentExecutions` should be well above 15).
- `/shorten` is rate limited in MongoDB (`ratelimits` collection, auto-expiring):
  `SHORTEN_LIMIT_PER_IP_HOURLY` (default 20) and `SHORTEN_LIMIT_GLOBAL_DAILY` (default 200).
- Links to `mattlau.dev`, the API's own host and API Gateway URLs are rejected (redirect loops).
  Add more with `BLOCKED_HOSTS` (comma separated).
- Request bodies are capped at 4 KB and URLs at 2048 characters; Lambda timeout is 6 s; logs expire after 14 days.

# Short link redirects (Amplify)
Short links stay at `mattlau.dev/<code>`, but must be redirected before the React app loads
(link previewers don't run JavaScript). Apply the rules in `frontend/amplify-rewrites.json`
after replacing `YOUR_API_DOMAIN` with the backend's domain:
```
aws amplify update-app --app-id <APP_ID> --custom-rules file://frontend/amplify-rewrites.json
```
Rule order matters: site pages and static files first, then `/<code>` -> backend, then the SPA fallback.
Any new single-segment page (e.g. `/contact`) needs its own rule above `/<code>`.
If the rules are missing, the React `/:shortURL` route still forwards to the backend as a fallback.
