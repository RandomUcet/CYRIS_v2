#!/usr/bin/env bash
# CI-only real published-image upgrade and encrypted rollback rehearsal.
set -Eeuo pipefail
[[ $EUID == 0 && ${GITHUB_ACTIONS:-} == true ]] || exit 2
cd "$(dirname "$0")/../.."
baseline="${1:-}"
mode="${2:-}"
[[ $# -ge 1 && $# -le 2 ]]
[[ -z "$mode" || "$mode" == --same-schema-rebuild ]]
case "$baseline" in
  2.4.22) checksum=2e9832419cdfc5a33d09c79bbbf749bdd212f228135840140685ec0a059311a8; count=35 ;;
  2.5.1) checksum=f4ed8dc43c40a3d72e020b24348a68ba545246a0aaa7b44edc1cc290722abbd4; count=42 ;;
  2.5.2) checksum=ed5b40126d3008a97e1de3a17f7d0dc90e3d027b20b6907e278ecc6f28c04eb9; count=43 ;;
  2.5.3) checksum=20b2e5cb5a145fb69c7c622ce722964a0f26072f50a522e9220aa25023fbc000; count=43 ;;
  2.5.4) checksum=ce7a6e66a0a95f9f0c66d17ccbbf469e8829ac0d97a1088036ec84c0a087f78f; count=45 ;;
  2.5.5) checksum=a1e5628b1ce3a3be592397b7cd3939fa6ce97061dc52f36f6d5fb3604268b111; count=45 ;;
  2.6.0) checksum=35aabdb70d4fd7dbdafad5c4653266c5eca06f1d4b6c74868579c33b0d39befa; count=47 ;;
  2.7.0) checksum=6a7988e524c6834c7de8bae969012835724568806e253529012797e8f1ec8520; count=53 ;;
  *) exit 2 ;;
