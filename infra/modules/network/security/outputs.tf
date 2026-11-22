output "secrets_endpoint_security_group_id" {
  value = aws_security_group.secrets_endpoint.id
}

output "transcribe_endpoint_security_group_id" {
  value = aws_security_group.transcribe_endpoint.id
}

output "reminders_endpoint_security_group_id" {
  value = aws_security_group.reminders_endpoint.id
}

output "ai_endpoint_security_group_id" {
  value = aws_security_group.ai_endpoints.id
}

output "video_endpoint_security_group_id" {
  value = aws_security_group.video_endpoints.id
}
