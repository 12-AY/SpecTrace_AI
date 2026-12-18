#!/usr/bin/env bash
# Follows the README setup from a clean checkout with Docker Compose, then the restart persistence demo (NFR-REL-003).
# Run from the repository root on a machine with Docker. Writes one transcript to stdout.
set -u
export PS4='+ '
step() { echo; echo "### $*"; }
step "date / commit / node / docker"
date -u +%FT%TZ; git rev-parse --short HEAD; node -v; docker --version; docker compose version

step "README setup: cp .env.example .env, npm run db:up, build:shared, db:generate, db:deploy, db:seed"
cp .env.example .env
npm run db:up
until [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q postgres)")" = healthy ]; do sleep 2; done
docker compose ps
npm run build:shared && npm run db:generate && npm run db:deploy && npm run db:seed
npm run build -w @spectrace/api

start_api() { (node apps/api/dist/main.js > /tmp/api.log 2>&1 &) ; for i in $(seq 1 30); do curl -sf http://localhost:3000/api/health >/dev/null && return 0; sleep 1; done; echo "API did not start"; tail -20 /tmp/api.log; return 1; }
stop_api() { pkill -f "apps/api/dist/main.js" || true; sleep 1; }
PW=${SEED_DEMO_PASSWORD:-change-me-dev-only}
JAR=$(mktemp)
login() { curl -s -o /dev/null -w 'login status %{http_code}\n' -X POST http://localhost:3000/api/auth/login -c "$JAR" -H 'content-type: application/json' -H 'x-requested-with: evidence' -d "{\"email\":\"re@spectrace.test\",\"password\":\"$PW\"}"; }
PID=00000000-0000-4000-8000-000000000100
TITLE="Restart check $(date +%s)"

step "start the API and check health"
start_api && curl -s http://localhost:3000/api/health; echo

step "create a requirement as re@ and read it back"
login
ID=$(curl -s -X POST "http://localhost:3000/api/projects/$PID/requirements" -b "$JAR" -H 'content-type: application/json' -H 'x-requested-with: evidence' -d "{\"title\":\"$TITLE\",\"statement\":\"Survives a restart.\",\"criteria\":[{\"text\":\"Still there\"}]}" | jq -r .id)
echo "created id: $ID title: $TITLE"
curl -s "http://localhost:3000/api/requirements/$ID" -b "$JAR" | jq '{id, title, status, currentVersionNumber}'

step "stop the API and restart the database container (docker compose restart postgres)"
stop_api
docker compose restart postgres
until [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q postgres)")" = healthy ]; do sleep 2; done
docker compose ps

step "start the API again and read the same requirement"
start_api
login
curl -s "http://localhost:3000/api/requirements/$ID" -b "$JAR" | tee /tmp/after.json | jq '{id, title, status, currentVersionNumber}'
if [ "$(jq -r .title /tmp/after.json)" = "$TITLE" ]; then echo "RESULT: the requirement survived the restart"; else echo "RESULT: FAILED, the requirement is missing"; fi
