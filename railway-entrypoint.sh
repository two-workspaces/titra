#!/bin/bash
# Railway entrypoint for Titra. railway-setup.mjs checks the variables, waits for MongoDB,
# creates the administrator on the first boot with Titra listening on localhost only (so no
# stranger can register first and become admin), and keeps self sign-up in line with
# ALLOW_SIGNUP. Any setup problem shows a notice page instead of a crash loop.
set -u
cd /app
export PORT="${PORT:-3000}"
notice() { exec node /railway/railway-notice.mjs "$1"; }

case "${ROOT_URL:-}" in
  http://?*|https://?*) export ROOT_URL="${ROOT_URL%/}" ;;
  *) notice "ROOT_URL must be the address people open Titra at, starting with https://, for example https://\${{RAILWAY_PUBLIC_DOMAIN}}. It is \"${ROOT_URL:-}\"." ;;
esac
[ -n "${MONGO_URL:-}" ] || notice "MONGO_URL is empty. It should point at the MongoDB service: mongodb://USER:PASSWORD@HOST:27017/titra?authSource=admin."

case "${ALLOW_SIGNUP:-false}" in
  true|1|yes) ALLOW_SIGNUP=true ;;
  *) ALLOW_SIGNUP=false ;;
esac
export ALLOW_SIGNUP

# Meteor reads its account options from METEOR_SETTINGS. With sign-up closed, the server
# refuses account creation from browsers; administrators still add people under
# Administration > Users. A METEOR_SETTINGS the deployer set is kept and merged.
METEOR_SETTINGS="$(node -e '
  let s = {}; try { s = JSON.parse(process.env.METEOR_SETTINGS || "{}") } catch { process.exit(3) }
  s.packages = s.packages || {}
  s.packages["accounts-base"] = { ...(s.packages["accounts-base"] || {}), forbidClientAccountCreation: process.env.ALLOW_SIGNUP !== "true" }
  process.stdout.write(JSON.stringify(s))')" || notice "METEOR_SETTINGS is not valid JSON. Fix or delete it."
export METEOR_SETTINGS

msg="$(node /railway/railway-setup.mjs)"
case $? in
  0) ;;
  2) notice "$msg" ;;
  *) notice "Titra's first-boot setup failed; the deploy logs show why." ;;
esac

echo "railway: starting Titra on port $PORT (self sign-up $([ "$ALLOW_SIGNUP" = true ] && echo open || echo closed))"
exec "$@"
