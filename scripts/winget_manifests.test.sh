#!/usr/bin/env bash
# Tests for scripts/winget_manifests.sh, on the shape Komac 2.17.1 printed for v0.1.12.
set -euo pipefail
cd "$(dirname "$0")/.."

SCRIPT=scripts/winget_manifests.sh
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
failures=0

fail() { echo "FAIL $1: $2"; failures=$((failures + 1)); }

komac_output() {
  cat <<'YAML'
Latest version of nuncaeslupus.NachoViewer: 0.1.11
# Created with komac v2.17.1

PackageIdentifier: nuncaeslupus.NachoViewer
PackageVersion: 0.1.12
Installers:
- Architecture: x64
  AppsAndFeaturesEntries:
  - DisplayVersion: 0.1.12
    ProductCode: Nacho Viewer
- Architecture: x64
  AppsAndFeaturesEntries:
  - DisplayName: Nacho
    DisplayVersion: 0.1.12
    ProductCode: '{2C09129B}'
- Architecture: arm64
  AppsAndFeaturesEntries:
  - DisplayVersion: 0.1.12.7
    ProductCode: other
ManifestType: installer
ManifestVersion: 1.12.0

# Created with komac v2.17.1

PackageVersion: 0.1.12
ReleaseNotesUrl: https://example.com/v0.1.12
ManifestType: defaultLocale
ManifestVersion: 1.12.0

# Created with komac v2.17.1

PackageVersion: 0.1.12
ManifestType: version
ManifestVersion: 1.12.0

YAML
}

komac_output | sed 's/$/\r/' | bash "$SCRIPT" "$TMP/ok"
want=$(komac_output | sed -n '2,/^ManifestVersion/p' | sed -e '/^    DisplayVersion: 0.1.12$/d' \
  -e '/^  - DisplayVersion: 0.1.12$/{N;s/.*\n    /  - /}')
[[ "$(cat "$TMP/ok/1.yaml")" == "$want" ]] ||
  fail test_drops_only_repeated_display_version "$(diff <(echo "$want") "$TMP/ok/1.yaml")"
grep -q '^  - ProductCode: Nacho Viewer$' "$TMP/ok/1.yaml" || fail test_keeps_list_entry "dash lost"
grep -q '^  - DisplayVersion: 0.1.12.7$' "$TMP/ok/1.yaml" || fail test_keeps_differing_version "removed"
grep -q '^ReleaseNotesUrl: ' "$TMP/ok/2.yaml" || fail test_splits_files "no locale in 2.yaml"
[[ "$(ls "$TMP/ok")" == $'1.yaml\n2.yaml\n3.yaml' ]] || fail test_splits_files "$(ls "$TMP/ok")"

if echo "Latest version" | bash "$SCRIPT" "$TMP/none" 2>/dev/null; then
  fail test_no_manifests_fails "exited 0"
fi

((failures == 0)) && echo "winget_manifests: ok"
exit $((failures > 0))
