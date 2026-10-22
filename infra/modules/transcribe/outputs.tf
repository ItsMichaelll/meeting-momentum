output "transcribe_bucket_id"{
    description = "Name of transcribe bucket"
    value = aws_s3_bucket.this.id
}

output "transcribe_bucket_arn"{
    description = "ARN of transcribe bucket"
    value = aws_s3_bucket.this.arn
}