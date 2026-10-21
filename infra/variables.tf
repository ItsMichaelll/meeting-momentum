variable "aws_region" {
  description = "AWS region to deploy into. Supplied by the workflow from vars.AWS_REGION."
  type        = string
}

variable "project_name" {
  description = "Prefix for resource names."
  type        = string
  default     = "meeting-momentum"
}

variable "environment" {
  description = "Deployment environment, appended to resource names."
  type        = string
  default     = "dev"
}
