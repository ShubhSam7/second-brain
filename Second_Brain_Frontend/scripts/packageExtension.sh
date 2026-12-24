#!/bin/sh
# Builds the download offered on /extension. Run after any change in ../extension/src.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -R "$here/../extension/src" "$tmp/second-brain-extension"
out="$here/public/second-brain-extension.zip"
rm -f "$out"
(cd "$tmp" && zip -qrX "$out" second-brain-extension -x '*.DS_Store')
echo "Wrote $out"
