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
  *) echo "usage: $0 {create|start|stop|ip|tunnel|ssh}"; exit 1 ;;
esac
