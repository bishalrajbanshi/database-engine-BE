#!/usr/bin/env bash
# Sync Postman Local environment from .env (or defaults) and regenerate the collection.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ROOT}/.env"
OUT_YAML="${ROOT}/postman/environments/Local.environment.yaml"

# Defaults
API_HOST="${API_HOST:-http://localhost:3000}"
PORT="${PORT:-3000}"
ATHLETE_EMAIL="${ATHLETE_EMAIL:-athlete.demo@mystriide.local}"
ATHLETE_PASSWORD="${ATHLETE_PASSWORD:-ChangeMe123!}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@mystriide.local}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-ChangeMe123!}"

if [[ -f "${ENV_FILE}" ]]; then
  # shellcheck disable=SC1090
  set -a
  # Parse simple KEY=VALUE lines (no export required)
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" =~ ^[[:space:]]*# ]] && continue
    [[ -z "${line// }" ]] && continue
    if [[ "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]]; then
      key="${BASH_REMATCH[1]}"
      val="${BASH_REMATCH[2]}"
      val="${val%\"}"; val="${val#\"}"
      val="${val%\'}"; val="${val#\'}"
      export "$key=$val"
    fi
  done < "${ENV_FILE}"
  set +a
fi

if [[ -n "${PORT:-}" ]]; then
  API_HOST="${API_HOST:-http://localhost:${PORT}}"
fi
if [[ "${API_HOST}" != http* ]]; then
  API_HOST="http://localhost:${PORT}"
fi

BASE_URL="${API_HOST%/}/api/v1"

export API_HOST BASE_URL ATHLETE_EMAIL ATHLETE_PASSWORD ADMIN_EMAIL ADMIN_PASSWORD

mkdir -p "$(dirname "${OUT_YAML}")"

cat > "${OUT_YAML}" <<EOF
name: Local
values:
  - key: apiHost
    value: '${API_HOST}'
    enabled: true
    type: default
    description: Server root (health check)
  - key: baseUrl
    value: '${BASE_URL}'
    enabled: true
    type: default
    description: API v1 base URL
  - key: athleteEmail
    value: '${ATHLETE_EMAIL}'
    enabled: true
    type: default
  - key: athletePassword
    value: '${ATHLETE_PASSWORD}'
    enabled: true
    type: secret
  - key: adminEmail
    value: '${ADMIN_EMAIL}'
    enabled: true
    type: default
  - key: adminPassword
    value: '${ADMIN_PASSWORD}'
    enabled: true
    type: secret
  - key: accessToken
    value: ''
    enabled: true
    type: secret
  - key: refreshToken
    value: ''
    enabled: true
    type: secret
  - key: userId
    value: ''
    enabled: true
    type: default
  - key: countryId
    value: ''
    enabled: true
    type: default
  - key: sportId
    value: ''
    enabled: true
    type: default
  - key: kycId
    value: ''
    enabled: true
    type: default
  - key: guardianConsentId
    value: ''
    enabled: true
    type: default
  - key: opportunityId
    value: ''
    enabled: true
    type: default
EOF

echo "Wrote ${OUT_YAML}"
echo "  apiHost=${API_HOST}"
echo "  baseUrl=${BASE_URL}"

POSTMAN_JSON_ONLY=1 node "${ROOT}/scripts/generate-postman-collection.mjs"

if command -v postman >/dev/null 2>&1; then
  postman environment lint "${OUT_YAML}" --fail-severity warning 2>/dev/null || true
  postman collection lint "${ROOT}/postman/collections/MyStriide API" --fail-severity warning 2>/dev/null || true
fi

echo ""
echo "Import into Postman:"
echo "  ${ROOT}/postman/MyStriide-API.postman_collection.json"
echo "Optional environment:"
echo "  ${ROOT}/postman/MyStriide-Local.postman_environment.json"
echo "Run folders Step 00 → Step 09 (Step 01 Login athlete first)."
