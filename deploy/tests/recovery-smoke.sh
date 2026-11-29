#!/usr/bin/env bash
# Only the public template and synthetic records enter this disposable rehearsal.
set -Eeuo pipefail
[[ $EUID == 0 && ${GITHUB_ACTIONS:-} == true && ${GITHUB_RUN_ID:-} =~ ^[1-9][0-9]*$ ]] || exit 2
mode=${1:-local}
[[ $mode == local || $mode == snapshot || $mode == recover ]] || exit 2
cd "$(dirname "$0")/../.."
if [[ $mode == local ]]; then
  GITHUB_SHA=${GITHUB_SHA:-$(git rev-parse HEAD)}
else
  handoff="${RUNNER_TEMP:?}/cyris-recovery-handoff/fixture.tar.gz.gpg"
fi
[[ ${GITHUB_SHA:-} =~ ^[a-f0-9]{40}$ ]] || exit 2

# The archived Compose file refers to the same installation path on the replacement
# machine. Atomic mkdir refuses any previous or symlinked installation at that path.
stage="/tmp/cyris-recovery-${GITHUB_RUN_ID}"
boot=$(sha256sum /proc/sys/kernel/random/boot_id | cut -d ' ' -f1)
fixture="${GITHUB_RUN_ID}-${GITHUB_SHA}"
export COMPOSE_PROJECT_NAME="recovery-${GITHUB_RUN_ID}"
if [[ $mode == recover ]]; then
  [[ ${SOURCE_BOOT_HASH:-} =~ ^[a-f0-9]{64}$ && $SOURCE_BOOT_HASH != "$boot" ]] || { echo 'A different runner is required for recovery.' >&2; exit 1; }
  [[ ${ARCHIVE_SHA256:-} =~ ^[a-f0-9]{64}$ && -f $handoff && ! -L $handoff ]] || exit 1
  [[ $(sha256sum "$handoff" | cut -d ' ' -f1) == "$ARCHIVE_SHA256" ]] || { echo 'Recovery artifact checksum mismatch.' >&2; exit 1; }
  COMPOSE_PROJECT_NAME+="-restore"
