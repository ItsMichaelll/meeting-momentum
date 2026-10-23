output "transcribe_bucket_id" {
  description = "Name of transcribe bucket"
  value       = aws_s3_bucket.transcribe_bucket.id
}

output "transcribe_bucket_arn" {
  description = "ARN of transcribe bucket"
  value       = aws_s3_bucket.transcribe_bucket.arn
}
