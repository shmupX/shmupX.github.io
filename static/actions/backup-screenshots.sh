#!/usr/bin/env bash
# Backup Screenshots: rsync --ignore-existing to each TARGET over Tailscale.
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
grkbot_need rsync "Re-run the installer so pkg install rsync can finish."
grkbot_need ssh "Re-run the installer so pkg install openssh can finish."
grkbot_need_storage

src=""
if ! src="$(grkbot_screenshots_dir)"; then
  grkbot_fail "No Screenshots folder found. Take a screenshot, then retry."
fi

grkbot_targets_array
if [ "${#GRKBOT_TARGET_LIST[@]}" -eq 0 ]; then
  grkbot_fail "TARGETS is empty. Edit ~/.config/grkbot-actions.conf"
fi

ok=0
fail=0
for target in "${GRKBOT_TARGET_LIST[@]}"; do
  [ -n "$target" ] || continue
  grkbot_parse_target "$target"
  port="$(grkbot_ssh_port "$GRKBOT_USER")"
  ssh_cmd="ssh -p ${port} -o ConnectTimeout=5 -o BatchMode=yes -o StrictHostKeyChecking=accept-new"
  if rsync --ignore-existing -e "$ssh_cmd" "${src}/" "${target}"; then
    ok=$((ok + 1))
  else
    fail=$((fail + 1))
  fi
done

if [ "$fail" -eq 0 ]; then
  grkbot_toast "Backup Screenshots: synced to ${ok} target(s)."
  exit 0
fi
if [ "$ok" -eq 0 ]; then
  grkbot_fail "Backup Screenshots failed for every TARGET. Check Tailscale, ssh keys, and sshd."
fi
grkbot_toast "Backup Screenshots: ${ok} ok, ${fail} failed."
exit 1
