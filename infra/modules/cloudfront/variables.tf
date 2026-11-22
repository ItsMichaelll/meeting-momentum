variable "name" {
  description = "Label shown on the CloudFront distribution."
  type        = string
}

variable "website_endpoint" {
  description = "S3 website endpoint hostname that serves the site."
  type        = string
}
