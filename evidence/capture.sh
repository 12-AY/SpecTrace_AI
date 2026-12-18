#!/usr/bin/env bash
# Captures real HTTP transcripts (status line, headers, body) for the evidence folders.
# usage: evidence/capture.sh <output dir>
# Needs a running API on $API (default http://localhost:3000) with the dev seed, WEB_ORIGIN=http://localhost:4173, and curl and jq.
# Set RATE_API to a second API started with AUTH_RATE_LIMIT=10 to also capture the 429.
# Cookie values are masked in the saved files; the database is a throw-away CI database.
set -u
API=${API:-http://localhost:3000}
OUT=${1:-evidence}
PW=${SEED_DEMO_PASSWORD:-Demo!pass-dev-only-1}
PID=00000000-0000-4000-8000-000000000100
JARS=$(mktemp -d)
mkdir -p "$OUT/http" "$OUT/validation"

head_lines() { echo "date: $(date -u +%FT%TZ)"; echo "commit: $(git rev-parse --short HEAD)"; echo "node: $(node -v)"; }
mask() { sed -E 's/(^[Ss]et-[Cc]ookie: [^=]+=)[^;]+/\1<masked>/'; }

# call <file> <jar> <method> <path> [json body]   (sends the CSRF header)
call() {
  local file=$1 jar=$2 method=$3 path=$4 body=${5:-}
  : >> "$JARS/$jar"
  {
    head_lines
    if [ -n "$body" ]; then echo "command: curl -si -X $method $API$path -H 'content-type: application/json' -H 'x-requested-with: evidence' -d '$body'"; else echo "command: curl -si -X $method $API$path -H 'x-requested-with: evidence'"; fi
    echo "-----"
    if [ -n "$body" ]; then
      curl -si -X "$method" "$API$path" -b "$JARS/$jar" -c "$JARS/$jar" -H 'content-type: application/json' -H 'x-requested-with: evidence' -d "$body"
    else
      curl -si -X "$method" "$API$path" -b "$JARS/$jar" -c "$JARS/$jar" -H 'x-requested-with: evidence'
    fi
    echo
  } | mask > "$file"
  echo "$(grep -m1 '^HTTP' "$file" | tr -d '\r') <- $file"
}
login() { curl -s -o /dev/null -X POST "$API/api/auth/login" -c "$JARS/$1" -H 'content-type: application/json' -H 'x-requested-with: evidence' -d "{\"email\":\"$1@spectrace.test\",\"password\":\"$PW\"}"; }
jqget() { curl -s "$API$2" -b "$JARS/$1" -H 'x-requested-with: evidence'; }

for u in owner re qa reviewer qarev outsider; do login $u; done

# --- http/: success and access-control responses
call "$OUT/http/login-200.txt" login-ok POST /api/auth/login "{\"email\":\"re@spectrace.test\",\"password\":\"$PW\"}"
call "$OUT/http/login-wrong-password-401.txt" login-bad POST /api/auth/login '{"email":"re@spectrace.test","password":"not-the-password"}'
call "$OUT/http/no-session-401.txt" anon GET /api/projects
call "$OUT/http/requirements-list-200.txt" re GET "/api/projects/$PID/requirements?pageSize=5"
call "$OUT/http/requirement-not-found-404.txt" re GET /api/requirements/00000000-0000-4000-8000-00000000ffff
TITLE="Evidence requirement $(date +%s)"
BODY="{\"title\":\"$TITLE\",\"statement\":\"The system shall do the thing.\",\"criteria\":[{\"text\":\"The thing is done\"},{\"text\":\"The thing is logged\"}]}"
call "$OUT/http/requirement-create-201.txt" re POST "/api/projects/$PID/requirements" "$BODY"
call "$OUT/http/forbidden-role-403.txt" qa POST "/api/projects/$PID/requirements" "$BODY"
call "$OUT/http/non-member-project-403-or-404.txt" outsider GET "/api/projects/$PID/requirements"
{
  head_lines
  echo "command: curl -si -X POST $API/api/projects/$PID/requirements (no x-requested-with header)"
  echo "-----"
  curl -si -X POST "$API/api/projects/$PID/requirements" -b "$JARS/re" -H 'content-type: application/json' -d "$BODY"
  echo
} | mask > "$OUT/http/missing-csrf-header.txt"
for origin in http://localhost:4173 http://evil.example; do
  name=$(echo "$origin" | sed -E 's#https?://##; s#[^a-z0-9]+#-#g')
  {
    head_lines
    echo "command: curl -si -X OPTIONS $API/api/projects -H 'Origin: $origin' -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type,x-requested-with'"
    echo "-----"
    curl -si -X OPTIONS "$API/api/projects" -H "Origin: $origin" -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type,x-requested-with'
    echo
  } > "$OUT/http/cors-preflight-$name.txt"
done

# --- validation/: server-side refusals of input the browser would also refuse
call "$OUT/validation/blank-fields-400.txt" re POST "/api/projects/$PID/requirements" '{"title":"","statement":"","criteria":[]}'
call "$OUT/validation/duplicate-title-409.txt" re POST "/api/projects/$PID/requirements" "$BODY"
TCID=$(jqget qarev "/api/projects/$PID/test-cases?search=AI%20draft%201&lifecycle=active" | jq -r '.items[0].id')
VID=$(jqget qarev "/api/test-cases/$TCID" | jq -r '.currentVersion.id')
call "$OUT/validation/self-review-403.txt" qarev POST "/api/test-case-versions/$VID/reviews" '{"decision":"approved"}'
call "$OUT/validation/reject-without-feedback-400.txt" reviewer POST "/api/test-case-versions/$VID/reviews" '{"decision":"rejected"}'
call "$OUT/validation/unknown-field-or-bad-type-400.txt" re POST "/api/projects/$PID/requirements" '{"title":123,"statement":"s","criteria":"no"}'

# --- 429 from a second API instance with AUTH_RATE_LIMIT=10
if [ -n "${RATE_API:-}" ]; then
  {
    head_lines
    echo "command: 12 x curl -si -X POST $RATE_API/api/auth/login (wrong password), same client address"
    echo "-----"
    for i in $(seq 1 12); do
      code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$RATE_API/api/auth/login" -H 'content-type: application/json' -H 'x-requested-with: evidence' -d '{"email":"re@spectrace.test","password":"wrong"}')
      echo "attempt $i: $code"
    done
    echo "----- the 13th response in full:"
    curl -si -X POST "$RATE_API/api/auth/login" -H 'content-type: application/json' -H 'x-requested-with: evidence' -d '{"email":"re@spectrace.test","password":"wrong"}'
    echo
  } > "$OUT/validation/rate-limit-429.txt"
fi
echo "done"
