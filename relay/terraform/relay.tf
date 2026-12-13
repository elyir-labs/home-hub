# The box.
#
# One small server whose entire job is to hold a TCP connection open per house and forward bytes it
# cannot read. It holds no certificate and no key for any house; the pass-through property was
# checked on 12 September 2026 and is a property of *not* configuring a plugin, so the one thing
# never to add to the config below is `plugin = "https2http"`. docs/away.md, piece 2.
#
# Bring your own box by setting `relay_ipv4`: nothing here is made, and the records in dns.tf point
# wherever you say. Running your own relay instead of the maker's is a supported path and always
# will be -- docs/service.md, *Rules that do not change*.

locals {
  make_box = var.relay_ipv4 == ""

  # A move to another location: a second box and volume beside this one (relay/README.md, *Moving the relay*).
  make_next = local.make_box && var.relay_next_location != ""
  point_at  = local.make_next && var.relay_use_next ? hcloud_server.next : hcloud_server.relay

  # What the records in dns.tf actually point at: the box made here, or the address you brought.
  relay_ipv4 = local.make_box ? one(local.point_at[*].ipv4_address) : var.relay_ipv4
  relay_ipv6 = local.make_box ? one(local.point_at[*].ipv6_address) : var.relay_ipv6

  box = {
    frp_version = var.frp_version
    auth_token  = var.relay_auth_token
    zone        = var.zone_name
    repository  = var.relay_service_repository
    offer_open  = var.relay_offer_open ? "1" : "0"
    # The service's own name has a secret like any house's. Derived rather than chosen, so there is
    # nothing more to mint or keep: whoever has the relay token already holds the box.
    self_secret = sha256("api:${var.relay_auth_token}")
    # The printer app's name, carried the same way and derived the same way.
    printers_secret = sha256("printers:${var.relay_auth_token}")
    # The Houses app's name, the same way: one more set of static files on this box.
    houses_secret = sha256("houses:${var.relay_auth_token}")
    # And the name that answers "which printers are on this Wi-Fi", the same way again.
    nearby_secret = sha256("nearby:${var.relay_auth_token}")
    # The sender's key for Apple, one line so it fits the env file; empty leaves the sender off.
    apns_key_b64 = base64encode(var.apns_key)
    apns_key_id  = var.apns_key_id
    apns_team_id = var.apns_team_id
  }
}

resource "hcloud_ssh_key" "admin" {
  count = local.make_box ? 1 : 0

  name       = "${var.relay_name}-admin"
  public_key = var.admin_ssh_public_key
}

# Two ports and nothing else. 443 is the whole service: frpc dials in on it and phones arrive on it,
# because frps detects the protocol and multiplexes both onto one port (checked against the frp
# documentation, 19 September 2026). That matters more than it sounds -- a hub that could only dial
# out on an odd port would fail in exactly the places away-from-home is for: hotels, offices and
# mobile networks.
#
# A port scan of this box should find a relay that offers nothing to an unrecognized name, and the
# ssh door. Narrow `admin_cidrs` to your own address if it is ever static.
resource "hcloud_firewall" "relay" {
  count = local.make_box ? 1 : 0

  name = "${var.relay_name}-firewall"

  rule {
    direction   = "in"
    protocol    = "tcp"
    port        = "443"
    source_ips  = ["0.0.0.0/0", "::/0"]
    description = "Every house dials in here, and every phone away arrives here."
  }

  # The address in the name (relay/service/home.py): this box is the nameserver for home.elyir.app,
  # answering each house's name at home with its LAN address. UDP for the questions, TCP for the
  # answers that do not fit a datagram.
  rule {
    direction   = "in"
    protocol    = "udp"
    port        = "53"
    source_ips  = ["0.0.0.0/0", "::/0"]
    description = "home.elyir.app, answered here."
  }

  rule {
    direction   = "in"
    protocol    = "tcp"
    port        = "53"
    source_ips  = ["0.0.0.0/0", "::/0"]
    description = "home.elyir.app over TCP."
  }

  rule {
    direction   = "in"
    protocol    = "tcp"
    port        = "22"
    source_ips  = var.admin_cidrs
    description = "The operator. Key only: cloud-init turns password authentication off."
  }
}

