# What the maker runs on Cloudflare

Where the services that ran on Hetzner go (`docs/cloudflare.md`, decided 22 December 2026). It starts with the Elyir
Home app's files; each later step adds its piece here.

What `terraform/` makes so far:

- the Pages project `elyir-home`, serving the Elyir Home app at `home.elyir.com` (`home.tf`). Its files come from
  `tools/publish-houses.sh`, which also publishes them to the relay box for `houses.elyir.app` until that address
  moves; its headers are `app/houses/public/_headers`, held to the box's by `app/tests/housesHeaders.test.ts`.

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
