output "vpc_id" {
  value = module.vpc.vpc_id
}

output "private_subnet_ids" {
  value = module.subnets.private_subnet_ids
}

output "secrets_endpoint_security_group_id" {
  value = module.security.secrets_endpoint_security_group_id
}

output "transcribe_endpoint_security_group_id" {
  value = module.security.transcribe_endpoint_security_group_id
}

output "reminders_endpoint_security_group_id" {
  value = module.security.reminders_endpoint_security_group_id
}

output "ai_endpoint_security_group_id" {
  value = module.security.ai_endpoint_security_group_id
}

output "video_endpoint_security_group_id" {
  value = module.security.video_endpoint_security_group_id
}
