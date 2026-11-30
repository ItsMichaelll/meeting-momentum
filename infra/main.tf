# Account running the deployment; keeps bucket names unique per teammate.
data "aws_caller_identity" "current" {}

module "s3_frontend" {
  source = "./modules/s3-frontend"
  name   = "${var.project_name}-${var.environment}-site-${data.aws_caller_identity.current.account_id}"
}

module "cloudfront" {
  source           = "./modules/cloudfront"
  name             = "${var.project_name}-${var.environment}-site"
  website_endpoint = module.s3_frontend.website_endpoint
}

module "s3_media" {
  source = "./modules/s3-media"
  name   = "${var.project_name}-${var.environment}-media-${data.aws_caller_identity.current.account_id}"

  # The deployed site, plus the local dev server described in frontend/README.md.
  allowed_origins = [module.cloudfront.website_url, module.s3_frontend.website_url, "http://localhost:3000"]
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

module "sns" {
  source = "./modules/sns"
  name   = "${var.project_name}-${var.environment}-reminders"
}

module "reminder_scheduler" {
  source              = "./modules/event-bridge-scheduler"
  name                = "${var.project_name}-${var.environment}-reminders"
  target_function_arn = module.lambda.reminder_function_arn
}

module "api_gateway" {
  source               = "./modules/api-gateway"
  rest_api_name        = "${var.project_name}-${var.environment}-site-${data.aws_caller_identity.current.account_id}"
  integration_uri      = module.lambda.invoke_arn
  user_pool_arn        = module.cognito.user_pool_arn
  lambda_invoke_arn    = module.lambda.function_arn
  lambda_function_name = module.lambda.function_name
}

module "cognito" {
  source = "./modules/cognito"
  name   = "${var.project_name}-${var.environment}-users-${data.aws_caller_identity.current.account_id}"
}

module "bedrock" {
  source     = "./modules/bedrock"
  aws_region = var.aws_region
}

module "lambda_execution" {
  source = "./modules/lambda-execution"
}

module "network" {
  source     = "./modules/network"
  name       = "${var.project_name}-${var.environment}"
  aws_region = var.aws_region

  # During destroy, keep Lambda's ENI cleanup permissions until networking is gone.
  depends_on = [module.lambda_execution]
}

module "lambda" {
  source              = "./modules/lambda"
  vpc_id              = module.network.vpc_id
  private_subnet_ids  = module.network.private_subnet_ids
  db_host             = module.database.host
  db_port             = module.database.port
  db_name             = module.database.name
  db_secret_arn       = module.database.secret_arn
  execution_role_arn  = module.lambda_execution.role_arn
  execution_role_name = module.lambda_execution.role_name
  media_bucket_name   = module.s3_media.bucket_id
  media_bucket_arn    = module.s3_media.bucket_arn

  transcript_bucket_name     = module.transcribe.transcribe_bucket_id
  transcript_bucket_arn      = module.transcribe.transcribe_bucket_arn
  transcribe_vocabulary_name = module.transcribe.vocabulary_name
  bedrock_model_id           = module.bedrock.model_id
  bedrock_model_arn          = module.bedrock.model_arn

  reminder_topic_arn            = module.sns.topic_arn
  reminder_schedule_group       = module.reminder_scheduler.group_name
  reminder_schedule_arn_pattern = module.reminder_scheduler.schedule_arn_pattern
  reminder_scheduler_role_arn   = module.reminder_scheduler.role_arn
  reminder_lead_minutes         = var.reminder_lead_minutes
  site_url                      = module.cloudfront.website_url
}

resource "aws_vpc_security_group_ingress_rule" "secrets_from_lambda" {
  security_group_id            = module.network.secrets_endpoint_security_group_id
  referenced_security_group_id = module.lambda.security_group_id
  from_port                    = 443
  to_port                      = 443
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_ingress_rule" "transcribe_from_lambda" {
  security_group_id            = module.network.transcribe_endpoint_security_group_id
  referenced_security_group_id = module.lambda.security_group_id
  from_port                    = 443
  to_port                      = 443
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_ingress_rule" "reminders_from_lambda" {
  security_group_id            = module.network.reminders_endpoint_security_group_id
  referenced_security_group_id = module.lambda.security_group_id
  from_port                    = 443
  to_port                      = 443
  ip_protocol                  = "tcp"
}

module "database" {
  source = "./modules/database"

  db_identifier           = "app-db"
  db_allocated_storage    = var.db_allocated_storage
  db_name                 = var.db_name
  db_engine               = var.db_engine
  db_engine_version       = var.db_engine_version
  db_instance_class       = var.db_instance_class
  db_username             = var.db_username
  db_parameter_group_name = var.db_parameter_group_name
  vpc_id                  = module.network.vpc_id
  private_subnet_ids      = module.network.private_subnet_ids
}

# Connect the two module security groups without creating a module dependency cycle.
resource "aws_vpc_security_group_ingress_rule" "db_from_lambda" {
  security_group_id            = module.database.security_group_id
  referenced_security_group_id = module.lambda.security_group_id
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_ingress_rule" "ai_from_lambda" {
  security_group_id            = module.network.ai_endpoint_security_group_id
  referenced_security_group_id = module.lambda.security_group_id
  from_port                    = 443
  to_port                      = 443
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_ingress_rule" "video_from_lambda" {
  security_group_id            = module.network.video_endpoint_security_group_id
  referenced_security_group_id = module.lambda.security_group_id
  from_port                    = 443
  to_port                      = 443
  ip_protocol                  = "tcp"
}
