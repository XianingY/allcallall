#!/usr/bin/env bash
# infra/test-rate-limiting.sh — verify Nginx / API rate limiting on a non-probe endpoint.
set -euo pipefail

TARGET_URL="${TARGET_URL:-http://localhost/api/v1/app/version-check?platform=ios&version=1.0.0}"
REQUESTS="${REQUESTS:-150}"

docker compose -f infra/docker-compose.yml up -d nginx

echo "Testing rate limiting against ${TARGET_URL} (${REQUESTS} requests)..."
limited=0
for i in $(seq 1 "${REQUESTS}"); do
  response="$(curl -s -o /dev/null -w "%{http_code}" "${TARGET_URL}")"
  echo "Request ${i}: ${response}"
  if [[ "${response}" == "429" || "${response}" == "503" ]]; then
    echo "Rate limiting working — got ${response} on request ${i}"
    limited=1
    break
  fi
done

if [[ "${limited}" -ne 1 ]]; then
  echo "ERROR: sent ${REQUESTS} requests without observing HTTP 429/503" >&2
  exit 1
fi
