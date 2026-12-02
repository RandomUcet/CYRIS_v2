#!/usr/bin/env bash

# ==============================================================================
# CYRIS v2 — Clean Ubuntu Server 24.04 LTS Acceptance Verification Script
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

log_step() {
  printf '\n\033[1;36m[ACCEPTANCE STEP %s]\033[0m %s\n' "$1" "$2"
}

log_pass() {
  printf '  \033[1;32m✓ PASS:\033[0m %s\n' "$1"
}

log_fail() {
  printf '  \033[1;31m✗ FAIL:\033[0m %s\n' "$1" >&2
  exit 1
}

# Sourceable helpers permit isolated tests without installing anything.
usage() {
  printf '%s\n' 'Usage: sudo bash scripts/verify-ubuntu-acceptance.sh --disposable-host' \
    'Installs CYRIS twice. Run ONLY on a fresh, disposable Ubuntu 24.04 host.' \
    'Never run on production or an existing CYRIS installation.'
}

verify_host_os() {
  local os_file="$1"
  [[ -f "$os_file" ]] || log_fail "Cannot verify host OS: os-release missing"
  (
    unset ID VERSION_ID
    # shellcheck source=/dev/null
    . "$os_file"
    [[ "${ID:-}" == ubuntu && "${VERSION_ID:-}" == 24.04 ]]
  ) || log_fail "Host must be Ubuntu 24.04 LTS; no OS bypass is permitted"
}

assert_clean_paths() {
  local path
  for path in "$@"; do
    if [[ -e "$path" || -L "$path" ]]; then
      log_fail "Existing installation path detected: $path. Use a fresh disposable host."
    fi
  done
}

verify_private_config() {
  local file="$1" metadata
  [[ -f "$file" && ! -L "$file" ]] || log_fail "Configuration must be a regular, non-symlink file: $file"
  metadata="$(stat -c '%a:%u:%g' -- "$file")" || log_fail "Cannot verify configuration ownership and mode"
  [[ "$metadata" == '600:0:0' ]] || log_fail "Configuration must have mode 0600 and root:root ownership (found $metadata)"
}

main() {
  if [[ $# -eq 1 && ( "$1" == --help || "$1" == -h ) ]]; then
    usage
    return 0
  fi
  if [[ $# -ne 1 || "$1" != --disposable-host ]]; then
    usage >&2
    log_fail "Explicit --disposable-host acknowledgement required"
  fi
  [[ "$EUID" -eq 0 ]] || log_fail "Run as root on the disposable host"
  verify_host_os /etc/os-release
  assert_clean_paths /opt/cyris /etc/cyris /var/lib/cyris /var/backups/cyris /usr/local/bin/cyrisctl

  echo "=================================================================="
  echo "  CYRIS v2 — Ubuntu Server 24.04 LTS Acceptance Test Suite        "
  echo "=================================================================="

  # ------------------------------------------------------------------------------
  # STEP 1: Verify Host Environment
  # ------------------------------------------------------------------------------
  log_step "1/7" "Verifying host operating system and release"
  log_pass "Verified host is Ubuntu 24.04 LTS"

  # ------------------------------------------------------------------------------
  # STEP 2: Execute Official Installer (Idempotency Test)
  # ------------------------------------------------------------------------------
  log_step "2/7" "Executing ./deploy/install.sh (First Run)"
  cd "${REPO_DIR}"
  ./deploy/install.sh --yes
  verify_private_config /etc/cyris/cyris.env
  FIRST_CONFIG_DIGEST="$(sha256sum /etc/cyris/cyris.env)"
  log_pass "Installer first run completed successfully"

  log_step "2b/7" "Executing ./deploy/install.sh (Second Run - Idempotency)"
  ./deploy/install.sh --yes
  verify_private_config /etc/cyris/cyris.env
  [[ "$(sha256sum /etc/cyris/cyris.env)" == "$FIRST_CONFIG_DIGEST" ]] || log_fail "Second installation changed existing configuration"
  unset FIRST_CONFIG_DIGEST
  log_pass "Second installation completed and preserved configuration bytes and permissions"

  # ------------------------------------------------------------------------------
  # STEP 3: Verify Linux Production Directory Hierarchy
  # ------------------------------------------------------------------------------
  log_step "3/7" "Verifying production directories and permissions"
  for dir in /opt/cyris /opt/cyris/bin /etc/cyris /var/lib/cyris /var/backups/cyris; do
    if [[ -d "$dir" ]]; then
      log_pass "Directory exists: $dir"
    else
      log_fail "Directory missing: $dir"
    fi
  done

  verify_private_config /etc/cyris/cyris.env
  log_pass "Configuration file mode 0600, root:root ownership verified"

  # ------------------------------------------------------------------------------
  # STEP 4: Verify cyrisctl CLI Installation
  # ------------------------------------------------------------------------------
  log_step "4/7" "Verifying cyrisctl CLI tool"
  if [[ -x /usr/local/bin/cyrisctl ]]; then
    log_pass "cyrisctl installed in /usr/local/bin/cyrisctl"
  else
    log_fail "cyrisctl missing or not executable in /usr/local/bin/cyrisctl"
  fi

  cyrisctl --help > /dev/null
  log_pass "cyrisctl --help executes cleanly"

  # ------------------------------------------------------------------------------
  # STEP 5: Verify Configuration Validation (No Default Dev Passwords)
  # ------------------------------------------------------------------------------
  log_step "5/7" "Running 'cyrisctl config check'"
  cyrisctl config check
  log_pass "cyrisctl config check completed successfully"

  # ------------------------------------------------------------------------------
  # STEP 6: Verify Backups & Diagnostics Subsystem
  # ------------------------------------------------------------------------------
  log_step "6/7" "Verifying backups command surface"
  cyrisctl backups
  log_pass "cyrisctl backups executes cleanly"

  cyrisctl diagnostics
  log_pass "cyrisctl diagnostics completed (archive contents not audited by this check)"

  # ------------------------------------------------------------------------------
  # STEP 7: Verify Fast Doctor Sanity Check
  # ------------------------------------------------------------------------------
  log_step "7/7" "Running 'cyrisctl doctor' sanity check"
  cyrisctl doctor
  log_pass "cyrisctl doctor executed successfully"

  echo ""
  echo "=================================================================="
  echo "  ✓ INSTALLATION ACCEPTANCE CHECKS COMPLETED SUCCESSFULLY!           "
  echo "=================================================================="
  echo "  Application readiness, production recovery and load require separate checks."
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
