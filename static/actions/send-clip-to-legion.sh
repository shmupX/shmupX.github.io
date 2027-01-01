#!/usr/bin/env bash
# Send Clip to Legion: POST the clipboard to LEGION_URL with a bearer token.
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
grkbot_need curl "Re-run the installer so pkg install curl can finish."
grkbot_need_api termux-clipboard-get

if [ -z "${LEGION_URL}" ]; then
  grkbot_fail "LEGION_URL is empty. Edit ~/.config/grkbot-actions.conf"
fi
if [ -z "${LEGION_TOKEN}" ]; then
  grkbot_fail "LEGION_TOKEN is empty. Edit ~/.config/grkbot-actions.conf"
fi

clip="$(grkbot_clipboard)"
http_code=""
http_code="$(
  printf '%s' "$clip" | curl -sS -o /dev/null -w '%{http_code}' \
    --connect-timeout 5 \
    -X POST \
    -H "Authorization: Bearer ${LEGION_TOKEN}" \
    -H "Content-Type: text/plain; charset=utf-8" \
    --data-binary @- \
    "${LEGION_URL}"
)" || true

case "$http_code" in
  2??)
    grkbot_toast "Sent clipboard to Legion (${http_code})."
    ;;
  000|"")
    grkbot_fail "Could not reach Legion at ${LEGION_URL}. Check Tailscale."
    ;;
  *)
    grkbot_fail "Legion rejected the clip (HTTP ${http_code}). Check LEGION_TOKEN."
    ;;
esac
