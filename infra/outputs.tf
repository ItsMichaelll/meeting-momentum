output "website_url" {
  description = "Public URL of the frontend static website."
  value       = module.s3_frontend.website_url
}

output "frontend_bucket" {
  description = "Name of the bucket the Next.js export is synced into."
  value       = module.s3_frontend.bucket_id
}
