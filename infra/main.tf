# Account running the deployment; used to keep globally unique names distinct per teammate.
data "aws_caller_identity" "current" {}

module "s3_frontend" {
  source = "./modules/s3-frontend"
  name   = "${var.project_name}-${var.environment}-site-${data.aws_caller_identity.current.account_id}"
}

module "transcribe" {
  source = "./modules/transcribe"

  bucket_name = "${var.project_name}-${var.environment}-${data.aws_caller_identity.current.account_id}-transcribe-bucket"

  vocabulary_name = "${var.project_name}-${var.environment}-vocab"

  vocabulary_phrases = [
    "Terraform",
    "Kubernetes",
    "Docker",
  ]
}

module "transcribe" {
  source = "./modules/transcribe"

  bucket_name = "${var.project_name}-${var.environment}-${data.aws_caller_identity.current.account_id}-transcribe-bucket"

  vocabulary_name = "${var.project_name}-${var.environment}-vocab"

  vocabulary_phrases = [
    "Terraform",
    "Kubernetes",
    "Docker",
  ]
}

module "api_gateway" {
  source        = "./modules/api-gateway"
  rest_api_name = "${var.project_name}-${var.environment}-site-${data.aws_caller_identity.current.account_id}"
}
