# Account running the deployment; used to keep globally unique names distinct per teammate.
data "aws_caller_identity" "current" {}

module "s3_frontend" {
  source = "./modules/s3-frontend"
  name   = "${var.project_name}-${var.environment}-site-${data.aws_caller_identity.current.account_id}"
}
