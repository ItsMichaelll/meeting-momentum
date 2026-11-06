# Account running the deployment; keeps bucket names unique per teammate.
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

module "api_gateway" {
  source            = "./modules/api-gateway"
  rest_api_name     = "${var.project_name}-${var.environment}-site-${data.aws_caller_identity.current.account_id}"
  integration_uri   = "https://${module.s3_frontend.bucket_id}.s3.${var.aws_region}.amazonaws.com/meetings/index.html"
  user_pool_arn     = module.cognito.user_pool_arn
  lambda_invoke_arn = module.lambda.function_arn
}

module "cognito" {
  source = "./modules/cognito"
  name   = "${var.project_name}-${var.environment}-users-${data.aws_caller_identity.current.account_id}"
}

module "network" {
  source     = "./modules/network"
  name       = "${var.project_name}-${var.environment}"
  aws_region = var.aws_region
}

module "lambda" {
  source             = "./modules/lambda"
  vpc_id             = module.network.vpc_id
  private_subnet_ids = module.network.private_subnet_ids
}

resource "aws_vpc_security_group_ingress_rule" "secrets_from_lambda" {
  security_group_id            = module.network.secrets_endpoint_security_group_id
  referenced_security_group_id = module.lambda.security_group_id
  from_port                    = 443
  to_port                      = 443
  ip_protocol                  = "tcp"
}

module "database" {
  source = "./modules/database"

  db_identifier           = "${var.project_name}-${var.environment}-db"
  db_allocated_storage    = var.db_allocated_storage
  db_name                 = var.db_name
  db_engine               = var.db_engine
  db_engine_version       = var.db_engine_version
  db_instance_class       = var.db_instance_class
  db_username             = var.db_username
  db_password             = var.db_password
  db_parameter_group_name = var.db_parameter_group_name
}
