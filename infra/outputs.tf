output "website_url" {
  description = "Public URL of the frontend static website."
  value       = module.s3_frontend.website_url
}

output "frontend_bucket" {
  description = "Name of the bucket the Next.js export is synced into."
  value       = module.s3_frontend.bucket_id
}

output "media_bucket" {
  description = "Private bucket holding uploaded meeting recordings."
  value       = module.s3_media.bucket_id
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


output "lambda_function_name" {
  description = "name of the lambda function"
  value       = module.lambda.function_name

}
output "lambda_function_arn" {
  description = "arn for lambda function"
  value       = module.lambda.function_arn
}

output "lambda_function_url" {
  description = "url for lambda function route"
  value       = module.lambda.function_url
}

output "schema_initializer_name" {
  description = "One-time schema initializer for a fresh appdb."
  value       = module.lambda.schema_initializer_name
}

output "reminder_topic_arn" {
  description = "SNS topic that delivers action-item reminder emails."
  value       = module.sns.topic_arn
}

output "reminder_function_name" {
  description = "Lambda that sends a reminder when its schedule runs."
  value       = module.lambda.reminder_function_name
}
