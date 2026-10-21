module "s3_frontend" {
  source = "./modules/s3-frontend"
  name = "${var.project_name}-${var.environment}-site"
}
