# The Elyir Home app's own address (design/one-app/, A): home.elyir.com, served by the relay box exactly as
# houses.elyir.app is (relay/terraform/cloud-init.yaml.tftpl). Pointing at houses.elyir.app rather than at the box's
# address keeps that address in one place, the relay's own Terraform.
#
# `proxied = false` for the relay's reason: the app holds the passes to every house on a phone, and Cloudflare's
# orange cloud would terminate its TLS somewhere other than the box that serves it. The certificate is the box's own,
# proved over TLS-ALPN through the relay like every house's.
resource "cloudflare_dns_record" "home" {
  zone_id = data.cloudflare_zone.site.zone_id
  name    = "home.${var.zone_name}"
  type    = "CNAME"
  content = "houses.elyir.app"
  ttl     = 300
  proxied = false
  comment = "The Elyir Home app, on the relay box. Gray cloud on purpose: proxying would terminate TLS at Cloudflare."
}
