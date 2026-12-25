#!/usr/bin/env bash
# Installs a locally built snap and requires it to start (scripts/smoke.sh), up to three tries.
#
#   scripts/smoke_snap.sh <file.snap>
#
# Needs xvfb and sudo. A snap that does not come from the store gets no content connections by
# itself, so the ones the gnome extension uses are made here.
set -uo pipefail

snap=$1
sudo snap install --dangerous "$snap" || exit 1
while read -r plug provider; do
  sudo snap connect "nacho-viewer:$plug" "$provider" || true
done <<'EOF'
gnome-46-2404 gnome-46-2404
gpu-2404 mesa-2404
gtk-3-themes gtk-common-themes
icon-themes gtk-common-themes
sound-themes gtk-common-themes
EOF
snap connections nacho-viewer

# snapd puts each app in a scope of the user's systemd, which a CI runner has not started.
sudo loginctl enable-linger "$USER"
XDG_RUNTIME_DIR=/run/user/$(id -u)
export XDG_RUNTIME_DIR DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus"

for try in 1 2 3; do
  # No X authority file: the snap's private /tmp hides the one xvfb-run makes.
  if xvfb-run -a -s "-ac" bash "$(dirname "$0")/smoke.sh" snap run nacho-viewer README.md; then
    exit 0
  fi
  echo "::warning::the snap did not start (try $try of 3)"
  sleep 10
done
exit 1
