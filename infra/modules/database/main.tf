terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

# TODO(GARY): decide database networking before Check-in 2 — with no db_subnet_group_name / vpc_security_group_ids this lands in the default VPC with the default security group, which Lambdas outside that VPC cannot reach
resource "aws_db_instance" "this" {
  identifier           = var.db_identifier
  allocated_storage    = var.db_allocated_storage
  db_name              = var.db_name
  engine               = var.db_engine
  engine_version       = var.db_engine_version
  instance_class       = var.db_instance_class
  username             = var.db_username
  password             = var.db_password
  parameter_group_name = var.db_parameter_group_name

  # Teardown must not leave a snapshot behind.
  skip_final_snapshot = true

  tags = {
    Name = var.db_identifier
  }
}