fi
existing=$(docker ps -aq --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME")
[[ -z $existing ]] || { echo 'Recovery project already exists.' >&2; exit 1; }
mkdir -m 0700 -- "$stage"
export CYRIS_ETC_DIR="$stage/etc" CYRIS_OPT_DIR="$stage/opt" CYRIS_VAR_DIR="$stage/data" CYRIS_BACKUPS_DIR="$stage/backups"
compose=(docker compose -f "$CYRIS_OPT_DIR/docker-compose.yml" --env-file "$CYRIS_ETC_DIR/cyris.env")
cleanup() {
  if [[ -f $CYRIS_OPT_DIR/docker-compose.yml ]]; then
    "${compose[@]}" down --remove-orphans
  fi
  rm -rf -- "$stage"
}
trap cleanup EXIT
mkdir -p "$CYRIS_ETC_DIR" "$CYRIS_OPT_DIR/docker/postgres" "$CYRIS_VAR_DIR" "$CYRIS_BACKUPS_DIR"
install -m 0600 deploy/cyris.env.template "$CYRIS_ETC_DIR/cyris.env"
cp docker/postgres/01-init-pgvector.sql "$CYRIS_OPT_DIR/docker/postgres/"
cp deploy/release-manifest.json "$CYRIS_OPT_DIR/"
sed -e "s|/var/lib/cyris/|$CYRIS_VAR_DIR/|g" -e "s|/opt/cyris/|$CYRIS_OPT_DIR/|g" -e "s|/etc/cyris/|$CYRIS_ETC_DIR/|g" -e 's|^    name: cyris-internal$|    name: ${COMPOSE_PROJECT_NAME}|' -e '/^    container_name:/d' deploy/compose.prod.yml > "$CYRIS_OPT_DIR/docker-compose.yml"

sql() { "${compose[@]}" exec -T postgres psql -U cyris -d cyris -Atq -v ON_ERROR_STOP=1 -c "$1"; }
object() {
  "${compose[@]}" run --rm --no-deps -T --entrypoint /bin/sh minio-init -ec '
    mc alias set probe http://minio:9000 "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null
    mc "$1" "probe/$S3_AUDIT_BUCKET/recovery-check"
  ' sh "$1"
}
redis() { "${compose[@]}" exec -T redis redis-cli "$@"; }
typesense_fixture() {
  python3 deploy/tests/typesense-recovery-probe.py "$COMPOSE_PROJECT_NAME" "$("${compose[@]}" ps -q typesense)" "$1" "$fixture"
}
assert_services() {
  # Exact cardinality also checks that an uncommitted writer never appeared.
  [[ $(sql "select value || ':' || fixture from recovery_check") == "$1:$fixture" ]]
  [[ $(object cat) == "$1:$fixture" ]]
  [[ $(redis get recovery-check) == "$1:$fixture" ]]
}
public_fixture_key() {
  # Public, reproducible CI test material for this run only. Each host provisions
  # it locally. No CI credential or escrowed installation key is shipped.
  (umask 077; printf 'CYRIS disposable recovery v1 %s\n' "$fixture" | sha256sum | cut -d ' ' -f1 > "$CYRIS_ETC_DIR/backup.key")
}
start_writer() {
  # Reach an observable uncommitted PostgreSQL write before the real backup
  # quiesces the stack. Its row must never be visible on either restored host.
  "${compose[@]}" exec -d -e PGAPPNAME=cyris-recovery-writer postgres psql -U cyris -d cyris -v ON_ERROR_STOP=1 \
    -c "begin; insert into recovery_check values ('uncommitted','$fixture'); select pg_sleep(300); commit"
  for _ in {1..20}; do
    if [[ $(sql "select count(*) from pg_stat_activity where application_name='cyris-recovery-writer' and wait_event='PgSleep'") == 1 ]]; then return; fi
    sleep 1
  done
  echo 'The synthetic writer did not reach its uncommitted transaction.' >&2
  return 1
}

if [[ $mode == recover ]]; then
  # No service has started on this host and the newly allocated data root is empty.
  [[ -z $(ls -A "$CYRIS_VAR_DIR") ]]
  public_fixture_key
  deploy/cyrisctl backup verify "$handoff"
  deploy/cyrisctl restore "$handoff" --force
  "${compose[@]}" up -d --wait --wait-timeout 180 postgres redis typesense minio
  assert_services before
  typesense_fixture assert-before
  echo 'Fresh runner recovered the run-specific database, object, Redis key and searchable index.'
  exit 0
fi

"${compose[@]}" up -d --wait --wait-timeout 180 postgres redis typesense minio
"${compose[@]}" run --rm --no-deps -T minio-init
sql "create table recovery_check(value text, fixture text); insert into recovery_check values ('before','$fixture')"
printf '%s' "before:$fixture" | object pipe
redis set recovery-check "before:$fixture"
typesense_fixture seed
typesense_fixture assert-before
start_writer
deploy/cyrisctl backup
deploy/cyrisctl backup verify
sql "update recovery_check set value='after'"
printf '%s' "after:$fixture" | object pipe
redis set recovery-check "after:$fixture"
typesense_fixture mutate
assert_services after
typesense_fixture assert-after
archive=("$CYRIS_BACKUPS_DIR"/backup_*.tar.gz.gpg)
[[ ${#archive[@]} == 1 && -f ${archive[0]} ]]
deploy/cyrisctl restore "${archive[0]}" --force
assert_services before
typesense_fixture assert-before
echo 'Random-key local rollback verified PostgreSQL, MinIO, Redis and Typesense fixture data.'
if [[ $mode == local ]]; then exit 0; fi

# Keep the random-key rehearsal local. Export only a new encrypted snapshot of
# these synthetic records for the independent runner; never export the key.
public_fixture_key
start_writer
export CYRIS_BACKUPS_DIR="$stage/transfer-backup"
deploy/cyrisctl backup
transfer=("$CYRIS_BACKUPS_DIR"/backup_*.tar.gz.gpg)
[[ ${#transfer[@]} == 1 && -f ${transfer[0]} && ! -e $handoff && ! -L $handoff ]]
install -m 0644 -- "${transfer[0]}" "$handoff"
