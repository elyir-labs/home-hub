# Names under elyir.app that Cloudflare answers rather than the relay's box (docs/away-direct.md): houses.elyir.app,
# api-next.elyir.app (api.tf) while the registration service's Worker is tried, and api.elyir.app when it moves.
#
# elyir.app lets only Let's Encrypt issue, and never a wildcard, so that no certificate covers a house's name, and it
# has no Universal SSL (relay/terraform/dns.tf). A Pages or Workers custom domain there orders a certificate for the
# apex and a wildcard, which that refuses, on purpose. So each name is a custom hostname of elyir.com (Cloudflare for
# SaaS, free for 100 names) with a certificate for that one name, and its record in elyir.app stays gray: a CNAME to
# app-origin.elyir.com, whose own CAA lets Cloudflare's CAs issue for exactly the names that point at it. A CA checks
# the CAA at the name a CNAME leads to before the parents of the name it was asked for. The certificate is proved over
# delegated DCV (_acme-challenge, a CNAME to Cloudflare), so it is issued before any traffic moves. The same recipe
# carries Bench Cloud's cloud.elyir.app (bench-cloud infra/worker.tf).

# The cloud token (cloud.env) can make tokens but not custom hostnames or Workers, so it makes one that can, for these
# names alone. cloud/tf.sh keeps it in ~/.config/elyir/cloud-worker.env after an apply, and the `names` provider below
# uses it from the next plan on.
data "cloudflare_account_api_token_permission_groups_list" "all" {
  account_id = var.account_id
}

data "cloudflare_zone" "app" {
  filter = {
    name = var.app_zone
  }
}

locals {
  names_account_rights = distinct([
    for g in data.cloudflare_account_api_token_permission_groups_list.all.result : g.id
    if contains(["Workers Scripts Write", "D1 Write", "Workers Observability Read", "Calls Write"], g.name)
  ])
  names_zone_rights = distinct([
    for g in data.cloudflare_account_api_token_permission_groups_list.all.result : g.id
    if contains(["Workers Routes Write", "DNS Write", "Zone Read", "SSL and Certificates Write"], g.name)
  ])
  app_names = toset(var.app_names)
  origin    = "app-origin.${var.company_zone}"
}

resource "cloudflare_account_token" "names" {
  account_id = var.account_id
  name       = "elyir.app names (home-hub cloud/terraform/names.tf)"

  policies = [
    {
      effect            = "allow"
      permission_groups = [for id in local.names_account_rights : { id = id }]
      resources         = jsonencode({ "com.cloudflare.api.account.${var.account_id}" = "*" })
    },
    {
      effect            = "allow"
      permission_groups = [for id in local.names_zone_rights : { id = id }]
      resources = jsonencode({
        for z in [data.cloudflare_zone.company.zone_id, data.cloudflare_zone.app.zone_id] : "com.cloudflare.api.account.zone.${z}" => "*"
      })
    },
  ]

  lifecycle {
    precondition {
      condition     = length(local.names_account_rights) == 4 && length(local.names_zone_rights) == 4
      error_message = "Some of Cloudflare's permission groups for the names token weren't found by name."
    }
  }
}

provider "cloudflare" {
  alias     = "names"
  api_token = var.names_token != "" ? var.names_token : "none-yet-${join("", [for i in range(32) : "0"])}"
}

locals {
  ready = nonsensitive(var.names_token != "")
  names = local.ready ? local.app_names : toset([])
}

resource "cloudflare_dns_record" "origin" {
  count   = local.ready ? 1 : 0
  zone_id = data.cloudflare_zone.company.zone_id
  name    = local.origin
  type    = "A"
  content = "192.0.2.1"
  proxied = true
  ttl     = 1
  comment = "Where elyir.app's Cloudflare names arrive; Workers answer them (home-hub cloud/terraform)"
}

