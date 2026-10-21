output "bucket_id" {
  description = "Name of the frontend bucket (target for aws s3 sync)."
  value       = aws_s3_bucket.this.id
}

output "bucket_arn" {
  description = "ARN of the frontend bucket."
  value       = aws_s3_bucket.this.arn
}

output "website_endpoint" {
  description = "S3 website endpoint hostname."
  value       = aws_s3_bucket_website_configuration.this.website_endpoint
}

output "website_url" {
  description = "HTTP URL of the static website."
  value       = "http://${aws_s3_bucket_website_configuration.this.website_endpoint}"
}
