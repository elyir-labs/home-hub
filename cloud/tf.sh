#!/bin/sh
# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
# Terraform for what the maker runs on Cloudflare (docs/cloudflare.md), with its token loaded and its state kept
# outside every checkout:
#
#   cloud/tf.sh plan        the plan, saved as cloud/terraform/cloud.tfplan
#   cloud/tf.sh apply       applies exactly that saved plan
#   cloud/tf.sh <anything>  any other terraform command, e.g. import or state list
#
# The token is CLOUDFLARE_API_TOKEN, from the environment or ~/.config/elyir/cloud.env, which also holds
# CLOUDFLARE_ACCOUNT_ID (TF_VAR_account_id is taken from it).
set -eu
cd "$(dirname "$0")/terraform"
ENV="${ELYIR_CLOUD_ENV:-$HOME/.config/elyir/cloud.env}"
[ -f "$ENV" ] && { set -a; . "$ENV"; set +a; }
NAMES="${ELYIR_CLOUD_NAMES_ENV:-$HOME/.config/elyir/cloud-worker.env}"   # names.tf's own token, written after an apply
[ -f "$NAMES" ] && { set -a; . "$NAMES"; set +a; }
: "${CLOUDFLARE_API_TOKEN:?set CLOUDFLARE_API_TOKEN, or put it in $ENV}"
[ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ] && export TF_VAR_account_id="${TF_VAR_account_id:-$CLOUDFLARE_ACCOUNT_ID}"
STATE="${ELYIR_CLOUD_STATE:-$HOME/.local/state/elyir/cloud.tfstate}"
mkdir -p "$(dirname "$STATE")"
terraform init -input=false -reconfigure -backend-config="path=$STATE" >/dev/null
case "${1:?plan, apply or a terraform command}" in
  plan)  shift; terraform plan -no-color -out=cloud.tfplan "$@" ;;
  apply) [ -f cloud.tfplan ] || { echo "no cloud.tfplan: run cloud/tf.sh plan first"; exit 1; }
         terraform apply -no-color cloud.tfplan && rm -f cloud.tfplan
         ( umask 077; printf 'TF_VAR_names_token=%s\n' "$(terraform output -raw names_token)" > "$NAMES.new" ) && mv "$NAMES.new" "$NAMES" ;;
  *)     terraform "$@" ;;
esac
