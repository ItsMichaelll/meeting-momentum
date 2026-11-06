terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

resource "aws_security_group" "db" {
  name_prefix = "db-sg-"
  vpc_id      = var.vpc_id
}

resource "aws_db_subnet_group" "this" {
  name       = "app-db-subnets"
  subnet_ids = var.private_subnet_ids
}

# Keep app-db under a new address, separate from the old duplicate's address.
resource "aws_db_instance" "application" {
  identifier                  = var.db_identifier
  allocated_storage           = var.db_allocated_storage
  db_name                     = var.db_name
  engine                      = var.db_engine
  engine_version              = var.db_engine_version
  instance_class              = var.db_instance_class
  username                    = var.db_username
  parameter_group_name        = var.db_parameter_group_name
  db_subnet_group_name        = aws_db_subnet_group.this.name
  vpc_security_group_ids      = [aws_security_group.db.id]
  publicly_accessible         = false
  manage_master_user_password = true
  apply_immediately           = true

  # Teardown must not leave a snapshot behind.
  skip_final_snapshot = true
}
