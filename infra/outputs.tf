output "website_url" {
  description = "Public URL of the frontend static website."
  value       = module.s3_frontend.website_url
}

output "frontend_bucket" {
  description = "Name of the bucket the Next.js export is synced into."
  value       = module.s3_frontend.bucket_id
}

output "api_invoke_url" {
  description = "URL of the deployed API Gateway route."
  value       = module.api_gateway.invoke_url
}

output "db_endpoint" {
  description = "RDS endpoint (host:port) for the backend Lambdas."
  value       = module.database.endpoint
}

output "db_name" {
  description = "Name of the application database on the RDS instance."
  value       = module.database.name
}
