#!/usr/bin/env bash
# One-time synthetic seed and boot check. No workload or artifact publication.
set -euo pipefail

fail() { printf 'CYRIS load-stack boot: %s\n' "$*" >&2; exit 1; }
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted &&
   "${RUNNER_OS:-}" == Linux && "${RUNNER_ARCH:-}" == X64 ]] ||
  fail 'requires a disposable GitHub-hosted Linux x64 runner'

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
d=(docker --host unix:///var/run/docker.sock)
unset DOCKER_CONTEXT DOCKER_HOST DOCKER_TLS_VERIFY DOCKER_CERT_PATH
version=$("${d[@]}" version --format '{{.Server.Version}}')
if [[ -f .env ]]; then fail 'refusing checkout with a .env file'; fi

export CYRIS_LOAD_API_IMAGE=cyris-upgrade-candidate-api:local
export CYRIS_LOAD_WORKER_IMAGE=cyris-upgrade-candidate-worker:local
api_image=$("${d[@]}" image inspect --format '{{.Id}}' "$CYRIS_LOAD_API_IMAGE")
worker_image=$("${d[@]}" image inspect --format '{{.Id}}' "$CYRIS_LOAD_WORKER_IMAGE")
export CYRIS_LOAD_PG_PASSWORD=$(openssl rand -hex 24)
export CYRIS_LOAD_TYPESENSE_KEY=$(openssl rand -hex 24)
export CYRIS_LOAD_S3_USER="load$(openssl rand -hex 8)"
export CYRIS_LOAD_S3_PASSWORD=$(openssl rand -hex 24)
export CYRIS_LOAD_MASTER_KEY=$(openssl rand -hex 32)
unset COMPOSE_ENV_FILES COMPOSE_FILE COMPOSE_PROFILES COMPOSE_PROJECT_NAME
project="cyris-load-$(openssl rand -hex 12)"
compose=("${d[@]}" compose --env-file /dev/null -p "$project" -f deploy/tests/load-smoke.compose.json)

# Use a private file for transient command output; never print config, health
# response, container logs or generated credentials to the public job log.
umask 077
private_dir=$(mktemp -d "${RUNNER_TEMP:?runner temp is required}/cyris-load-boot.XXXXXXXX")
cleanup() {
  result=$?
  trap - EXIT
  if [[ "${started:-false}" == true ]]; then
    if ! timeout 60s "${compose[@]}" down --volumes >"$private_dir/cleanup.log" 2>&1; then
      printf '%s\n' 'CYRIS load-stack boot: project cleanup failed' >&2
      result=1
    fi
  fi
  rm -rf -- "$private_dir"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
run_step() {
  local label=$1
  shift
  printf 'CYRIS load-stack boot: %s\n' "$label"
  "$@" >"$private_dir/current.log" 2>&1 || fail "$label failed"
}
printf 'Tested checkout: %s; Docker: %s; vCPU: %s\n' "$(git rev-parse HEAD)" "$version" "$(nproc)"
df -h --output=avail .
grep -m1 "^MemTotal:" /proc/meminfo
run_step 'validate expanded Compose model' "${compose[@]}" config --quiet
started=true
run_step 'start four isolated stores' timeout 240s "${compose[@]}" up -d --wait --wait-timeout 90 postgres redis typesense storage
run_step 'create both private buckets' timeout 60s "${compose[@]}" run --rm --no-deps -T storage-init
run_step 'migrate fresh database' timeout 120s "${compose[@]}" run --rm --no-deps -T api node dist/scripts/db-migrate.js
printf '%s\n' 'CYRIS load-stack boot: seed and verify private four-role fixture'
seed_status=0
timeout 180s "${compose[@]}" run --rm --no-deps -T api node --input-type=module - \
  < deploy/tests/load-stack-seed.mjs >"$private_dir/current.log" 2>&1 || seed_status=$?
# Report only fixed progress markers; never print the raw log.
grep -Ex 'seed: (config accepted|loopback listeners ready|ordinary seeder finished|private fixture verified)' \
  "$private_dir/current.log" || true
[[ "$seed_status" -eq 0 ]] && grep -Fxq 'seed: private fixture verified' "$private_dir/current.log" ||
  fail 'private synthetic fixture could not be verified'
run_step 'start exact API and worker' timeout 120s "${compose[@]}" up -d --no-deps --pull never api worker

for role in api worker; do
  id=$("${compose[@]}" ps -q "$role")
  expected=$api_image
  [[ "$role" != worker ]] || expected=$worker_image
  [[ "$("${d[@]}" inspect --format '{{.State.Running}} {{.Image}}' "$id")" == "true $expected" ]] ||
    fail "expected local $role is not running"
done

printf '%s\n' 'CYRIS load-stack boot: wait for readiness inside the API container'
timeout 70s "${compose[@]}" exec -T api curl --silent --fail --noproxy '*' \
  --retry 20 --retry-all-errors --retry-delay 2 --retry-max-time 55 --max-time 4 \
  http://127.0.0.1:4000/health/ready >"$private_dir/readiness.json" 2>"$private_dir/current.log" ||
  fail 'isolated API never became ready'
run_step 'confirm all four core dependency states' node -e '
  const fs = require("node:fs");
  const ready = JSON.parse(fs.readFileSync(process.argv[1]));
  if (ready.status !== "ok" || !["postgres", "redis", "typesense", "storage"]
      .every(key => ready.dependencies?.[key]?.status === "up")) process.exit(1);
' "$private_dir/readiness.json"
[[ "$("${d[@]}" inspect --format '{{.State.Running}}' "$("${compose[@]}" ps -q worker)")" == true ]] ||
  fail 'worker stopped while API became ready'
printf '%s\n' 'CYRIS load-stack boot: seed verified; core ready and local worker process running. No workload or drain measurement.'
