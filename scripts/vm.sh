#!/usr/bin/env bash
# archer-wars-dev Windows GPU VM control. Usage: scripts/vm.sh {create|start|stop|ip|ssh}
set -euo pipefail
P=<gcp-project-id>; Z=us-central1-a; VM=archer-wars-dev
KEY="${AW_VM_KEY:-$HOME/.ssh/aw_vm_key}"

case "${1:-}" in
  create)
    gcloud compute instances create "$VM" --project="$P" --zone="$Z" \
      --machine-type=n1-standard-8 --accelerator=type=nvidia-tesla-t4,count=1 \
      --image-family=windows-2022 --image-project=windows-cloud \
      --boot-disk-size=200GB --boot-disk-type=pd-ssd \
      --maintenance-policy=TERMINATE --labels=app=archer-wars ;;
  start) gcloud compute instances start "$VM" --project="$P" --zone="$Z" ;;
  stop)  gcloud compute instances stop  "$VM" --project="$P" --zone="$Z" ;;
  ip)    gcloud compute instances describe "$VM" --project="$P" --zone="$Z" \
           --format='get(networkInterfaces[0].accessConfigs[0].natIP)' ;;
  tunnel) exec gcloud compute start-iap-tunnel "$VM" 22 --local-host-port=localhost:2222 --project="$P" --zone="$Z" ;;
  ssh)   shift; ssh -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -p 2222 builder@localhost "$@" ;;
  qgate)
    # Full local automated cert run (spec 2026-07-08-publish-quality-gate):
    # start VM if stopped -> sync repo to main -> trigger the aw_qgate
    # scheduled task (Interactive principal, session 1 -- same requirement as
    # the existing aw_smoke_* tasks) -> poll C:\aw-qgate-result.txt for the
    # terminal line -> scp back result/chapters/mp4/console.log to
    # artifacts/qgate/<timestamp>/ -> print summary + FAIL lines -> stop VM.
    #
    # NOTE: there is no prior "smoke" subcommand in this file to mirror (none
    # exists as of 2026-07-08 -- the aw_smoke_* tasks are triggered manually,
    # see docs/runbooks/local-mac-sync.md). The sync/schtasks/poll/scp steps
    # below are new, built from that runbook's manual SSH recipe plus this
    # file's existing start/stop/ssh/tunnel conventions.
    SSH_OPTS=(-i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -p 2222)
    RVM='C:\aw\archer-wars'

    STATUS="$(gcloud compute instances describe "$VM" --project="$P" --zone="$Z" --format='get(status)')"
    if [ "$STATUS" != "RUNNING" ]; then
      gcloud compute instances start "$VM" --project="$P" --zone="$Z"
    fi

    gcloud compute start-iap-tunnel "$VM" 22 --local-host-port=localhost:2222 --project="$P" --zone="$Z" &
    TUNNEL_PID=$!
    trap 'kill "$TUNNEL_PID" 2>/dev/null' EXIT
    for i in $(seq 1 90); do
      ssh "${SSH_OPTS[@]}" builder@localhost "echo ready" >/dev/null 2>&1 && break
      sleep 2
    done

    # Sync: the VM has NO `gh` on PATH and its Git Credential Manager can't
    # prompt over a non-tty SSH session, so the token is minted HERE (Mac,
    # via the local gh keyring) and passed one-shot into the fetch URL.
    # `-c credential.helper=` keeps it out of the VM's stored creds; the
    # `grep -v` scrubs it from any echoed output. Never persisted on the VM.
    REF="${REF:-main}"
    echo "syncing $VM to $REF..."
    TOKEN="$(gh auth token)"
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; git -c credential.helper= fetch \"https://x-access-token:${TOKEN}@github.com/carloslibardo/archer-wars.git\" $REF; git reset --hard FETCH_HEAD" \
      | grep -v x-access-token
    unset TOKEN

    # Dota loads COMPILED Lua (game/scripts/vscripts, junctioned into the
    # addon) -- syncing .ts source is not enough, tstl must regenerate the
    # Lua on the VM or the gate runs stale code.
    echo "building lua on VM (tstl)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; \$env:Path += \";\$env:USERPROFILE\\.bun\\bin\"; & node_modules\\.bin\\tstl.exe --project src\\vscripts\\tsconfig.json | Select-Object -Last 3; echo (\"TSTL_EXIT=\" + \$LASTEXITCODE)"

    # The aw_qgate scheduled task runs C:\aw\vm-qgate.ps1 (out-of-checkout,
    # mirroring the aw_smoke_* tasks), so refresh that copy from the synced
    # repo. One-time registration (run-as carlos, interactive/session-1 for
    # the GPU display head) is documented in scripts/vm-qgate.ps1's header.
    echo "staging vm-qgate.ps1 to C:\\aw\\ ..."
    ssh "${SSH_OPTS[@]}" builder@localhost "Copy-Item $RVM\\scripts\\vm-qgate.ps1 C:\\aw\\vm-qgate.ps1 -Force"

    echo "running aw_qgate scheduled task..."
    ssh "${SSH_OPTS[@]}" builder@localhost "schtasks /run /tn aw_qgate"

    echo "polling C:\\aw-qgate-result.txt for completion (bounded run, ~20min)..."
    for i in $(seq 1 120); do
      sleep 30
      OUT="$(ssh "${SSH_OPTS[@]}" builder@localhost 'Get-Content C:\aw-qgate-result.txt' 2>/dev/null || true)"
      if echo "$OUT" | grep -q "QGATE DONE"; then
        echo "qgate finished."
        break
      fi
    done

    TS="$(date -u +%Y%m%dT%H%M%SZ)"
    OUTDIR="artifacts/qgate/$TS"
    mkdir -p "$OUTDIR"
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      builder@localhost:C:/aw-qgate-result.txt "$OUTDIR/" 2>/dev/null || true
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      builder@localhost:C:/aw-qgate-chapters.txt "$OUTDIR/" 2>/dev/null || true
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      builder@localhost:C:/aw-qgate.mp4 "$OUTDIR/" 2>/dev/null || true
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      "builder@localhost:C:/steamcmd/steamapps/common/dota 2 beta/game/dota/console.log" "$OUTDIR/" 2>/dev/null || true

    echo "--- QGATE SUMMARY ($OUTDIR/aw-qgate-result.txt) ---"
    grep -E "QGATE RESULT|QGATE FAIL|QGATE DONE" "$OUTDIR/aw-qgate-result.txt" 2>/dev/null || echo "(result file not pulled)"
    echo "--- FAIL LINES ---"
    grep -E "\[QGATE\] FAIL" "$OUTDIR/aw-qgate-result.txt" 2>/dev/null || true

    kill "$TUNNEL_PID" 2>/dev/null || true
    trap - EXIT
    gcloud compute instances stop "$VM" --project="$P" --zone="$Z"
    ;;
  buildmap)
    # Regenerate + compile the arena map from arena.json on the VM (headless,
    # over SSH -- resourcecompiler builds maps without a display head). Fetches
    # REF (default main), rebuilds Lua (tstl), then runs vm-buildmap.ps1
    # (genmap.py -> dmxconvert -> resourcecompiler -> minimap vmat). Prints the
    # buildmap result (incl. any missing-model warnings + vpk size). Does NOT
    # stop the VM -- so a `REF=<branch> scripts/vm.sh buildmap` can be chained
    # straight into `REF=<branch> scripts/vm.sh qgate` (which plays the freshly
    # compiled map, then stops the VM) in one lifecycle.
    SSH_OPTS=(-i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -p 2222)
    RVM='C:\aw\archer-wars'
    REF="${REF:-main}"

    STATUS="$(gcloud compute instances describe "$VM" --project="$P" --zone="$Z" --format='get(status)')"
    if [ "$STATUS" != "RUNNING" ]; then
      gcloud compute instances start "$VM" --project="$P" --zone="$Z"
    fi

    gcloud compute start-iap-tunnel "$VM" 22 --local-host-port=localhost:2222 --project="$P" --zone="$Z" &
    TUNNEL_PID=$!
    trap 'kill "$TUNNEL_PID" 2>/dev/null' EXIT
    for i in $(seq 1 90); do
      ssh "${SSH_OPTS[@]}" builder@localhost "echo ready" >/dev/null 2>&1 && break
      sleep 2
    done

    echo "syncing $VM to $REF..."
    TOKEN="$(gh auth token)"
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; git -c credential.helper= fetch \"https://x-access-token:${TOKEN}@github.com/carloslibardo/archer-wars.git\" $REF; git reset --hard FETCH_HEAD" \
      | grep -v x-access-token
    unset TOKEN

    echo "building lua on VM (tstl)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; \$env:Path += \";\$env:USERPROFILE\\.bun\\bin\"; & node_modules\\.bin\\tstl.exe --project src\\vscripts\\tsconfig.json | Select-Object -Last 3; echo (\"TSTL_EXIT=\" + \$LASTEXITCODE)"

    echo "running vm-buildmap.ps1 (genmap -> dmxconvert -> resourcecompiler)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "powershell.exe -NoProfile -ExecutionPolicy Bypass -File $RVM\\scripts\\vm-buildmap.ps1"

    echo "--- BUILDMAP RESULT (C:\\aw-buildmap-result.txt) ---"
    ssh "${SSH_OPTS[@]}" builder@localhost 'Get-Content C:\aw-buildmap-result.txt' 2>/dev/null || echo "(no result file)"
    echo "--- MISSING-MODEL / ERROR SCAN ---"
    ssh "${SSH_OPTS[@]}" builder@localhost 'Select-String -Path C:\aw-buildmap-result.txt -Pattern "missing|could not|error|failed|ERROR|WARNING" -SimpleMatch' 2>/dev/null || echo "(clean)"

    kill "$TUNNEL_PID" 2>/dev/null || true
    trap - EXIT
    echo "VM left RUNNING for a chained qgate (run: scripts/vm.sh stop  when done)."
    ;;
  *) echo "usage: $0 {create|start|stop|ip|tunnel|ssh|qgate|buildmap}   (REF=<branch> overrides the git ref for qgate/buildmap)"; exit 1 ;;
esac
