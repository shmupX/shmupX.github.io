#!/usr/bin/env bash
# Share Clip: open the Android share sheet with the clipboard text.
set -euo pipefail

_grkbot_dir="$(cd "$(dirname "$0")" && pwd)"
if [ -f "${HOME}/.config/grkbot-actions-lib.sh" ]; then
  # Installed helper.
  # shellcheck source=/dev/null
  . "${HOME}/.config/grkbot-actions-lib.sh"
elif [ -f "${_grkbot_dir}/lib.sh" ]; then
  # Repo / download helper sitting beside this script.
  # shellcheck source=/dev/null
  . "${_grkbot_dir}/lib.sh"
else
  printf '%s\n' "Missing grkbot-actions-lib.sh. Re-run the installer."
  exit 1
fi

grkbot_load_config
grkbot_need_api termux-clipboard-get
grkbot_need_api termux-share

clip="$(grkbot_clipboard)"
if ! printf '%s' "$clip" | termux-share -a send -d; then
  grkbot_fail "Could not open the share sheet. Install Termux:API and allow Draw over apps."
fi
grkbot_toast "Share sheet opened."
