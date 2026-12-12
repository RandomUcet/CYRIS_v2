#!/usr/bin/env bash
# One-time synthetic diagnostic. No raw-data or artifact publication.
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
seed_container="$project-seed"
compose=("${d[@]}" compose --env-file /dev/null -p "$project" -f deploy/tests/load-smoke.compose.json)

# Use a private file for transient command output; never print config, health
# response, container logs or generated credentials to the public job log.
umask 077
private_dir=$(mktemp -d "${RUNNER_TEMP:?runner temp is required}/cyris-load-boot.XXXXXXXX")
cleanup() {
  result=$?
  trap - EXIT
  if [[ "${seed_created:-false}" == true ]]; then
    if ! timeout 30s "${d[@]}" rm -f "$seed_container" >"$private_dir/seed-cleanup.log" 2>&1; then
      printf '%s\n' 'CYRIS load-stack boot: seed container cleanup failed' >&2
      result=1
    fi
  fi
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
seed_created=true
timeout 180s "${compose[@]}" run --name "$seed_container" --no-deps -T api node --input-type=module - \
  < deploy/tests/load-stack-seed.mjs >"$private_dir/current.log" 2>&1 || seed_status=$?
# Report only fixed progress markers; never print the raw log.
grep -Ex 'seed: (config accepted|loopback listeners ready|ordinary seeder finished|private fixture verified)' \
  "$private_dir/current.log" || true
[[ "$seed_status" -eq 0 ]] && grep -Fxq 'seed: private fixture verified' "$private_dir/current.log" ||
  fail 'private synthetic fixture could not be verified'
run_step 'transfer private fixture file without streaming tokens to logs' "${d[@]}" cp \
  "$seed_container:/tmp/cyris-load-seed-result/fixture.json" "$private_dir/fixture.json"
[[ -s "$private_dir/fixture.json" && "$(stat -c %a "$private_dir/fixture.json")" == 600 ]] ||
  fail 'private runner fixture missing or too accessible'
run_step 'remove the completed seeder container' "${d[@]}" rm "$seed_container"
seed_created=false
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
printf '%s\n' 'CYRIS load-stack boot: seed verified; core ready and local worker process running.'
[[ -s "$private_dir/fixture.json" ]] || fail 'private fixture stream was empty'
install -m 0600 deploy/tests/load-stack-run.mjs "$private_dir/load-stack-run.mjs"
install -m 0600 scripts/load-benchmark.mjs "$private_dir/load-benchmark.mjs"
revision=$(git rev-parse HEAD)
tar -C "$private_dir" -cf "$private_dir/inputs.tar" fixture.json load-stack-run.mjs load-benchmark.mjs
processed_before=$(timeout 8s "${compose[@]}" exec -T postgres psql --no-psqlrc --username=benchmark --dbname=cyris_load_benchmark --tuples-only --no-align --set=ON_ERROR_STOP=1 --command   "SELECT count(*) FROM outbox_events WHERE status = 'PROCESSED';" 2>"$private_dir/current.log") ||
  fail 'could not check worker queue before the diagnostic'
[[ "$processed_before" =~ ^[0-9]+$ ]] || fail 'unreadable baseline for worker queue'
diagnostic_status=0
timeout 470s "${compose[@]}" exec -T api sh -ec '
  umask 077
  root=$(mktemp -d)
  cleanup_inputs() { rm -rf -- "$root"; }
  trap cleanup_inputs 0
  mkdir "$root/scripts"
  ln -s /app/packages "$root/packages"
  cd "$root/scripts"
  tar -xf - --no-same-owner --no-same-permissions
  node load-stack-run.mjs "$1"
' -- "$revision" <"$private_dir/inputs.tar" >"$private_dir/current.log" 2>&1 || diagnostic_status=$?
grep -Ex 'measurement: (100 actors; repeat=[12]; requests=[0-9]+; errors=[0-9]+; p95_ms=[0-9]+(\.[0-9]+)?; capped=[01]|both repeats verified)|diagnostic failure: (core readiness|synthetic journey preflight|benchmark harness)' "$private_dir/current.log" || true
[[ "$diagnostic_status" -eq 0 ]] && grep -Fxq 'measurement: both repeats verified' "$private_dir/current.log" ||
  fail '100-actor measured run failed or missing repeated evidence'
for ((attempt=1; attempt<=24; attempt++)); do
  outbox=$(timeout 8s "${compose[@]}" exec -T postgres psql --no-psqlrc --username=benchmark --dbname=cyris_load_benchmark --tuples-only --no-align --set=ON_ERROR_STOP=1 --command "
    SELECT count(*) FILTER (WHERE status IN ('PENDING','PROCESSING')),
           count(*) FILTER (WHERE status = 'FAILED'),
           count(*) FILTER (WHERE status = 'PROCESSED')
    FROM outbox_events;" 2>"$private_dir/current.log") || fail 'could not check isolated worker queue'
  [[ "$outbox" =~ ^([0-9]+)\|([0-9]+)\|([0-9]+)$ ]] || fail 'unreadable worker queue counts'
  [[ "${BASH_REMATCH[2]}" == 0 ]] || fail 'synthetic worker queue has failures'
  if [[ "${BASH_REMATCH[1]}" == 0 && "${BASH_REMATCH[3]}" -gt "$processed_before" ]]; then
    printf 'diagnostic: worker processed=%s; pending=0; failed=0\n' $(( BASH_REMATCH[3] - processed_before ))
    break
  fi
  [[ "$attempt" -lt 24 ]] || fail 'worker queue processing or drain not confirmed'
  sleep 2
done
[[ "$("${d[@]}" inspect --format '{{.State.Running}}' "$("${compose[@]}" ps -q worker)")" == true ]] ||
  fail 'worker stopped during diagnostic'