resource "hcloud_server" "relay" {
  count = local.make_box ? 1 : 0

  name         = var.relay_name
  server_type  = var.relay_server_type
  location     = var.relay_location
  image        = var.relay_image
  ssh_keys     = [one(hcloud_ssh_key.admin[*].id)]
  firewall_ids = [one(hcloud_firewall.relay[*].id)]

  public_net {
    ipv4_enabled = true
    ipv6_enabled = true
  }

  user_data = templatefile("${path.module}/cloud-init.yaml.tftpl", merge(local.box, {
    service_ref   = var.relay_service_ref
    volume_device = one(hcloud_volume.data[*].linux_device)
  }))

  labels = {
    role = "relay"
  }

  lifecycle {
    # A change to cloud-init no longer replaces the box by surprise. The live box drifted from the template
    # (the service is updated in place by deploy-service.sh), so every unrelated apply planned to rebuild it.
    # A new template reaches the box with `terraform apply -replace='hcloud_server.relay[0]'`.
    ignore_changes = [user_data]

    precondition {
      condition     = var.admin_ssh_public_key != ""
      error_message = "admin_ssh_public_key is required to make a box: a relay you cannot log in to is a relay you cannot fix. Set relay_ipv4 instead if the box is already yours."
    }
    precondition {
      condition     = (var.apns_key == "") == (var.apns_key_id == "") && (var.apns_key == "") == (var.apns_team_id == "")
      error_message = "apns_key, apns_key_id and apns_team_id go together: all three for the sender to reach Apple, or none to leave it off."
    }
    precondition {
      condition     = var.relay_auth_token != ""
      error_message = "relay_auth_token is required: without it any frpc on the internet could register a proxy on this relay. Generate one with `openssl rand -hex 32`."
    }
  }
}

# What the box must not forget when it is rebuilt: the registration service's file -- every house's
# name, the hash of its secret, and its entitlement -- and the certificate for api.elyir.app. Replacing
# the server (-replace, above) leaves this in place, and it is attached to the next one.
resource "hcloud_volume" "data" {
  count = local.make_box ? 1 : 0

  name     = "${var.relay_name}-data"
  size     = 10
  location = var.relay_location
  format   = "ext4"

  labels = {
    role = "relay"
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "hcloud_volume_attachment" "data" {
  count = local.make_box ? 1 : 0

  volume_id = one(hcloud_volume.data[*].id)
  server_id = one(hcloud_server.relay[*].id)
  automount = false # cloud-init mounts it at /var/lib/relay, where the units expect it
}

# The box a move goes to, made beside the one above and holding nothing until the move copies the volume
# across. The records point here once relay_use_next is set. After the old box is gone, these become the
# relay above by `moved` blocks, so the name "next" never outlives the move.
resource "hcloud_volume" "next" {
  count = local.make_next ? 1 : 0

  name     = "${var.relay_name}-${var.relay_next_location}-data"
  size     = 10
  location = var.relay_next_location
  format   = "ext4"

  labels = {
    role = "relay"
  }
}

resource "hcloud_server" "next" {
  count = local.make_next ? 1 : 0

  name         = "${var.relay_name}-${var.relay_next_location}"
  server_type  = var.relay_next_server_type
  location     = var.relay_next_location
  image        = var.relay_image
  ssh_keys     = [one(hcloud_ssh_key.admin[*].id)]
  firewall_ids = [one(hcloud_firewall.relay[*].id)]

  public_net {
    ipv4_enabled = true
    ipv6_enabled = true
  }

  user_data = templatefile("${path.module}/cloud-init.yaml.tftpl", merge(local.box, {
    service_ref   = coalesce(var.relay_next_service_ref, var.relay_service_ref)
    volume_device = one(hcloud_volume.next[*].linux_device)
  }))

  labels = {
    role = "relay"
  }
}

resource "hcloud_volume_attachment" "next" {
  count = local.make_next ? 1 : 0

  volume_id = one(hcloud_volume.next[*].id)
  server_id = one(hcloud_server.next[*].id)
  automount = false
}

check "next_before_use" {
  assert {
    condition     = !var.relay_use_next || local.make_next
    error_message = "relay_use_next points the records at a box that relay_next_location has not made."
  }
}
