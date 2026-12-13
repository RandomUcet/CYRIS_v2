#!/usr/bin/env bash
# Sourced only by disposable CI recovery rehearsals. Never deploys or seeds a user host.
put_workspace_document() {
  "${compose[@]}" run --rm --no-deps -T --entrypoint /bin/sh minio-init -ec '
    mc alias set probe http://minio:9000 "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null
    mc pipe "probe/$S3_BUCKET/documents/restore-workspace/checkpoint.txt"
  '
}
seed_workspace() {
  local hash document_hash document_bytes
  local document=deploy/tests/upgrade-workspace-document.txt
  [[ -s "$stage/workspace-password" ]]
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
