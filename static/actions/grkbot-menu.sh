#!/usr/bin/env bash
# GrkBot Menu: one widget button that lists every action.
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

grkbot_need_api termux-dialog
grkbot_need jq "Re-run the installer so pkg install jq can finish."

sheet="Backup Screenshots,Clip to Gist,Clip QR,Send Clip to Legion,Share Clip,Open Nearby,Send Latest Screenshot,Phone Status"
raw="$(termux-dialog sheet -t "GrkBot" -v "$sheet" 2>/dev/null || true)"
if [ -z "$raw" ]; then
  grkbot_fail "Could not open the GrkBot menu. Install Termux:API."
fi

choice="$(printf '%s' "$raw" | jq -r '.text // empty')"
code="$(printf '%s' "$raw" | jq -r '.code // empty')"
if [ "$code" = "-1" ] || [ -z "$choice" ]; then
  grkbot_toast "GrkBot Menu cancelled."
  exit 0
fi

run_named() {
  local name="$1"
  local candidate=""
  for candidate in \
    "${HOME}/.shortcuts/tasks/${name}" \
    "${HOME}/.shortcuts/${name}"; do
    if [ -x "$candidate" ]; then
      "$candidate"
      return $?
    fi
  done
  grkbot_fail "Action '${name}' is not installed. Re-run the installer."
}

run_named "$choice"
