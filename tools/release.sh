#!/usr/bin/env bash
# Usage: tools/release.sh <build number>
# The app's code lives in src/ (one file per area, joined in name order; src/lazy/ holds screens loaded on first use). This script:
#   1. bumps every version string for the new build,
#   2. joins src/*.js into app.js (readable, generated: don't edit it by hand),
#   3. rebuilds app.min.js, the file the site actually loads.
set -euo pipefail
N="$1"; cd "$(dirname "$0")/.."
if [ -f tools/.appjs.sha ] && [ "$(sha256sum app.js | cut -d' ' -f1)" != "$(cat tools/.appjs.sha)" ]; then
  echo "app.js was edited directly. Make the change in src/ instead (app.js is rebuilt from src/)." >&2; exit 1; fi
sed -i -E "s/styles\.css\?v=[0-9]+/styles.css?v=$N/; s/app\.min\.js\?v=[0-9]+/app.min.js?v=$N/; s/<!-- app\.js\?v=[0-9]+/<!-- app.js?v=$N/; s/build [0-9]+<\/p>/build $N<\/p>/" index.html
sed -i -E "s/venues\.js\?v=[0-9]+/venues.js?v=$N/; s/^const APP_V = \"[0-9]+\";/const APP_V = \"$N\";/" src/*.js src/lazy/*.js
sed -i -E "s/^const V = \"[0-9]+\";/const V = \"$N\";/; s/pitlog-v[0-9]+/pitlog-v$N/" sw.js
rm -f lazy-*.js lazy-*.min.js
node tools/split.js "$N"   # app.js plus lazy-<name>.js for each src/lazy/<name>.js (see tools/split.js)
sha256sum app.js | cut -d' ' -f1 > tools/.appjs.sha
ESB="${ESBUILD:-$(command -v esbuild || echo /opt/npm-tools/node_modules/@esbuild/linux-x64/bin/esbuild)}"
"$ESB" app.js --minify --format=esm --target=es2020 --legal-comments=none --log-level=warning --outfile=app.min.js
for f in lazy-*.js; do case "$f" in *.min.js) ;; *) "$ESB" "$f" --minify --format=esm --target=es2020 --legal-comments=none --log-level=warning --outfile="${f%.js}.min.js";; esac; done
grep -q "venues.js?v=$N" app.min.js && grep -q "app.min.js?v=$N" index.html && echo "Build $N ready"
