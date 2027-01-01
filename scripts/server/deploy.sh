#!/usr/bin/env bash
# Keeps the server on the newest main branch: fetches it, builds it, and only then switches the site over. Started every minute by
# ceylonry-deploy.timer (setup.sh deploys). The repository is public, so no key or password is needed here or on GitHub.
# Runs as the user "deploy", which has no admin rights, because a build runs whatever code is on main.
# If a build fails the old version stays online, and the same version is tried again after 15 minutes.
set -euo pipefail

REPO=${REPO:-https://github.com/ceylonleadssystem-io/clscashflow.git}
BASE=${BASE:-/srv/ceylonry}
# Only these are public. The repository also holds server code, tests and notes, so a new public folder must be added here.
PUBLIC=(assets cashflow reservation-system app help downloads pos-react/dist sw.js robots.txt sitemap.xml llms.txt manifest.webmanifest)

new=$(git ls-remote "$REPO" refs/heads/main | cut -f1)
[ -n "$new" ] || { echo "GitHub gave no version for main" >&2; exit 1; }
[ "$new" != "$(cat "$BASE/current/REVISION" 2>/dev/null || true)" ] || exit 0
if [ "$new" = "$(cat "$BASE/failed" 2>/dev/null || true)" ] && [ -z "$(find "$BASE/failed" -mmin +15)" ]; then exit 0; fi

echo "updating to $new"
echo "$new" >"$BASE/failed" # cleared at the end, so a build that stops anywhere counts as failed
cd "$BASE"
[ -d src/.git ] || git clone -q --depth 1 --branch main "$REPO" src
cd src
git fetch -q --depth 1 origin "$new"
git checkout -qf --detach "$new"
git clean -qfdx -e downloads # start from exactly what is on main
npm run build

out="$BASE/releases/$new"
rm -rf "$out"
mkdir -p "$out/public"
for p in "${PUBLIC[@]}" *.html; do
	[ -e "$p" ] || continue
	mkdir -p "$out/public/$(dirname "$p")"
	cp -R "$p" "$out/public/$(dirname "$p")/"
done
[ -s "$out/public/index.html" ] && [ -s "$out/public/pos-react/dist/index.html" ] || { echo "the build has no start page, keeping the old version" >&2; exit 1; }

# the server functions, next to the pages but not public; --check stops the update when one of them cannot be loaded
mkdir -p "$out/server/scripts/server"
cp -R netlify package.json pnpm-lock.yaml pnpm-workspace.yaml "$out/server/"
cp scripts/server/{functions.cjs,pg-store.cjs,pos-tables.json} "$out/server/scripts/server/"
(cd "$out/server" && npx -y pnpm@10 install --prod --frozen-lockfile && node scripts/server/functions.cjs --check)
echo "$new" >"$out/REVISION"

ln -sfn "$out" "$BASE/next"
mv -Tf "$BASE/next" "$BASE/current" # one step, so visitors never meet a half-updated site; the function server sees it and restarts itself
rm -f "$BASE/failed"
ls -1dt "$BASE"/releases/* | tail -n +4 | xargs -r rm -rf # keeps the last three
echo "now on $new"
