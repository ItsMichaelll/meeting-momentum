variable "stage_name" {
  description = "API Gateway stage name."
  type        = string
  default     = "prod"
}

variable "rest_api_name" {
  description = "REST API name."
  type        = string
  default     = "meeting_momentum"
}

variable "integration_uri" {
  description = "HTTP backend URL for the API integration."
  type        = string
}

variable "user_pool_arn" {
  description = "ARN of the Cognito user pool used to authorize requests."
  type        = string
}

variable "rest_api_path" {
  description = "Path exposed by API Gateway."
  type        = string
  default     = "/meetings"
}
variable "lambda_function_name" {
  description = "name of the lambda function"
  type        = string
  default     = "momentum_lambda_function"
}
variable "lambda_invoke_arn" {
  description = "Invoke ARN of the Lambda function"
  type        = string
}