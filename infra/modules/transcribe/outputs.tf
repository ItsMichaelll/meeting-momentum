output "transcribe_bucket_id" {
  description = "Name of transcribe bucket"
  value       = aws_s3_bucket.transcribe_bucket.id
}

output "vocabulary_name" {
  description = "Custom vocabulary applied to meeting transcription jobs."
  value       = aws_transcribe_vocabulary.meeting.vocabulary_name
}

output "transcribe_bucket_arn" {
  description = "ARN of transcribe bucket"
  value       = aws_s3_bucket.transcribe_bucket.arn
}
