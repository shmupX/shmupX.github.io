#!/usr/bin/env bash
# Install GrkBot Termux:Widget home-screen actions.
#   curl -fsSL https://codemonkey.games/actions/install.sh | bash
# Idempotent: re-running updates scripts and never overwrites the config.
set -euo pipefail

BASE="${GRKBOT_ACTIONS_BASE:-https://codemonkey.games/actions}"
SHORTCUTS="${HOME}/.shortcuts"
TASKS="${SHORTCUTS}/tasks"
CONF_DIR="${HOME}/.config"
CONF="${CONF_DIR}/grkbot-actions.conf"
LIB_DEST="${CONF_DIR}/grkbot-actions-lib.sh"

if [ -n "${PREFIX:-}" ] && [ -d "${PREFIX}/bin" ]; then
  PATH="${PREFIX}/bin:${PATH}"
  export PATH
fi

say() {
  printf '%s\n' "$*"
}

need_cmd() {
  local cmd="$1"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    say "Missing ${cmd}. Install curl first: pkg install curl"
    exit 1
  fi
}

need_cmd curl

# Termux packages. Tests stub `pkg`.
if command -v pkg >/dev/null 2>&1; then
  say "Installing packages: rsync openssh termux-api gh jq qrencode curl"
  pkg install -y rsync openssh termux-api gh jq qrencode curl
elif [ "${GRKBOT_SKIP_PKG:-}" = "1" ]; then
  say "Skipping pkg install (GRKBOT_SKIP_PKG=1)."
else
  say "This installer is meant for Termux (F-Droid). 'pkg' was not found."
  say "Continuing so files can still be placed; install the packages yourself."
fi

if [ ! -d "${HOME}/storage/shared" ] && [ ! -d "${HOME}/storage/dcim" ]; then
  if command -v termux-setup-storage >/dev/null 2>&1; then
    say "Requesting storage access (termux-setup-storage)…"
    termux-setup-storage || true
  else
    say "termux-setup-storage is not available; screenshot actions need storage later."
  fi
fi

mkdir -p "$SHORTCUTS" "$TASKS" "$CONF_DIR"
chmod 700 "$SHORTCUTS" "$TASKS" 2>/dev/null || true

download() {
  local name="$1"
  local dest="$2"
  local tmp=""
  tmp="$(mktemp "${TMPDIR:-/tmp}/grkbot.XXXXXX")"
  if ! curl -fsSL "${BASE}/${name}" -o "$tmp"; then
    rm -f "$tmp"
    say "Failed to download ${BASE}/${name}"
    exit 1
  fi
  mv "$tmp" "$dest"
}

say "Downloading action scripts from ${BASE}"
download "lib.sh" "$LIB_DEST"
chmod 644 "$LIB_DEST"

# hosted filename -> widget label
# Background-capable actions also go in ~/.shortcuts/tasks/.
install_action() {
  local remote="$1"
  local label="$2"
  local background="$3"
  local dest="${SHORTCUTS}/${label}"
  download "$remote" "$dest"
  chmod 700 "$dest"
  if [ "$background" = "1" ]; then
    cp "$dest" "${TASKS}/${label}"
    chmod 700 "${TASKS}/${label}"
  fi
}

install_action "backup-screenshots.sh" "Backup Screenshots" 1
install_action "clip-to-gist.sh" "Clip to Gist" 1
install_action "clip-qr.sh" "Clip QR" 1
install_action "send-clip-to-legion.sh" "Send Clip to Legion" 1
install_action "share-clip.sh" "Share Clip" 1
install_action "open-nearby.sh" "Open Nearby" 1
install_action "send-latest-screenshot.sh" "Send Latest Screenshot" 1
install_action "phone-status.sh" "Phone Status" 1
install_action "grkbot-menu.sh" "GrkBot Menu" 0

if [ ! -f "$CONF" ]; then
  download "actions.conf.example" "$CONF"
  chmod 600 "$CONF"
  say "Wrote ${CONF} from the template. Edit TARGETS, LEGION_TOKEN, and ssh users."
else
  say "Kept existing ${CONF} (not overwritten)."
fi

say ""
say "Installed GrkBot actions."
say "Next steps:"
say "  1. Install Termux:Widget and Termux:API from F-Droid (same source as Termux)."
say "  2. Add the Termux:Widget widget to the home screen and tap refresh."
say "  3. Termux:API is required for toasts, clipboard, share, dialogs, and opening files."
say "  4. Edit ${CONF} — set TARGETS and LEGION_TOKEN. Re-run this installer to update scripts."
say "  5. Create an ssh key if needed: ssh-keygen -t ed25519"
say "     Then copy it: ssh-copy-id -p 8022 u0_aXXX@pixel9   (Termux sshd)"
say "                  ssh-copy-id daniel@legion"
say "  6. Tailscale must be up on this phone and on each TARGET host."
say "Foreground shortcuts live in ~/.shortcuts/; background tasks in ~/.shortcuts/tasks/."
say "One widget button: GrkBot Menu lists every action."
