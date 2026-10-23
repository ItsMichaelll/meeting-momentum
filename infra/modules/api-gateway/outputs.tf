output "curl_domain_url" {
  depends_on = [aws_api_gateway_base_path_mapping.this]

  description = "API Gateway Domain URL"
  value       = "curl -H 'Host: ${var.rest_api_domain_name}' 'https://meeting-momentum-frontend.s3.us-east-1.amazonaws.com${var.rest_api_path}'"
}

output "curl_stage_invoke_url" {
  description = "API Gateway Stage Invoke URL"
  value       = "curl ${aws_api_gateway_stage.this.invoke_url}${var.rest_api_path}"
}