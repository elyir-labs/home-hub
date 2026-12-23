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
