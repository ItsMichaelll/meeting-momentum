variable "name" {
  description = "Prefix for network resource names."
  type        = string
}

variable "aws_region" {
  description = "AWS region for the private Secrets Manager and S3 endpoints."
  type        = string
}
