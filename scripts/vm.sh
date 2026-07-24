#!/usr/bin/env bash
# archer-wars-dev Windows GPU VM control.
# Usage: scripts/vm.sh {create|start|stop|ip|ssh|play|qgate|match|realmatch|showmatch|skills|showcase|buildmap}
#   play = sync+build then leave the VM up with an interactive launcher for hand-testing.
set -euo pipefail
P="${AW_GCP_PROJECT:?set AW_GCP_PROJECT to your GCP project id}"; Z="${AW_GCP_ZONE:-us-central1-a}"; VM=archer-wars-dev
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

    # Panorama .js are gitignored build artifacts (never tracked), so the git
    # sync above does NOT refresh them -- panels (cameraDirector/loadingScreen/
    # shop/etc.) would otherwise run stale (root cause of the 2026-07-09
    # "camera won't move" + "loading screen didn't update" reports). tsc-emit
    # them on the VM from the freshly-synced .ts so the recorder's
    # resourcecompiler pass compiles current panels.
    echo "building panorama on VM (tsc)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; & node_modules\\.bin\\tsc.exe --project src\\panorama\\tsconfig.json; echo (\"TSC_PANORAMA_EXIT=\" + \$LASTEXITCODE)"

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
  match)
    # Real engine-driven bot match recording (companion to `qgate`, which
    # records the STAGED quality-gate cast sweep, not a real match): start VM
    # if stopped -> sync repo to main -> stage vm-match.ps1 -> trigger the
    # SAME aw_qgate scheduled task (Interactive principal, session 1 -- reuse,
    # no new schtasks registration) -> poll C:\aw-match-result.txt for the
    # terminal line -> scp back result/chapters/mp4/console.log to
    # artifacts/match/<timestamp>/ -> print summary + any WIN/error lines ->
    # stop VM. Cloned from the qgate) case above; see its comments for the
    # sync/schtasks/poll/scp story.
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
    # Lua on the VM or the match runs stale code.
    echo "building lua on VM (tstl)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; \$env:Path += \";\$env:USERPROFILE\\.bun\\bin\"; & node_modules\\.bin\\tstl.exe --project src\\vscripts\\tsconfig.json | Select-Object -Last 3; echo (\"TSTL_EXIT=\" + \$LASTEXITCODE)"

    # Panorama .js are gitignored build artifacts (never tracked), so the git
    # sync above does NOT refresh them -- panels (cameraDirector/loadingScreen/
    # shop/etc.) would otherwise run stale (root cause of the 2026-07-09
    # "camera won't move" + "loading screen didn't update" reports). tsc-emit
    # them on the VM from the freshly-synced .ts so the recorder's
    # resourcecompiler pass compiles current panels.
    echo "building panorama on VM (tsc)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; & node_modules\\.bin\\tsc.exe --project src\\panorama\\tsconfig.json; echo (\"TSC_PANORAMA_EXIT=\" + \$LASTEXITCODE)"

    # The aw_qgate scheduled task runs C:\aw\vm-qgate.ps1 (out-of-checkout,
    # mirroring the aw_smoke_* tasks) -- REUSED here: stage vm-match.ps1 over
    # that same path so the task's existing registration (run-as carlos,
    # interactive/session-1 for the GPU display head) drives the real-match
    # script instead. Overwrites whatever `vm.sh qgate` last staged there;
    # alternating between qgate/match runs is fine since each run restages
    # its own script first.
    # MATCH_SCRIPT lets `showmatch` reuse this whole pipeline with a different
    # staged recorder (vm-showcase-match.ps1) — default is the plain real match.
    MATCH_SCRIPT="${MATCH_SCRIPT:-vm-match.ps1}"
    echo "staging $MATCH_SCRIPT to C:\\aw\\vm-qgate.ps1 (reusing aw_qgate task)..."
    ssh "${SSH_OPTS[@]}" builder@localhost "Copy-Item $RVM\\scripts\\$MATCH_SCRIPT C:\\aw\\vm-qgate.ps1 -Force"

    # Validation flag (1 = coverage recording w/ stipend; 0 = real no-stipend
    # match proving organic buys). vm-match.ps1 reads C:\aw\match-validation.txt.
    VALIDATION="${VALIDATION:-1}"
    echo "setting validation mode = $VALIDATION..."
    ssh "${SSH_OPTS[@]}" builder@localhost "Set-Content -Path C:\\aw\\match-validation.txt -Value $VALIDATION -NoNewline"

    echo "running aw_qgate scheduled task..."
    ssh "${SSH_OPTS[@]}" builder@localhost "schtasks /run /tn aw_qgate"

    echo "polling C:\\aw-match-result.txt for completion (bounded run, ~15min)..."
    for i in $(seq 1 120); do
      sleep 30
      OUT="$(ssh "${SSH_OPTS[@]}" builder@localhost 'Get-Content C:\aw-match-result.txt' 2>/dev/null || true)"
      if echo "$OUT" | grep -q "MATCH DONE"; then
        echo "match finished."
        break
      fi
    done

    TS="$(date -u +%Y%m%dT%H%M%SZ)"
    if [ -n "$MATCH_OUTBASE" ]; then OUTDIR="$MATCH_OUTBASE/$TS";
    elif [ "$VALIDATION" = "0" ]; then OUTDIR="artifacts/realmatch/$TS";
    else OUTDIR="artifacts/match/$TS"; fi
    mkdir -p "$OUTDIR"
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      builder@localhost:C:/aw-match-result.txt "$OUTDIR/" 2>/dev/null || true
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      builder@localhost:C:/aw-match-chapters.txt "$OUTDIR/" 2>/dev/null || true
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      builder@localhost:C:/aw-match.mp4 "$OUTDIR/" 2>/dev/null || true
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      "builder@localhost:C:/steamcmd/steamapps/common/dota 2 beta/game/dota/console.log" "$OUTDIR/" 2>/dev/null || true

    echo "--- MATCH SUMMARY ($OUTDIR/aw-match-result.txt) ---"
    grep -E "MATCH RESULT|MATCH FAIL|MATCH DONE" "$OUTDIR/aw-match-result.txt" 2>/dev/null || echo "(result file not pulled)"
    echo "--- WIN / ERROR LINES ---"
    grep -E "\[E2E\] WIN|Script Error" "$OUTDIR/aw-match-result.txt" 2>/dev/null || true

    kill "$TUNNEL_PID" 2>/dev/null || true
    trap - EXIT
    gcloud compute instances stop "$VM" --project="$P" --zone="$Z"
    ;;
  realmatch)
    # Real, NO-stipend match: same pipeline as `match` but validation OFF, to
    # prove bots buy organically on the 150g/kill economy (shop-commit fix, not
    # gated). Re-execs match) with VALIDATION=0 → artifacts/realmatch/<ts>/.
    VALIDATION=0 exec "$0" match
    ;;
  showmatch)
    # Shadow-POV showcase match (spec 2026-07-14): same pipeline as `match` but
    # stages vm-showcase-match.ps1 (follow the Drow archer + mixed per-bot
    # difficulty) and lands artifacts in artifacts/showmatch/<ts>/. validation
    # stays on (Drow guaranteed + stipend surfaces items). Re-execs match).
    MATCH_SCRIPT=vm-showcase-match.ps1 MATCH_OUTBASE=artifacts/showmatch VALIDATION=1 exec "$0" match
    ;;
  skills)
    # SkillsExercise recording (companion to `match`): drives one bot per class
    # through EVERY ability (ults force-leveled + cast + cooldown-verified) and
    # one carrier through every active item, one cast at a time with PASS/FAIL
    # console verdicts, while ffmpeg records C:\aw-skills.mp4. This is the
    # deterministic backstop layer (spec 001 US3) that proves the abilities the
    # organic FFA match never surfaces (ults, locate). Cloned from match) — see
    # its comments for the sync/schtasks/poll/scp story. Stages
    # vm-smoke-skills.ps1 over the aw_qgate task; polls C:\aw-smoke-result.txt
    # for "smoke done"; pulls console.log + aw-skills.mp4 to artifacts/skills/.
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

    REF="${REF:-main}"
    echo "syncing $VM to $REF..."
    TOKEN="$(gh auth token)"
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; git -c credential.helper= fetch \"https://x-access-token:${TOKEN}@github.com/carloslibardo/archer-wars.git\" $REF; git reset --hard FETCH_HEAD" \
      | grep -v x-access-token
    unset TOKEN

    echo "building lua on VM (tstl)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; \$env:Path += \";\$env:USERPROFILE\\.bun\\bin\"; & node_modules\\.bin\\tstl.exe --project src\\vscripts\\tsconfig.json | Select-Object -Last 3; echo (\"TSTL_EXIT=\" + \$LASTEXITCODE)"

    echo "building panorama on VM (tsc)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; & node_modules\\.bin\\tsc.exe --project src\\panorama\\tsconfig.json; echo (\"TSC_PANORAMA_EXIT=\" + \$LASTEXITCODE)"

    echo "staging vm-smoke-skills.ps1 to C:\\aw\\vm-qgate.ps1 (reusing aw_qgate task)..."
    ssh "${SSH_OPTS[@]}" builder@localhost "Copy-Item $RVM\\scripts\\vm-smoke-skills.ps1 C:\\aw\\vm-qgate.ps1 -Force"

    echo "running aw_qgate scheduled task..."
    ssh "${SSH_OPTS[@]}" builder@localhost "schtasks /run /tn aw_qgate"

    echo "polling C:\\aw-smoke-result.txt for completion (bounded run, ~8min)..."
    for i in $(seq 1 90); do
      sleep 30
      OUT="$(ssh "${SSH_OPTS[@]}" builder@localhost 'Get-Content C:\aw-smoke-result.txt' 2>/dev/null || true)"
      if echo "$OUT" | grep -q "smoke done"; then
        echo "skills run finished."
        break
      fi
    done

    TS="$(date -u +%Y%m%dT%H%M%SZ)"
    OUTDIR="artifacts/skills/$TS"
    mkdir -p "$OUTDIR"
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      builder@localhost:C:/aw-smoke-result.txt "$OUTDIR/" 2>/dev/null || true
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      builder@localhost:C:/aw-skills.mp4 "$OUTDIR/" 2>/dev/null || true
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      "builder@localhost:C:/steamcmd/steamapps/common/dota 2 beta/game/dota/console.log" "$OUTDIR/" 2>/dev/null || true

    echo "--- SKILLS SUMMARY ($OUTDIR/aw-smoke-result.txt) ---"
    grep -E "SKILLS RESULT|SKILLS FAIL|smoke done" "$OUTDIR/aw-smoke-result.txt" 2>/dev/null || echo "(result file not pulled)"

    kill "$TUNNEL_PID" 2>/dev/null || true
    trap - EXIT
    gcloud compute instances stop "$VM" --project="$P" --zone="$Z"
    ;;
  showcase)
    # Labelled per-class skill showcase recording (spec 002): drives one bot per
    # class through EVERY ability with the camera on the CASTER and a big
    # class/ability/hotkey caption, while ffmpeg records C:\aw-showcase.mp4.
    # Cloned from skills) — see its comments for the sync/schtasks/poll/scp
    # story. Stages vm-showcase.ps1 over the aw_qgate task; polls
    # C:\aw-showcase-result.txt for "showcase done"; pulls console.log +
    # aw-showcase.mp4 to artifacts/showcase/<ts>/.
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

    REF="${REF:-main}"
    echo "syncing $VM to $REF..."
    TOKEN="$(gh auth token)"
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; git -c credential.helper= fetch \"https://x-access-token:${TOKEN}@github.com/carloslibardo/archer-wars.git\" $REF; git reset --hard FETCH_HEAD" \
      | grep -v x-access-token
    unset TOKEN

    echo "building lua on VM (tstl)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; \$env:Path += \";\$env:USERPROFILE\\.bun\\bin\"; & node_modules\\.bin\\tstl.exe --project src\\vscripts\\tsconfig.json | Select-Object -Last 3; echo (\"TSTL_EXIT=\" + \$LASTEXITCODE)"

    echo "building panorama on VM (tsc)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; & node_modules\\.bin\\tsc.exe --project src\\panorama\\tsconfig.json; echo (\"TSC_PANORAMA_EXIT=\" + \$LASTEXITCODE)"

    echo "staging vm-showcase.ps1 to C:\\aw\\vm-qgate.ps1 (reusing aw_qgate task)..."
    ssh "${SSH_OPTS[@]}" builder@localhost "Copy-Item $RVM\\scripts\\vm-showcase.ps1 C:\\aw\\vm-qgate.ps1 -Force"

    echo "running aw_qgate scheduled task..."
    ssh "${SSH_OPTS[@]}" builder@localhost "schtasks /run /tn aw_qgate"

    echo "polling C:\\aw-showcase-result.txt for completion (bounded run, ~6min)..."
    for i in $(seq 1 90); do
      sleep 30
      OUT="$(ssh "${SSH_OPTS[@]}" builder@localhost 'Get-Content C:\aw-showcase-result.txt' 2>/dev/null || true)"
      if echo "$OUT" | grep -q "showcase done"; then
        echo "showcase run finished."
        break
      fi
    done

    TS="$(date -u +%Y%m%dT%H%M%SZ)"
    OUTDIR="artifacts/showcase/$TS"
    mkdir -p "$OUTDIR"
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      builder@localhost:C:/aw-showcase-result.txt "$OUTDIR/" 2>/dev/null || true
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      builder@localhost:C:/aw-showcase.mp4 "$OUTDIR/" 2>/dev/null || true
    scp -P 2222 -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
      "builder@localhost:C:/steamcmd/steamapps/common/dota 2 beta/game/dota/console.log" "$OUTDIR/" 2>/dev/null || true

    echo "--- SHOWCASE SUMMARY ($OUTDIR/aw-showcase-result.txt) ---"
    grep -E "SHOWCASE RESULT|SHOWCASE FAIL|showcase done" "$OUTDIR/aw-showcase-result.txt" 2>/dev/null || echo "(result file not pulled)"

    # Spec 003 US4: machine verdict + review frames. The verdict exit code is
    # informational here (the run must be frame-reviewed either way); frames
    # are the acceptance gate.
    if [ -f "$OUTDIR/console.log" ]; then
      echo "--- RUN VERDICT (parse-coverage) ---"
      bun run scripts/parse-coverage.ts "$OUTDIR/console.log" | tail -12 || true
    fi
    if [ -f "$OUTDIR/aw-showcase.mp4" ]; then
      bash scripts/extract-frames.sh "$OUTDIR/aw-showcase.mp4" || true
      echo "frame review next: Read $OUTDIR/frames/ per specs/003-e2e-visual-evidence/quickstart.md"
      # Spec 004 FR-012: 15 fps dense frames per elemental-bow proc window,
      # anchored on the RECORD START wallclock in the result file. Missing
      # anchor or bow lines -> zero windows (warn, never fail the bundle).
      if [ -f "$OUTDIR/aw-showcase-result.txt" ] && [ -f "$OUTDIR/console.log" ]; then
        DENSE_COUNT=0
        while read -r LABEL START DUR; do
          [ -z "$LABEL" ] && continue
          bash scripts/extract-frames.sh "$OUTDIR/aw-showcase.mp4" --window "$START" "$DUR" "$OUTDIR/frames-dense/$LABEL" || true
          DENSE_COUNT=$((DENSE_COUNT + 1))
        done < <(bun run scripts/denseWindows.ts "$OUTDIR/aw-showcase-result.txt" "$OUTDIR/console.log" || true)
        if [ "$DENSE_COUNT" -eq 0 ]; then
          echo "WARN: no dense windows (RECORD START marker or bow ITEM SHOWN lines missing) — frames-dense/ skipped"
        else
          echo "dense frames: $DENSE_COUNT bow window(s) -> $OUTDIR/frames-dense/ (spec 004 quickstart order)"
        fi
      fi
    fi

    kill "$TUNNEL_PID" 2>/dev/null || true
    trap - EXIT
    gcloud compute instances stop "$VM" --project="$P" --zone="$Z"
    ;;
  play)
    # Interactive PLAY session (spec 002 follow-up): sync REF, rebuild lua +
    # panorama on the VM, stage the interactive launcher, start the VM, and
    # print RDP + launch instructions. Does NOT record and does NOT stop the VM
    # — you RDP in, launch the game, and play it by hand (buy items, fuse the
    # elemental bows, cast W/R at a bot). Stop the VM with `scripts/vm.sh stop`
    # when finished.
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

    REF="${REF:-main}"
    echo "syncing $VM to $REF..."
    TOKEN="$(gh auth token)"
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; git -c credential.helper= fetch \"https://x-access-token:${TOKEN}@github.com/carloslibardo/archer-wars.git\" $REF; git reset --hard FETCH_HEAD" \
      | grep -v x-access-token
    unset TOKEN

    echo "building lua on VM (tstl)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; \$env:Path += \";\$env:USERPROFILE\\.bun\\bin\"; & node_modules\\.bin\\tstl.exe --project src\\vscripts\\tsconfig.json | Select-Object -Last 3; echo (\"TSTL_EXIT=\" + \$LASTEXITCODE)"

    echo "building panorama on VM (tsc)..."
    ssh "${SSH_OPTS[@]}" builder@localhost \
      "cd $RVM; & node_modules\\.bin\\tsc.exe --project src\\panorama\\tsconfig.json; echo (\"TSC_PANORAMA_EXIT=\" + \$LASTEXITCODE)"

    echo "staging interactive launcher to C:\\aw\\vm-play.ps1..."
    ssh "${SSH_OPTS[@]}" builder@localhost "Copy-Item $RVM\\scripts\\vm-play.ps1 C:\\aw\\vm-play.ps1 -Force"

    IP="$(gcloud compute instances describe "$VM" --project="$P" --zone="$Z" --format='get(networkInterfaces[0].accessConfigs[0].natIP)' 2>/dev/null)"
    kill "$TUNNEL_PID" 2>/dev/null || true
    trap - EXIT
    echo ""
    echo "=================================================================="
    echo " ARCHER WARS — ready to PLAY (VM left RUNNING)"
    echo "=================================================================="
    echo " 1. RDP to the VM:   ${IP:-<run: scripts/vm.sh ip>}   (user: builder)"
    echo " 2. In the RDP desktop, open PowerShell and run:"
    echo "        powershell -ExecutionPolicy Bypass -File C:\\aw\\vm-play.ps1"
    echo " 3. Play. Cheats are ON. In all-chat type  -gold  (20000) or -gold N."
    echo "    Buy the 3 elemental bows in a gold ring -> they fuse. Shoot a bot"
    echo "    to see burning/frost/lightning arrows; cast Shadow Hook (W)/R at it."
    echo " 4. When done:   scripts/vm.sh stop"
    echo "=================================================================="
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
  *) echo "usage: $0 {create|start|stop|ip|tunnel|ssh|qgate|match|realmatch|skills|showcase|buildmap}   (REF=<branch> overrides the git ref)"; exit 1 ;;
esac
