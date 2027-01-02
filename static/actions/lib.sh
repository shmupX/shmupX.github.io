#!/usr/bin/env bash
# Shared helpers for the GrkBot Termux home-screen actions.
# Installed to ~/.config/grkbot-actions-lib.sh by install.sh.

# Termux:Widget starts scripts with a short PATH.
if [ -n "${PREFIX:-}" ] && [ -d "${PREFIX}/bin" ]; then
  PATH="${PREFIX}/bin:${PATH}"
  export PATH
fi

GRKBOT_CONF="${GRKBOT_ACTIONS_CONF:-${HOME}/.config/grkbot-actions.conf}"

grkbot_toast() {
  local msg="$1"
  if command -v termux-toast >/dev/null 2>&1; then
    termux-toast -s "$msg" >/dev/null 2>&1 || true
  fi
  printf '%s\n' "$msg"
}

grkbot_fail() {
  grkbot_toast "$1"
  exit 1
}

grkbot_need() {
  local cmd="$1"
  local hint="$2"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    grkbot_fail "Missing ${cmd}. ${hint}"
  fi
}

grkbot_need_api() {
  local cmd="$1"
  grkbot_need "$cmd" "Install the Termux:API app from F-Droid and run: pkg install termux-api"
}

grkbot_load_config() {
  TARGETS="${TARGETS:-}"
  GIST_ACCOUNT="${GIST_ACCOUNT:-}"
  LEGION_URL="${LEGION_URL:-http://legion:8766}"
  LEGION_TOKEN="${LEGION_TOKEN:-}"
  NEARBY_URL="${NEARBY_URL:-https://codemonkey.games/nearby/}"
  NEARBY_ROOM="${NEARBY_ROOM:-}"
  if [ -f "$GRKBOT_CONF" ]; then
    # Config is a bash file of KEY=value assignments the owner edits.
    # shellcheck disable=SC1090
    . "$GRKBOT_CONF"
  fi
}

grkbot_need_storage() {
  if [ ! -d "${HOME}/storage" ]; then
    grkbot_fail "Storage is not set up. Run termux-setup-storage, allow the prompt, then retry."
  fi
}

grkbot_clipboard() {
  local clip=""
  grkbot_need_api termux-clipboard-get
  clip="$(termux-clipboard-get 2>/dev/null || true)"
  if [ -z "$clip" ]; then
    grkbot_fail "Clipboard is empty."
  fi
  printf '%s' "$clip"
}

# Split user@host:path into GRKBOT_USER, GRKBOT_HOST, GRKBOT_RPATH.
grkbot_parse_target() {
  local target="$1"
  local rest=""
  if [[ "$target" != *@*:* ]]; then
    grkbot_fail "Bad TARGET '${target}'. Use user@host:path/"
  fi
  GRKBOT_USER="${target%%@*}"
  rest="${target#*@}"
  GRKBOT_HOST="${rest%%:*}"
  GRKBOT_RPATH="${rest#*:}"
  if [ -z "$GRKBOT_USER" ] || [ -z "$GRKBOT_HOST" ] || [ -z "$GRKBOT_RPATH" ]; then
    grkbot_fail "Bad TARGET '${target}'. Use user@host:path/"
  fi
}

# Termux sshd listens on 8022; a normal OpenSSH host uses 22.
grkbot_ssh_port() {
  local user="$1"
  if [[ "$user" == u0_* ]]; then
    printf '8022'
  else
    printf '22'
  fi
}

grkbot_targets_array() {
  # Filled for the action scripts that iterate TARGETS.
  # shellcheck disable=SC2034
  GRKBOT_TARGET_LIST=()
  if [ -z "${TARGETS}" ]; then
    return 0
  fi
  # TARGETS is a space-separated list of user@host:path entries.
  # shellcheck disable=SC2034
  read -r -a GRKBOT_TARGET_LIST <<<"${TARGETS}"
}

grkbot_screenshots_dir() {
  local d=""
  for d in \
    "${HOME}/storage/dcim/Screenshots" \
    "${HOME}/storage/pictures/Screenshots" \
    "${HOME}/storage/shared/DCIM/Screenshots" \
    "${HOME}/storage/shared/Pictures/Screenshots"; do
    if [ -d "$d" ]; then
      printf '%s' "$d"
      return 0
    fi
  done
  return 1
}

grkbot_newest_screenshot() {
  local dir="$1"
  local newest=""
  newest="$(
    find "$dir" -maxdepth 1 -type f \( -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.webp' \) -printf '%T@\t%p\n' 2>/dev/null |
      sort -nr |
      head -n 1 |
      cut -f2-
  )"
  if [ -z "$newest" ]; then
    return 1
  fi
  printf '%s' "$newest"
}

grkbot_urlencode() {
  local raw="$1"
  grkbot_need jq "Re-run the installer so pkg install jq can finish."
  printf '%s' "$raw" | jq -sRr @uri
}
