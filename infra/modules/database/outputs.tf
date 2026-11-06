output "name" {
  value = aws_db_instance.application.db_name
}

output "endpoint" {
  value = aws_db_instance.application.endpoint
}

output "port" {
  value = aws_db_instance.application.port
}

output "username" {
  value     = aws_db_instance.application.username
  sensitive = true
}

output "allocated_storage" {
  value = aws_db_instance.application.allocated_storage
}

output "engine" {
  value = aws_db_instance.application.engine
}

output "engine_version" {
  value = aws_db_instance.application.engine_version
}

output "instance_class" {
  value = aws_db_instance.application.instance_class
}

output "parameter_group_name" {
  value = aws_db_instance.application.parameter_group_name
}

output "host" {
  description = "Database hostname without the port."
  value       = aws_db_instance.application.address
}

output "secret_arn" {
  description = "RDS-managed master credentials used by Lambda."
  value       = aws_db_instance.application.master_user_secret[0].secret_arn
}

output "security_group_id" {
  value = aws_security_group.db.id
}
