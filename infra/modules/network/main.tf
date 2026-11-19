# Create the VPC used by Lambda and the database.
module "vpc" {
  source = "./vpc"
  name   = var.name
}

# RDS needs subnets in two Availability Zones.
module "subnets" {
  source = "./subnets"
  vpc_id = module.vpc.vpc_id
  name   = var.name
}

module "routing" {
  source              = "./routing"
  vpc_id              = module.vpc.vpc_id
  private_subnet_1_id = module.subnets.private_subnet_1_id
  private_subnet_2_id = module.subnets.private_subnet_2_id
  name                = var.name
  aws_region          = var.aws_region
}

module "security" {
  source     = "./security"
  vpc_id     = module.vpc.vpc_id
  subnet_ids = module.subnets.private_subnet_ids
  subnet_azs = module.subnets.private_subnet_azs
  aws_region = var.aws_region
  name       = var.name
}
