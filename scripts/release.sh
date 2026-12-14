#!/usr/bin/env bash
#
# Release management on the VM. See DEPLOYMENT.md.
#
# GitHub Actions builds the app, uploads it to releases/<name>/ and runs `activate`.
# Nothing is built on the server. You run `rollback` and `list` by hand:
#
#   ~/invoice-builder-backend/current/scripts/release.sh list
#   ~/invoice-builder-backend/current/scripts/release.sh rollback [release-name]
#   ~/invoice-builder-backend/current/scripts/release.sh activate <release-dir>   (used by CI)
#
# Layout on the VM:
#   ~/invoice-builder-backend/
#     .env                       production config, shared by every release
#     releases/<date>-<commit>/  one folder per deploy: dist, node_modules, scripts, .env -> ../../.env
#     current -> releases/...    the live release; the systemd service runs from here

set -euo pipefail

SERVICE="invoice-api"
KEEP_RELEASES=5
UNIT_PATH="/etc/systemd/system/$SERVICE.service"

# This file lives in <app-root>/releases/<name>/scripts/, whichever way it is called.
SCRIPT_DIR="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_ROOT="${APP_ROOT:-$(cd "$SCRIPT_DIR/../../.." && pwd)}"

main() {
  case "${1:-}" in
    activate) shift; activate "$@" ;;
    rollback) shift; rollback "$@" ;;
    list) list ;;
    *)
      echo "Usage: release.sh activate <release-dir> | rollback [release-name] | list" >&2
      exit 2
      ;;
  esac
}

# A release that fails to activate is deleted, so `rollback` can never pick it
# and it doesn't take one of the KEEP_RELEASES places.
DISCARD=""
discard_failed_release() {
  if [[ -n "$DISCARD" ]]; then
    rm -rf -- "$DISCARD"
    echo "!! Deleted the failed release $(basename "$DISCARD")" >&2
  fi
}

# Migrate, switch `current` to the new release, restart and health-check.
# If the new release is unhealthy, switch back to the previous one.
activate() {
  local new previous
  new="$(cd -P "${1:?Usage: release.sh activate <release-dir>}" && pwd)"
  previous="$(live_release)"

  [[ "$(dirname "$new")" == "$APP_ROOT/releases" ]] || fail "$new is not in $APP_ROOT/releases"
  [[ -f "$new/dist/main.js" ]] || fail "$new is not a release (no dist/main.js)"
  if [[ "$new" != "$previous" ]]; then
    DISCARD="$new"
    trap discard_failed_release EXIT
  fi
  [[ -f "$APP_ROOT/.env" ]] || fail "Missing $APP_ROOT/.env (see DEPLOYMENT.md, step 5)"

  echo "==> Activating $(basename "$new")"
  ln -sfn "$APP_ROOT/.env" "$new/.env"

  # Native modules (bcrypt) only load if the release was built for this CPU and OS.
  # Checked before anything changes, so a mismatched build never replaces the live release.
  echo "==> Checking native modules load on $(uname -m)"
  (cd "$new" && node -e "require('bcrypt')") \
    || fail "bcrypt does not load on this VM ($(uname -m)): the CI build machine does not match it (see runs-on in deployment.yml)"

  install_service "$new"

  # A failed migration stops here, before anything is switched: the live release keeps running.
  echo "==> Running migrations"
  (cd "$new" && node node_modules/typeorm/cli.js migration:run -d dist/database/data-source.js)

  switch_to "$new"
  if restart_and_check; then
    DISCARD=""
    prune
    echo "==> Deploy OK: $(basename "$new") is live"
    return 0
  fi

  if [[ -n "$previous" && "$previous" != "$new" ]]; then
    echo "==> Rolling back to $(basename "$previous")"
    switch_to "$previous"
    restart_and_check || echo "!! The previous release is not healthy either"
  else
    # First deploy: there's nothing to go back to, and this release is deleted.
    rm -f "$APP_ROOT/current"
  fi
  fail "Release $(basename "$new") failed its health check"
}

