#!/usr/bin/env bash
# Splits the manifests `komac update --dry-run` prints on stdin into one file each, without the
# DisplayVersion that only repeats PackageVersion (winget's reviewers ask to leave it out).
# Komac writes that field itself and has no flag against it.
#
#   komac update <id> --version <version> --urls <url>... --dry-run | scripts/winget_manifests.sh <dir>
#
# Fails unless it gets the installer, default locale and version manifests: `komac submit`
# exits 0 on a folder it cannot use.
set -euo pipefail

dir=${1:?usage: $0 <dir>}
mkdir -p "$dir"

# Komac writes CRLF.
tr -d '\r' | awk -v dir="$dir" '
  /^# Created with komac/ { file = sprintf("%s/%d.yaml", dir, ++n) }
  file == "" { next }
  /^PackageVersion: / { version = $2 }
  # The first key of a list entry carries its dash: hand that to the next key of the same entry.
  dash != "" {
    if (index($0, blank) == 1 && substr($0, length(blank) + 1, 1) != " ") $0 = dash substr($0, length(blank) + 1)
    else print held > file
    dash = ""
  }
  $1 == "DisplayVersion:" && $2 == version { next }
  $1 == "-" && $2 == "DisplayVersion:" && $3 == version {
    held = $0
    dash = substr($0, 1, index($0, "D") - 1)
    blank = dash
    sub(/-/, " ", blank)
    next
  }
  { print > file }
  /^ManifestVersion: / { close(file); file = "" }
'

for type in installer defaultLocale version; do
  grep -qsx "ManifestType: $type" "$dir"/*.yaml || {
    echo "error: no $type manifest in Komac's output" >&2
    exit 1
  }
done
