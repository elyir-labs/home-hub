variable "zone_name" {
  description = "The domain every house is a subdomain of."
  type        = string
  default     = "elyir.app"
}

variable "relay_ipv4" {
  description = <<-EOT
    Bring your own box. Set this to an address that already runs frps and nothing is rented here:
    relay.tf makes no server and the records below point where you say. Leave it empty -- the
    default -- and the box in relay.tf is made and its address is used.

    Running your own relay instead of the maker's is a supported path and always will be.
    docs/service.md, *Rules that do not change*.
  EOT
  type        = string
  default     = ""

  validation {
    condition     = var.relay_ipv4 == "" || can(regex("^([0-9]{1,3}\\.){3}[0-9]{1,3}$", var.relay_ipv4))
    error_message = "relay_ipv4 must be a bare IPv4 address, or empty to make the box in relay.tf."
  }
}

variable "relay_ipv6" {
  description = "The address of your own box over IPv6, if it has one. Ignored when one is made here."
  type        = string
  default     = ""
}

variable "relay_name" {
  description = "What the box is called, to Hetzner and to whoever comes looking in a year."
  type        = string
  default     = "elyir-relay"
}

variable "relay_server_type" {
  description = <<-EOT
    The smallest thing that does this job. An idle house is one held-open TCP connection, so the
    constraint is bandwidth and not cores -- docs/service.md has the arithmetic. `cpx11` (2 vCPU,
    2 GB) is the smallest Ashburn offers; the relay used about 1 GB on 13 December 2026.
  EOT
  type        = string
  default     = "cpx11"
}

variable "relay_location" {
  description = <<-EOT
    Decided 13 December 2026: Ashburn, because the maker and most houses are in the US and every
    request from a phone away from home crossed the Atlantic twice from the EU. Hetzner's US
    locations include less traffic (1 TB on a cpx11, then $1.20/TB) than its EU ones (20 TB).
    Moving it again is relay/README.md, *Moving the relay to another location*.
  EOT
  type        = string
  default     = "ash"
}

variable "relay_image" {
  description = "Pinned rather than latest, so a rebuild a year from now is the same box."
  type        = string
  default     = "debian-12"
}

variable "coturn_version" {
  description = "The video relay's image tag (coturn/coturn), pinned so a rebuilt box runs what was tested."
  type        = string
  default     = "4.19.2-debian"
}

variable "frp_version" {
  description = <<-EOT
    Pinned to what was tested on 12 September 2026. The pass-through property is the whole point of
    this box, so the version that was checked is the version that runs. Moving it means checking it
    again -- docs/away.md, *What was verified*.
  EOT
  type        = string
  default     = "0.71.0"
}

variable "relay_auth_token" {
  description = <<-EOT
    What stops any frpc on the internet registering a proxy here. Generate with
    `openssl rand -hex 32`. This is the interim answer for one house: step 4 replaces it with the
    registration service asking, per house, whether there is an entitlement. docs/service.md.
  EOT
  type        = string
  default     = ""
  sensitive   = true
}

variable "admin_ssh_public_key" {
  description = "The operator's public key. A relay you cannot log in to is a relay you cannot fix."
  type        = string
  default     = ""
}

variable "admin_cidrs" {
  description = <<-EOT
    Who may reach ssh. Narrow this to your own address if it is ever static; the default is open
    because a home address usually is not, and password authentication is off either way.
  EOT
  type        = list(string)
  default     = ["0.0.0.0/0", "::/0"]
}

variable "relay_service_repository" {
  description = "Where the box builds the registration service from. A fork running its own relay points this at itself."
  type        = string
  default     = "elyir-labs/home-hub"
}

variable "relay_service_ref" {
  description = <<-EOT
    The commit, tag or branch of relay/service the box builds and runs. A commit is the honest pin: the
    box builds it once and keeps it, so moving to new service code is a new ref, which replaces the
    box (its volume carries every house across). Docker tags it with this, so no slashes.
  EOT
  type        = string
  default     = "main"

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+$", var.relay_service_ref))
    error_message = "relay_service_ref becomes a docker tag: letters, numbers, dots, dashes and underscores only."
  }
}

variable "relay_offer_open" {
  description = <<-EOT
    Whether the panel may offer the relay to a household at all. False until a household can actually pay:
    the panel never shows a promise the house cannot keep, and an address nobody can pay for is one. Houses
    granted by hand (relay/README.md) are carried either way.
  EOT
  type        = bool
  default     = false
}

variable "apns_key" {
  description = <<-EOT
    The sender's key for Apple's push service (relay/service/push.py): the whole .p8 file Apple hands out once,
    BEGIN and END lines included. It signs every notification the store app is sent, so it lives only in the
    operator's gitignored terraform.tfvars and on the box in a file only the service reads. Empty, the default,
    leaves the sender off: it answers 503 and every house keeps its phones for when it is on.
  EOT
  type        = string
  default     = ""
  sensitive   = true

  validation {
    condition     = var.apns_key == "" || strcontains(var.apns_key, "BEGIN PRIVATE KEY")
    error_message = "apns_key must be the .p8 file's contents, starting -----BEGIN PRIVATE KEY-----, or empty."
  }
}

variable "apns_key_id" {
  description = "The ten-character id Apple shows beside that key."
  type        = string
  default     = ""
  sensitive   = true

  validation {
    condition     = var.apns_key_id == "" || can(regex("^[A-Z0-9]{10}$", var.apns_key_id))
    error_message = "apns_key_id is ten capital letters and digits, or empty."
  }
}

variable "apns_team_id" {
  description = "The Apple developer team the key belongs to: ten characters, from the developer account's membership page."
  type        = string
  default     = ""
  sensitive   = true

  validation {
    condition     = var.apns_team_id == "" || can(regex("^[A-Z0-9]{10}$", var.apns_team_id))
    error_message = "apns_team_id is ten capital letters and digits, or empty."
  }
}
