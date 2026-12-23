output "home_pages" {
  description = "Where Pages serves the Elyir Home app before any custom address."
  value       = cloudflare_pages_project.home.subdomain
}

output "names_token" {
  description = "names.tf's token, for its provider (cloud/tf.sh keeps it in ~/.config/elyir/cloud-worker.env)."
  sensitive   = true
  value       = cloudflare_account_token.names.value
}

output "api_d1_id" {
  value = try(cloudflare_d1_database.api[0].id, "")
}

output "turn_key_id" {
  value = try(cloudflare_calls_turn_app.api[0].uid, "")
}

output "turn_key" {
  value     = try(cloudflare_calls_turn_app.api[0].key, "")
  sensitive = true
}
