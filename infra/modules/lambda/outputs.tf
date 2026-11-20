output "function_name" {
  value = aws_lambda_function.this.function_name
}

output "schema_initializer_name" {
  value = aws_lambda_function.initialize_schema.function_name
}

output "security_group_id" {
  description = "Lambda security group used to authorize access to private endpoints."
  value       = aws_security_group.lambda.id
}

output "function_arn" {
  value = aws_lambda_function.this.arn
}

output "function_url" {
  value = var.enable_function_url ? aws_lambda_function_url.this[0].function_url : null
}

output "invoke_arn" {
  value = aws_lambda_function.this.invoke_arn
}

output "reminder_function_arn" {
  value = aws_lambda_function.reminders.arn
}

output "reminder_function_name" {
  value = aws_lambda_function.reminders.function_name
}