# Switch back to the release before the live one, or to a named release.
rollback() {
  local live target="" release
  live="$(live_release)"
  [[ -n "$live" ]] || fail "No live release"

  if [[ -n "${1:-}" ]]; then
    target="$APP_ROOT/releases/$1"
    [[ -d "$target" ]] || fail "No release named '$1' (see: release.sh list)"
  else
    for release in $(releases); do
      [[ "$release" == "$live" ]] && break
      target="$release"
    done
    [[ -n "$target" ]] || fail "No release older than $(basename "$live") to roll back to"
  fi

  echo "==> Rolling back: $(basename "$live") -> $(basename "$target")"
  echo "    Database migrations are not reverted."
  switch_to "$target"
  restart_and_check || fail "Release $(basename "$target") is not healthy"
  echo "==> Rollback OK: $(basename "$target") is live"
}

list() {
  local live release
  live="$(live_release)"
  for release in $(releases); do
    if [[ "$release" == "$live" ]]; then
      echo "* $(basename "$release")   (live)"
    else
      echo "  $(basename "$release")"
    fi
  done
}

# Install or update the systemd service from the release's unit file.
install_service() {
  local rendered
  rendered="$(sed -e "s#__USER__#$(id -un)#g" -e "s#__APP_ROOT__#$APP_ROOT#g" \
    "$1/scripts/$SERVICE.service")"
  if [[ ! -f "$UNIT_PATH" || "$rendered" != "$(cat "$UNIT_PATH")" ]]; then
    echo "==> Installing $UNIT_PATH"
    printf '%s\n' "$rendered" | sudo tee "$UNIT_PATH" >/dev/null
    sudo systemctl daemon-reload
    sudo systemctl enable --quiet "$SERVICE"
  fi
}

# Atomically point `current` at a release.
switch_to() {
  ln -sfn "$1" "$APP_ROOT/current.tmp"
  mv -Tf "$APP_ROOT/current.tmp" "$APP_ROOT/current"
}

restart_and_check() {
  local url
  url="$(health_url)"
  echo "==> Restarting $SERVICE"
  # Clear systemd's "start request repeated too quickly" lock left by an earlier crash loop.
  sudo systemctl reset-failed "$SERVICE" 2>/dev/null || true
  sudo systemctl restart "$SERVICE" || true
  echo "==> Health check ($url)"
  for _ in $(seq 1 30); do
    if curl -fsS "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  echo "!! Not healthy after 60s."
  show_logs
  return 1
}

# The app's logs can hold user data. A deploy's output ends up in the GitHub Actions
# log, which is public for a public repository, so the logs are printed only when a
# person runs this in a terminal on the VM.
show_logs() {
  if [[ -t 1 ]]; then
    echo "!! Recent logs:"
    sudo journalctl -u "$SERVICE" -n 50 --no-pager || true
  else
    echo "!! See the app's logs on the VM: journalctl -u $SERVICE -n 100 --no-pager"
  fi
}

# The app listens on PORT from the shared .env (3000 if unset).
health_url() {
  local port
  port="$(grep -E '^PORT=' "$APP_ROOT/.env" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d "\"' \r" || true)"
  echo "http://127.0.0.1:${port:-3000}/health/ready"
}

# Delete old releases, keeping the newest KEEP_RELEASES and always the live one.
prune() {
  local live release
  live="$(live_release)"
  for release in $(releases | head -n -"$KEEP_RELEASES"); do
    [[ "$release" == "$live" ]] || rm -rf -- "$release"
  done
}

releases() {
  find "$APP_ROOT/releases" -mindepth 1 -maxdepth 1 -type d | sort
}

live_release() {
  if [[ -L "$APP_ROOT/current" ]]; then readlink -f "$APP_ROOT/current"; fi
}

fail() { echo "!! $*" >&2; exit 1; }

main "$@"
