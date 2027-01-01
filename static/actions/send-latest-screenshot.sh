#!/usr/bin/env bash
# Send Latest Screenshot: scp the newest screenshot to the first TARGET.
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
grkbot_need scp "Re-run the installer so pkg install openssh can finish."
grkbot_need_storage

src=""
if ! src="$(grkbot_screenshots_dir)"; then
  grkbot_fail "No Screenshots folder found. Take a screenshot, then retry."
fi

newest=""
if ! newest="$(grkbot_newest_screenshot "$src")"; then
  grkbot_fail "No screenshots in ${src}."
fi

grkbot_targets_array
if [ "${#GRKBOT_TARGET_LIST[@]}" -eq 0 ]; then
  grkbot_fail "TARGETS is empty. Edit ~/.config/grkbot-actions.conf"
fi

target="${GRKBOT_TARGET_LIST[0]}"
grkbot_parse_target "$target"
port="$(grkbot_ssh_port "$GRKBOT_USER")"
base="$(basename "$newest")"

if scp -P "$port" -o ConnectTimeout=5 -o BatchMode=yes -o StrictHostKeyChecking=accept-new \
  "$newest" "${GRKBOT_USER}@${GRKBOT_HOST}:${GRKBOT_RPATH}${base}"; then
  grkbot_toast "Sent ${base} to ${GRKBOT_HOST}."
  exit 0
fi
grkbot_fail "Could not scp ${base} to ${target}. Check Tailscale and ssh keys."
