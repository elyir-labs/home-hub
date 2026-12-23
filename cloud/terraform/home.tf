# The Elyir Home app (design/one-app/, A) on Pages, at home.elyir.com (docs/cloudflare.md, step 1). Its files are
# uploaded by tools/publish-houses.sh, never built here, and its headers are app/houses/public/_headers.
#
# The address was a gray-cloud CNAME to the relay box, made by site/terraform/home.tf. It is proxied now because Pages
# serves it: Cloudflare holds this certificate, as it does hub.elyir.com's. houses.elyir.app is the same project,
# reached through a Worker in names.tf, because elyir.app's CAA refuses a Pages certificate.
data "cloudflare_zone" "company" {
  filter = {
    name = var.company_zone
  }
}

resource "cloudflare_pages_project" "home" {
  account_id        = var.account_id
  name              = var.home_project
  production_branch = "main"

  # Pages refuses a project whose two environments differ on fail_open, and reports both, so both are said.
  deployment_configs = {
    production = { fail_open = true }
    preview    = { fail_open = true }
  }
}

resource "cloudflare_pages_domain" "home" {
  account_id   = var.account_id
  project_name = cloudflare_pages_project.home.name
  name         = "home.${var.company_zone}"
}

# Brought over from site/terraform's state (cloud/README.md), so the address changes in place and never goes missing.
resource "cloudflare_dns_record" "home" {
  zone_id = data.cloudflare_zone.company.zone_id
  name    = "home.${var.company_zone}"
  type    = "CNAME"
  content = cloudflare_pages_project.home.subdomain
  ttl     = 1
  proxied = true
  comment = "The Elyir Home app, served by Pages (cloud/terraform)."
}
