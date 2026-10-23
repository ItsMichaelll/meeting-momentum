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

variable "rest_api_path" {
  description = "Path exposed by API Gateway."
  type        = string
  default     = "/meetings"
}
