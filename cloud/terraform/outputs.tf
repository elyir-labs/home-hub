output "home_pages" {
  description = "Where Pages serves the Elyir Home app before any custom address."
  value       = cloudflare_pages_project.home.subdomain
}
