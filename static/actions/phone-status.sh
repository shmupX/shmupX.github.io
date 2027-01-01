#!/usr/bin/env bash
# Phone Status: battery, Wi-Fi SSID, Tailscale ping of each TARGET host.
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
grkbot_need jq "Re-run the installer so pkg install jq can finish."

battery="unknown"
if command -v termux-battery-status >/dev/null 2>&1; then
  battery="$(termux-battery-status 2>/dev/null | jq -r '.percentage // "unknown"' 2>/dev/null || printf 'unknown')"
else
  battery="Termux:API missing"
fi

ssid="unknown"
if command -v termux-wifi-connectioninfo >/dev/null 2>&1; then
  ssid="$(termux-wifi-connectioninfo 2>/dev/null | jq -r '.ssid // "unknown"' 2>/dev/null || printf 'unknown')"
  ssid="${ssid#\"}"
  ssid="${ssid%\"}"
else
  ssid="Termux:API missing"
fi

lines="Battery: ${battery}%"
lines="${lines}
Wi-Fi: ${ssid}"

grkbot_targets_array
if [ "${#GRKBOT_TARGET_LIST[@]}" -eq 0 ]; then
  lines="${lines}
TARGETS: none (edit ~/.config/grkbot-actions.conf)"
else
  for target in "${GRKBOT_TARGET_LIST[@]}"; do
    [ -n "$target" ] || continue
    grkbot_parse_target "$target"
    if ping -c1 -W2 "$GRKBOT_HOST" >/dev/null 2>&1; then
      lines="${lines}
${GRKBOT_HOST}: reachable"
    else
      lines="${lines}
${GRKBOT_HOST}: unreachable"
    fi
  done
fi

if command -v termux-notification >/dev/null 2>&1; then
  termux-notification --title "Phone Status" --content "$lines" >/dev/null 2>&1 || true
fi
if command -v termux-dialog >/dev/null 2>&1; then
  termux-dialog confirm -t "Phone Status" -i "$lines" >/dev/null 2>&1 || true
fi
grkbot_toast "$lines"
