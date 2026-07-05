#!/usr/bin/env bash
# One-time interactive Steam login on the archer-wars-dev VM via steamcmd.
# Password is typed by you, hidden, over an SSH pty — never leaves your machine.
# Prereq: the SSH IAP tunnel is up on localhost:2222 (scripts/vm.sh tunnel).
set -euo pipefail
KEY="${AW_VM_KEY:-$HOME/.ssh/aw_vm_key}"

echo "Opening steamcmd on the VM. At the 'Steam>' prompt, type:"
echo "  login <your_steam_username>      # then password (hidden) + Guard code / phone approve"
echo "  app_update 570 validate          # downloads Dota 2 (~35GB, headless)"
echo "  quit"
echo

exec ssh -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
  -p 2222 -t builder@localhost "C:\\steamcmd\\steamcmd.exe"
