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

output "user_pool_id" {
  description = "Cognito user pool ID."
  value       = module.cognito.user_pool_id
}

output "user_pool_arn" {
  description = "Cognito user pool ARN."
  value       = module.cognito.user_pool_arn
}

output "user_pool_client_id" {
  description = "Public browser app client ID."
  value       = module.cognito.user_pool_client_id
}
