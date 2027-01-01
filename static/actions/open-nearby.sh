#!/usr/bin/env bash
# Open Nearby: open NEARBY_URL with ?text= clipboard (and optional room).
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
grkbot_need_api termux-open-url

if [ -z "${NEARBY_URL}" ]; then
  grkbot_fail "NEARBY_URL is empty. Edit ~/.config/grkbot-actions.conf"
fi

clip="$(grkbot_clipboard)"
encoded="$(grkbot_urlencode "$clip")"
url="${NEARBY_URL}"
case "$url" in
  *\?*) url="${url}&text=${encoded}" ;;
  *) url="${url}?text=${encoded}" ;;
esac
if [ -n "${NEARBY_ROOM}" ]; then
  room="$(grkbot_urlencode "$NEARBY_ROOM")"
  url="${url}&room=${room}"
fi

if ! termux-open-url "$url"; then
  grkbot_fail "Could not open Nearby. Install Termux:API."
fi
grkbot_toast "Opened Nearby."