esac
candidate="$(cat VERSION)"
[[ "$candidate" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
candidate_count="$(python3 -c 'import json; print(len(json.load(open("packages/db/migrations/meta/_journal.json"))["entries"]))')"
[[ "$candidate_count" =~ ^[0-9]+$ && "$candidate_count" -ge "$count" ]]
# The explicit latest-release rebuild mode is CI-only. It allows unchanged
# migrations, not changed migration content with the same number of entries.
if [[ "$mode" == --same-schema-rebuild ]]; then
  [[ "$baseline" == 2.7.0 && "$candidate" == "$baseline" ]]
fi
if [[ "$candidate" == "$baseline" && "$candidate_count" == "$count" ]]; then
  [[ "$mode" == --same-schema-rebuild ]]
  [[ "$(git rev-parse HEAD:packages/db/migrations)" == 468e6c0fb3b4d780b071023ff1b3fb3ec7a273b5 ]]
fi
stage=$(mktemp -d)
export CYRIS_ETC_DIR="$stage/etc" CYRIS_OPT_DIR="$stage/opt" CYRIS_VAR_DIR="$stage/data" CYRIS_BACKUPS_DIR="$stage/backups"
export COMPOSE_PROJECT_NAME="upgrade-${GITHUB_RUN_ID:-$$}-${baseline//./-}"
mkdir -p "$CYRIS_ETC_DIR/api-ca" "$CYRIS_OPT_DIR/docker/postgres" "$CYRIS_VAR_DIR"
cp deploy/cyris.env.template "$CYRIS_ETC_DIR/cyris.env"
chmod 600 "$CYRIS_ETC_DIR/cyris.env"
cp docker/postgres/01-init-pgvector.sql "$CYRIS_OPT_DIR/docker/postgres/"
curl -fsSL --max-time 120 "https://github.com/RandomUcet/CYRIS_v2/releases/download/v$baseline/release-manifest.json" -o "$CYRIS_OPT_DIR/release-manifest.json"
printf '%s  %s\n' "$checksum" "$CYRIS_OPT_DIR/release-manifest.json" | sha256sum --check
python3 - "$CYRIS_ETC_DIR/cyris.env" "$CYRIS_OPT_DIR/release-manifest.json" "$baseline" <<'PY'
import json, pathlib, re, secrets, sys
env, manifest = map(pathlib.Path, sys.argv[1:3])
data = json.loads(manifest.read_text())
assert data["version"] == sys.argv[3]
settings = {"CYRIS_VERSION": data["version"], "CYRIS_WEB_BIND": "127.0.0.1",
            "CYRIS_HTTP_PORT": "13100", "CYRIS_API_PORT": "14100",
            "PUBLIC_WEB_URL": "http://127.0.0.1:13100",
            "CYRIS_MASTER_KEY": secrets.token_hex(32),
            "POSTGRES_PASSWORD": secrets.token_hex(24),
            "TYPESENSE_API_KEY": secrets.token_hex(24),
            "S3_SECRET_KEY": secrets.token_hex(24)}
settings["DATABASE_URL"] = "postgresql://cyris:" + settings["POSTGRES_PASSWORD"] + "@postgres:5432/cyris"
for role in ("api", "worker", "web"):
    image = data["images"][role]
    assert re.fullmatch(r"ghcr\.io/randomucet/cyris-" + role + r"@sha256:[0-9a-f]{64}", image)
    settings["CYRIS_" + role.upper() + "_IMAGE"] = image
lines = [line for line in env.read_text().splitlines() if line.partition("=")[0] not in settings]
env.write_text("\n".join(lines + [f"{k}={v}" for k,v in settings.items()]) + "\n")
PY
sed -e "s|/var/lib/cyris/|$CYRIS_VAR_DIR/|g" -e "s|/opt/cyris/|$CYRIS_OPT_DIR/|g" -e "s|/etc/cyris/|$CYRIS_ETC_DIR/|g" -e "s|^    name: cyris-internal$|    name: $COMPOSE_PROJECT_NAME|" -e '/^    container_name:/d'  deploy/compose.prod.yml > "$CYRIS_OPT_DIR/docker-compose.yml"
compose=(docker compose -f "$CYRIS_OPT_DIR/docker-compose.yml" --env-file "$CYRIS_ETC_DIR/cyris.env")
trap '"${compose[@]}" down --remove-orphans && rm -rf -- "$stage"' EXIT
# Pull immutable baseline images before provisioning the isolated services.
"${compose[@]}" pull api worker web
# Record actual immutable image identities, not only the version string.
declare -A baseline_ids candidate_ids
different=0
for role in api worker web; do
  baseline_ref=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["images"][sys.argv[2]])' "$CYRIS_OPT_DIR/release-manifest.json" "$role")
  baseline_ids[$role]=$(docker image inspect --format '{{.Id}}' "$baseline_ref")
  candidate_ids[$role]=$(docker image inspect --format '{{.Id}}' "cyris-upgrade-candidate-$role:local")
  if [[ "${baseline_ids[$role]}" != "${candidate_ids[$role]}" ]]; then different=1; fi
done
[[ "$different" == 1 ]]
verify_running_images() {
  local phase="$1" role cid actual expected
  for role in api worker web; do
    cid=$("${compose[@]}" ps -q "$role")
    [[ -n "$cid" ]]
    actual=$(docker inspect --format '{{.Image}}' "$cid")
    if [[ "$phase" == candidate ]]; then expected="${candidate_ids[$role]}"; else expected="${baseline_ids[$role]}"; fi
    [[ "$actual" == "$expected" ]]
    printf 'image_identity phase=%s role=%s image=%s\n' "$phase" "$role" "$actual"
  done
}
"${compose[@]}" up -d --wait --wait-timeout 180 postgres redis typesense minio
"${compose[@]}" run --rm --no-deps -T minio-init
sql() { "${compose[@]}" exec -T postgres psql -U cyris -d cyris -Atq -v ON_ERROR_STOP=1 -c "$1"; }
object() {
  "${compose[@]}" run --rm --no-deps -T --entrypoint /bin/sh minio-init -ec '
    mc alias set probe http://minio:9000 "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null
    mc "$1" "probe/$S3_AUDIT_BUCKET/recovery-check"
  ' sh "$1"
}
put_workspace_document() {
  "${compose[@]}" run --rm --no-deps -T --entrypoint /bin/sh minio-init -ec '
    mc alias set probe http://minio:9000 "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null
    mc pipe "probe/$S3_BUCKET/documents/restore-workspace/checkpoint.txt"
  '
}
workspace_probe() {
  [[ "$baseline" != 2.7.0 ]] || python3 deploy/tests/upgrade-workspace-probe.py "$1" "$stage/workspace-password"
}
seed_workspace() {
  [[ "$baseline" == 2.7.0 ]] || return 0
  local hash document_hash document_bytes
  local document=deploy/tests/upgrade-workspace-document.txt
  (umask 077; python3 -c 'import secrets; print(secrets.token_urlsafe(27))' > "$stage/workspace-password")
  hash=$("${compose[@]}" run --rm --no-deps -T --entrypoint node api -e '
    const fs = require("node:fs");
    const { hash, argon2id } = require("argon2");
    hash(fs.readFileSync(0, "utf8").trim(), {type: argon2id})
      .then(value => console.log(value)).catch(() => { process.exitCode = 1; });
  ' < "$stage/workspace-password")
  [[ "$hash" == '$argon2id$'* ]]
  document_hash=$(sha256sum "$document" | cut -d ' ' -f1)
  document_bytes=$(wc -c < "$document")
  "${compose[@]}" exec -T postgres psql -U cyris -d cyris -v ON_ERROR_STOP=1 \
    -v "fixture_hash=$hash" -v "document_hash=$document_hash" -v "document_bytes=$document_bytes" \
    < deploy/tests/upgrade-workspace-fixture.sql
  put_workspace_document < "$document"
}
probe() {
  "${compose[@]}" exec -T api curl -fsS http://127.0.0.1:4000/health/ready >/dev/null
  curl -fsS http://127.0.0.1:13100/api/health | python3 -c 'import json,sys; assert json.load(sys.stdin)["version"]==sys.argv[1]' "$1"
  curl -fsS http://127.0.0.1:13100/ >/dev/null
}
"${compose[@]}" run --rm --no-deps -T api node dist/scripts/db-migrate.js
[[ $(sql 'select count(*) from drizzle.__drizzle_migrations') == "$count" ]]
seed_workspace
sql "insert into events(id,slug,name,status) values ('00000000-0000-4000-8000-000000000001','upgrade-fixture','Upgrade fixture','ARCHIVED');
insert into audit_events(id,event_id,actor_type,action,category) values ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','SYSTEM','upgrade.fixture','administration')"
before=$(sql "select to_jsonb(a)::text from audit_events a where id='00000000-0000-4000-8000-000000000002'")
echo before | object pipe
"${compose[@]}" exec -T redis redis-cli set recovery-check before >/dev/null
"${compose[@]}" up -d --no-deps --wait --wait-timeout 240 api worker web
probe "$baseline"
verify_running_images baseline
workspace_probe baseline
"${compose[@]}" stop api worker web
sql "insert into outbox_events(id,event_type,payload,status) values
 ('00000000-0000-4000-8000-000000000011','notification.email','{\"fixture\":true}','MAIL_QUEUED'),
 ('00000000-0000-4000-8000-000000000012','notification.email','{\"fixture\":true}','MAIL_CHECKING'),
 ('00000000-0000-4000-8000-000000000013','notification.email','{\"fixture\":true}','MAIL_SENDING'),
 ('00000000-0000-4000-8000-000000000014','notification.email','{}','MAIL_ACCEPTED'),
 ('00000000-0000-4000-8000-000000000015','audit.archival','{\"fixture\":true}','PROCESSED')"
deploy/cyrisctl backup
deploy/cyrisctl backup verify
archive=("$CYRIS_BACKUPS_DIR"/backup_*.tar.gz.gpg)
[[ ${#archive[@]} == 1 && -f "${archive[0]}" ]]
python3 - "$CYRIS_ETC_DIR/cyris.env" "$CYRIS_OPT_DIR/release-manifest.json" "$candidate" <<'PY'
import json, pathlib, sys
env, manifest = map(pathlib.Path, sys.argv[1:3])
settings = {"CYRIS_VERSION": sys.argv[3], **{"CYRIS_"+r.upper()+"_IMAGE":"cyris-upgrade-candidate-"+r+":local" for r in ("api","worker","web")}}
lines = [line for line in env.read_text().splitlines() if line.partition("=")[0] not in settings]
env.write_text("\n".join(lines+[f"{k}={v}" for k,v in settings.items()])+"\n")
manifest.write_text(json.dumps({"version":sys.argv[3],"localRehearsal":True}))
PY
"${compose[@]}" run --rm --no-deps -T api node dist/scripts/db-migrate.js
[[ $(sql 'select count(*) from drizzle.__drizzle_migrations') == "$candidate_count" ]]
"${compose[@]}" run --rm --no-deps -T api node dist/scripts/db-status.js --json
"${compose[@]}" up -d --no-deps --wait --wait-timeout 240 api worker web
probe "$candidate"
verify_running_images candidate
workspace_probe candidate
[[ $(sql "select to_jsonb(a)::text from audit_events a where id='00000000-0000-4000-8000-000000000002'") == "$before" ]]
[[ $(object cat) == before ]]
[[ $("${compose[@]}" exec -T redis redis-cli get recovery-check) == before ]]
sql "update events set name='After candidate' where slug='upgrade-fixture'"
echo after | object pipe
if [[ "$baseline" == 2.7.0 ]]; then
  # Change the contents without changing byte length; rollback must restore bytes, not just metadata.
  LC_ALL=C tr '[:alnum:]' 'X' < deploy/tests/upgrade-workspace-document.txt | put_workspace_document
fi
"${compose[@]}" exec -T redis redis-cli set recovery-check after >/dev/null
"${compose[@]}" stop api worker web
deploy/cyrisctl restore "${archive[0]}" --force
"${compose[@]}" up -d --no-deps --wait --wait-timeout 240 api worker web
probe "$baseline"
verify_running_images rollback
[[ $(sql 'select count(*) from drizzle.__drizzle_migrations') == "$count" ]]
"${compose[@]}" run --rm --no-deps -T api node dist/scripts/db-status.js --json
[[ $(sql "select name from events where slug='upgrade-fixture'") == 'Upgrade fixture' ]]
[[ $(sql "select to_jsonb(a)::text from audit_events a where id='00000000-0000-4000-8000-000000000002'") == "$before" ]]
[[ $(object cat) == before ]]
[[ $("${compose[@]}" exec -T redis redis-cli get recovery-check) == before ]]
[[ $(sql "select count(*) from outbox_events where id in ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000013') and status='MAIL_UNKNOWN' and last_error='restored_snapshot' and payload='{}'::jsonb") == 3 ]]
[[ $(sql "select status from outbox_events where id='00000000-0000-4000-8000-000000000014'") == MAIL_ACCEPTED ]]
[[ $(sql "select status from outbox_events where id='00000000-0000-4000-8000-000000000015' and payload='{\"fixture\":true}'::jsonb") == PROCESSED ]]
workspace_probe rollback
echo "Published $baseline -> built $candidate -> encrypted restore $baseline passed."
