# What the maker runs on Cloudflare

Where the services that ran on Hetzner go (`docs/cloudflare.md`, decided 22 December 2026). It starts with the Elyir
Home app's files; each later step adds its piece here.

What `terraform/` makes so far:

- the Pages project `elyir-home`, serving the Elyir Home app at `home.elyir.com` (`home.tf`). Its files come from
  `tools/publish-houses.sh`; its headers are `app/houses/public/_headers`, held to the box's by
  `app/tests/housesHeaders.test.ts` until the box goes.
- `houses.elyir.app`, the old address an iPhone's Home Screen app keeps, served from the same project by a Worker that
  passes each request on to `elyir-home.pages.dev` (`names.tf`, `workers/houses.js`). A name in `elyir.app` can't be a
  Pages or Workers custom domain, because Cloudflare orders a wildcard certificate there that the zone's CAA refuses; it
  is a custom hostname of `elyir.com` instead (Cloudflare for SaaS), its record a gray CNAME to `app-origin.elyir.com`,
  whose own CAA lets Cloudflare's CAs issue for it alone. `app_names` makes the hostname and its certificate,
  `app_names_live` points the name at it once the certificate is active. The token for that is made here too and kept in
  `~/.config/elyir/cloud-worker.env` by `tf.sh`.

- the registration service and each house's door, as the Worker in `../api/` on the D1 database `elyir-api`, with
  Cloudflare's TURN key for the video relay (`api.tf`). It answers at `api-next.elyir.app` while it is tried; the relay's
  box still answers `api.elyir.app`. The code goes up with `api/deploy.sh`, which takes the box's secrets that carry
  over (the frps token for the watcher's key, the payers, Apple's key) from `~/.config/elyir/api.env`;
  `api/deploy.sh cli list` and the rest are the operator's commands that were `cli.py` on the box.

## Applying

The token and the account go in `~/.config/elyir/cloud.env`, outside every checkout:

```sh
CLOUDFLARE_API_TOKEN=...     # Account > Cloudflare Pages > Edit, Zone > DNS > Edit on elyir.com
CLOUDFLARE_ACCOUNT_ID=...
```

```sh
cloud/tf.sh plan             # saved as cloud/terraform/cloud.tfplan
cloud/tf.sh apply            # exactly that plan
```

The state is `~/.local/state/elyir/cloud.tfstate` (or `ELYIR_CLOUD_STATE`), never inside a checkout, so removing a
worktree can't orphan what it made. It moves to R2 at the move's last step.

**Taking a record over from another directory's state**, as `home.elyir.com` was from `site/terraform` on 22 December:
`cloud/tf.sh import cloudflare_dns_record.<name> <zone id>/<record id>`, then `terraform state rm` it where it was and
delete it from that directory's files, in the same sitting, so no two states hold one record.
