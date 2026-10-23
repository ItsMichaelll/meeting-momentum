output "invoke_url" {
  description = "API Gateway URL for the configured route."
  value       = "${aws_api_gateway_stage.this.invoke_url}${var.rest_api_path}"
}
