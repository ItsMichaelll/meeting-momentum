output "name" {
  value = aws_db_instance.this.db_name
}

output "endpoint" {
  value = aws_db_instance.this.endpoint
}

output "port" {
  value = aws_db_instance.this.port
}

output "username" {
  value     = aws_db_instance.this.username
  sensitive = true
}

output "allocated_storage" {
  value = aws_db_instance.this.allocated_storage
}

output "engine" {
  value = aws_db_instance.this.engine
}

output "engine_version" {
  value = aws_db_instance.this.engine_version
}

output "instance_class" {
  value = aws_db_instance.this.instance_class
}

output "parameter_group_name" {
  value = aws_db_instance.this.parameter_group_name
}
