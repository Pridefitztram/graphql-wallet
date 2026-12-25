#!/bin/sh
set -eu
export COMPOSE_PROJECT_NAME="wallet-test-$(date +%s)-$$"
export WALLET_PORT=0 LOCAL_DEMO=false API_TOKEN=test-only
trap 'docker compose down -v --rmi local' EXIT
docker compose up --wait --build
docker compose exec -T app node --input-type=module < tests/api.mjs
docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U postgres -d wallet < tests/reconcile.sql