resource "cloudflare_dns_record" "origin_caa" {
  for_each = local.ready ? { "letsencrypt.org" = "issue", "pki.goog" = "issue", "ssl.com" = "issue", ";" = "issuewild" } : {}
  zone_id  = data.cloudflare_zone.company.zone_id
  name     = local.origin
  type     = "CAA"
  ttl      = 300
  comment  = "Who may issue for elyir.app's Cloudflare names (home-hub cloud/terraform)"
  data     = { flags = 0, tag = each.value, value = each.key }
}

resource "cloudflare_custom_hostname_fallback_origin" "company" {
  count    = local.ready ? 1 : 0
  provider = cloudflare.names
  zone_id  = data.cloudflare_zone.company.zone_id
  origin   = local.origin

  depends_on = [cloudflare_dns_record.origin]
}

data "cloudflare_dcv_delegation" "company" {
  count    = local.ready ? 1 : 0
  provider = cloudflare.names
  zone_id  = data.cloudflare_zone.company.zone_id
}

resource "cloudflare_custom_hostname" "app" {
  for_each = local.names
  provider = cloudflare.names
  zone_id  = data.cloudflare_zone.company.zone_id
  hostname = "${each.value}.${var.app_zone}"
  ssl = {
    method   = "txt"
    type     = "dv"
    wildcard = false
    settings = { min_tls_version = "1.2" }
  }

  depends_on = [cloudflare_custom_hostname_fallback_origin.company]
}

resource "cloudflare_dns_record" "owner" {
  for_each = local.names
  zone_id  = data.cloudflare_zone.app.zone_id
  name     = "_cf-custom-hostname.${each.value}.${var.app_zone}"
  type     = "TXT"
  content  = "\"${try(cloudflare_custom_hostname.app[each.value].ownership_verification.value, "verified")}\""
  ttl      = 300
  comment  = "Says ${each.value}.${var.app_zone} is Cloudflare's to answer (home-hub cloud/terraform)"

  # Cloudflare stops showing the token once the name is verified.
  lifecycle {
    ignore_changes = [content]
  }
}

resource "cloudflare_dns_record" "dcv" {
  for_each = local.names
  zone_id  = data.cloudflare_zone.app.zone_id
  name     = "_acme-challenge.${each.value}.${var.app_zone}"
  type     = "CNAME"
  content  = "${each.value}.${var.app_zone}.${data.cloudflare_dcv_delegation.company[0].uuid}.dcv.cloudflare.com"
  proxied  = false
  ttl      = 300
  comment  = "Proves this one name to a CA (home-hub cloud/terraform)"
}

# The name itself, which until now the relay's wildcard answered (relay/terraform/dns.tf). Only once its certificate
# is issued (var.app_names_live), so a phone never meets a name with none.
resource "cloudflare_dns_record" "name" {
  for_each = toset([for n in local.names : n if contains(var.app_names_live, n)])
  zone_id  = data.cloudflare_zone.app.zone_id
  name     = "${each.value}.${var.app_zone}"
  type     = "CNAME"
  content  = local.origin
  proxied  = false
  ttl      = 300
  comment  = "Answered by Cloudflare (home-hub cloud/terraform/names.tf), not the relay's box"
}

# houses.elyir.app: the files Pages serves at home.elyir.com (cloud/workers/houses.js).
resource "cloudflare_workers_script" "houses" {
  count              = contains(local.names, "houses") ? 1 : 0
  provider           = cloudflare.names
  account_id         = var.account_id
  script_name        = "houses-elyir-app"
  main_module        = "houses.js"
  content_file       = "${path.module}/../workers/houses.js"
  content_sha256     = filesha256("${path.module}/../workers/houses.js")
  compatibility_date = "2026-12-01"
  bindings           = [{ type = "plain_text", name = "PAGES", text = cloudflare_pages_project.home.subdomain }]
}

resource "cloudflare_workers_route" "houses" {
  count    = contains(local.names, "houses") ? 1 : 0
  provider = cloudflare.names
  zone_id  = data.cloudflare_zone.company.zone_id
  pattern  = "houses.${var.app_zone}/*"
  script   = cloudflare_workers_script.houses[0].script_name
}
