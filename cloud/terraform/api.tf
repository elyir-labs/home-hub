# The registration service and each house's door as a Worker (cloud/api/, docs/away-direct.md), tried first at
# api-next.elyir.app while the relay's box keeps answering api.elyir.app. Its database and Cloudflare's TURN are made
# here; the code goes up with cloud/api/deploy.sh, and the route only once it has (var.api_deployed), since a route
# can't name a Worker that isn't there yet.
resource "cloudflare_d1_database" "api" {
  count      = local.ready ? 1 : 0
  provider   = cloudflare.names
  account_id = var.account_id
  name       = "elyir-api"
  read_replication = {
    mode = "disabled"
  }

  lifecycle {
    prevent_destroy = true
  }
}

# The video relay that replaces coturn on the box: a login is minted per request from this key (cloud/api/src/turn.ts).
resource "cloudflare_calls_turn_app" "api" {
  count      = local.ready ? 1 : 0
  provider   = cloudflare.names
  account_id = var.account_id
  name       = "elyir-api"

  depends_on = [cloudflare_account_token.names] # its Calls right arrives with this same apply
}

resource "cloudflare_workers_route" "api" {
  for_each = local.ready && var.api_deployed ? toset([for n in local.names : n if startswith(n, "api")]) : toset([])
  provider = cloudflare.names
  zone_id  = data.cloudflare_zone.company.zone_id
  pattern  = "${each.value}.${var.app_zone}/*"
  script   = "elyir-api"
}
