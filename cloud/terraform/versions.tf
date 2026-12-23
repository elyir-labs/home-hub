terraform {
  required_version = ">= 1.9"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.25"
    }
  }

  # Local state at a path outside every checkout, given by cloud/tf.sh at init, so removing a worktree or a checkout
  # never orphans what this made. It moves to R2 at step 6 of docs/cloudflare.md.
  backend "local" {}
}

# CLOUDFLARE_API_TOKEN in the environment, never a variable and never in state.
provider "cloudflare" {}
