#!/bin/sh
# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
# Puts the registration service's Worker on Cloudflare: the code, then its secrets. The database, the TURN key and
# where it answers are cloud/terraform/'s (api.tf), so a deploy never moves it.
#
#   cloud/api/deploy.sh            deploy and set the secrets
#   cloud/api/deploy.sh d1 <args>  wrangler d1 against its database, e.g. d1 execute elyir-api --remote --file x.sql
#   cloud/api/deploy.sh cli <cmd>  the operator's commands (tools/cli.mjs), e.g. cli list
#
# Secrets beside the TURN key come from ~/.config/elyir/api.env, when it has them: RELAY_FRPS_TOKEN (and so the
# watcher's key), RELAY_PAYERS ("bench=<key>"), OFFER_OPEN, PRICE, PAY_URL, and Apple's APNS_KEY, APNS_KEY_ID,
# APNS_TEAM_ID. Without Apple's, /push answers 503 as the box's did.
set -eu
cd "$(dirname "$0")"
TF=../tf.sh
DB=$($TF output -raw api_d1_id)
[ -n "$DB" ] || { echo "no database yet: apply cloud/terraform first"; exit 1; }
set -a
. "$HOME/.config/elyir/cloud-worker.env"
[ -f "$HOME/.config/elyir/api.env" ] && . "$HOME/.config/elyir/api.env"
set +a
CLOUDFLARE_API_TOKEN=$TF_VAR_names_token
CLOUDFLARE_ACCOUNT_ID=$(. "$HOME/.config/elyir/cloud.env" && echo "$CLOUDFLARE_ACCOUNT_ID")
TURN_KEY_ID=$($TF output -raw turn_key_id)
TURN_KEY_TOKEN=$($TF output -raw turn_key)
export CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID TURN_KEY_ID TURN_KEY_TOKEN
CONFIG=.wrangler.deploy.jsonc
SECRETS=$(mktemp)
trap 'rm -f "$CONFIG" "$SECRETS"' EXIT
sed "s/set-by-deploy/$DB/" wrangler.jsonc > "$CONFIG"
export ELYIR_API_CONFIG="$PWD/$CONFIG"
case "${1:-}" in
  d1) shift; npx wrangler d1 "$@" -c "$CONFIG"; exit ;;
  cli) shift; node tools/cli.mjs "$@"; exit ;;
esac
npx wrangler d1 execute elyir-api --remote --file schema.sql -c "$CONFIG" >/dev/null
python3 - "$SECRETS" <<'PY'
import json, os, sys
names = ["TURN_KEY_ID", "TURN_KEY_TOKEN", "RELAY_FRPS_TOKEN", "RELAY_PAYERS", "OFFER_OPEN", "PRICE", "PAY_URL",
         "APNS_KEY", "APNS_KEY_ID", "APNS_TEAM_ID"]
json.dump({n: os.environ[n] for n in names if os.environ.get(n)}, open(sys.argv[1], "w"))
print("secrets:", ", ".join(n for n in names if os.environ.get(n)))
PY
npx wrangler deploy -c "$CONFIG"
npx wrangler secret bulk "$SECRETS" -c "$CONFIG"
