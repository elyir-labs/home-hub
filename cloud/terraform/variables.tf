variable "account_id" {
  description = "The Cloudflare account. Set in cloud/terraform/terraform.tfvars (ignored by git) or TF_VAR_account_id."
  type        = string

  validation {
    condition     = can(regex("^[0-9a-f]{32}$", var.account_id))
    error_message = "account_id is 32 hex characters (npx wrangler whoami prints it), not a placeholder."
  }
}

variable "company_zone" {
  description = "The company's zone, where the Elyir Home app has its address."
  type        = string
  default     = "elyir.com"
}

variable "home_project" {
  description = "The Elyir Home app's Pages project. Also its free address: <home_project>.pages.dev."
  type        = string
  default     = "elyir-home"
}

variable "app_zone" {
  description = "The zone of houses' and the services' names, whose certificates are Let's Encrypt's alone (relay/terraform)."
  type        = string
  default     = "elyir.app"
}

variable "app_names" {
  description = "Names under app_zone that Cloudflare answers (names.tf): each gets a custom hostname and its certificate."
  type        = list(string)
  default     = ["houses", "api-next"]
}

variable "app_names_live" {
  description = "Of app_names, those whose record points at Cloudflare. Add a name once its certificate is issued."
  type        = list(string)
  default     = ["houses", "api-next"]
}

variable "names_token" {
  description = "The token names.tf makes, once it exists (TF_VAR_names_token in ~/.config/elyir/cloud-worker.env, written by cloud/tf.sh)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "api_deployed" {
  description = "Whether cloud/api/deploy.sh has put the Worker up, so its route can point at it (api.tf)."
  type        = bool
  default     = true
}
