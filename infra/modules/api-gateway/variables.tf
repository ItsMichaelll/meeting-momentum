variable "stage_name" {
  description = "API Gateway stage name."
  type        = string
  default     = "prod"
}

variable "rest_api_name" {

  description = "Rest API name"
  type        = string
  default     = "meeting_momentum"
}

variable "rest_api_path" {
  default     = "/meetings"
  description = "path to create in the api rest gateway"
  type        = string
}

variable "rest_api_domain_name" {
  default     = "https://meeting-momentum-frontend.s3.us-east-1.amazonaws.com/"
  description = "domain of rest api"
  type        = string
}