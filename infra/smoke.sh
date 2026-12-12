#!/usr/bin/env bash
set -u
base="${1:?usage: smoke.sh https://www.mattlau.dev [short-code]}"
code="${2:-}"
fail=0

check() {
  local label="$1" want="$2"
  shift 2
  local got
  got="$(curl -s -o /dev/null -w '%{http_code}' "$@")"
  if [ "$got" = "$want" ]; then echo "ok   $label $got"; else echo "FAIL $label want $want got $got"; fail=1; fi
}

check home 200 "$base/"
check about 200 "$base/about"
check shorten-page 200 "$base/shorten"
check project 200 "$base/projects/loopmania"
check unknown-nested 200 "$base/no/such/page"
check favicon 200 "$base/favicon.ico"
check manifest 200 "$base/manifest.json"
check pdf 200 "$base/docs/instacook-report.pdf"
check missing-file 404 "$base/nothing.png"
check api-root 200 "$base/api/"
check clicks-unknown 404 "$base/api/clicks/zzzzzzzzzz"
if [ -n "$code" ]; then
  check short-code 302 "$base/$code"
  check short-code-crawler 302 -A "Discordbot/2.0" "$base/$code"
fi
exit "$fail"
