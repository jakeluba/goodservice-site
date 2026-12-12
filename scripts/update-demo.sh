#!/usr/bin/env bash
# Restages the free web demo from a network-game checkout and copies it to demo/.
#   scripts/update-demo.sh <path to network-game>
# Runs tools/stage-demo.cjs there (output: demo-dist/), replaces demo/ here with
# it, and writes demo/VERSION with the game's commit. Commit the result.
set -euo pipefail
game="${1:?usage: scripts/update-demo.sh <path to network-game>}"
game="$(cd "$game" && pwd)"
site="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$game/tools/stage-demo.cjs" ] || { echo "not a network-game checkout: $game" >&2; exit 1; }

(cd "$game" && node tools/stage-demo.cjs)
[ -f "$game/demo-dist/index.html" ] || { echo "staging produced no demo-dist/index.html" >&2; exit 1; }

sha="$(git -C "$game" rev-parse HEAD)"
dirty=""
[ -z "$(git -C "$game" status --porcelain)" ] || dirty=" (with uncommitted or untracked changes)"

# Copy beside demo/ first, so a failed copy leaves the old demo in place.
rm -rf "$site/demo.new"
cp -R "$game/demo-dist" "$site/demo.new"
rm -rf "$site/demo"
mv "$site/demo.new" "$site/demo"
printf '%s%s\nstaged %s\n' "$sha" "$dirty" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$site/demo/VERSION"

# GitHub Pages limits: 100 MB per file, 1 GB per site.
big="$(find "$site/demo" -type f -size +50M)"
[ -z "$big" ] || { echo "files over 50 MB (Pages limit is 100 MB):" >&2; echo "$big" >&2; exit 1; }
echo "demo/: $(du -sh "$site/demo" | cut -f1) in $(find "$site/demo" -type f | wc -l) files, game commit ${sha:0:12}$dirty"
