terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}
resource "aws_security_group" "lambda" {
  name_prefix = "lambda-sg-"
  vpc_id      = var.vpc_id

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
resource "aws_security_group" "db" {
  name_prefix = "db-sg-"
  vpc_id      = var.vpc_id
}
resource "aws_vpc_security_group_ingress_rule" "db_from_lambda" {
  security_group_id            = aws_security_group.db.id
  referenced_security_group_id = aws_security_group.lambda.id
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}
resource "aws_db_subnet_group" "this" {
  name       = "app-db-subnets"
  subnet_ids = var.private_subnet_ids
}

resource "aws_db_instance" "this" {
  identifier             = "app-db"
  engine                 = "postgres"
  engine_version         = "16"
  instance_class         = "db.t4g.micro"
  allocated_storage      = 20
  db_name                = "appdb"
  username               = "app_admin"
  db_subnet_group_name   = aws_db_subnet_group.this.name
  vpc_security_group_ids = [aws_security_group.db.id]
  publicly_accessible    = false
  skip_final_snapshot    = false


  manage_master_user_password = true
}
data "aws_iam_policy_document" "assume_role" {
  statement {
    effect = "Allow"

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }

    actions = ["sts:AssumeRole"]
  }
}
resource "aws_iam_role" "momentum" {
  name               = "lambda_execution_role"
  assume_role_policy = data.aws_iam_policy_document.assume_role.json

}
resource "aws_iam_role_policy_attachment" "vpc_access" {
  role       = aws_iam_role.momentum.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole"
}
data "aws_iam_policy_document" "read_secret" {
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_db_instance.this.master_user_secret[0].secret_arn]
  }
}

resource "aws_iam_role_policy" "read_secret" {
  name   = "read-db-secret"
  role   = aws_iam_role.momentum.id
  policy = data.aws_iam_policy_document.read_secret.json
}


data "archive_file" "lambda_zip" {
  # Run backend/build_lambda.py before Terraform to include Linux dependencies.
  type        = "zip"
  source_dir  = "${path.module}/../../../backend/.lambda-package"
  output_path = "${path.module}/function.zip"
}
resource "aws_lambda_function" "this" {
  filename         = data.archive_file.lambda_zip.output_path
  source_code_hash = data.archive_file.lambda_zip.output_base64sha256
  function_name    = "momentum_lambda_function"
  role             = aws_iam_role.momentum.arn
  handler          = "Handler.lambda_handler"
  runtime          = var.runtime
  architectures    = ["x86_64"]
  memory_size      = var.memory_size
  timeout          = var.timeout

  vpc_config {
    subnet_ids         = var.private_subnet_ids
    security_group_ids = [aws_security_group.lambda.id]
  }

  environment {
    variables = {
      DB_HOST       = aws_db_instance.this.address
      DB_PORT       = tostring(aws_db_instance.this.port)
      DB_NAME       = aws_db_instance.this.db_name
      DB_SECRET_ARN = aws_db_instance.this.master_user_secret[0].secret_arn
    }
  }

  depends_on = [aws_iam_role_policy_attachment.vpc_access]
}
resource "aws_lambda_function_url" "this" {
  count              = var.enable_function_url ? 1 : 0
  function_name      = aws_lambda_function.this.function_name
  authorization_type = "NONE"
}

# Setup invokes this once after creating a fresh appdb.
resource "aws_lambda_function" "initialize_schema" {
  filename         = data.archive_file.lambda_zip.output_path
  source_code_hash = data.archive_file.lambda_zip.output_base64sha256
  function_name    = "momentum_initialize_schema"
  role             = aws_iam_role.momentum.arn
  handler          = "InitSchema.lambda_handler"
  runtime          = var.runtime
  architectures    = ["x86_64"]
  memory_size      = var.memory_size
  timeout          = 60

  vpc_config {
    subnet_ids         = var.private_subnet_ids
    security_group_ids = [aws_security_group.lambda.id]
  }

  environment {
    variables = {
      DB_HOST       = aws_db_instance.this.address
      DB_PORT       = tostring(aws_db_instance.this.port)
      DB_NAME       = aws_db_instance.this.db_name
      DB_SECRET_ARN = aws_db_instance.this.master_user_secret[0].secret_arn
    }
  }

  depends_on = [
    aws_iam_role_policy_attachment.vpc_access,
    aws_iam_role_policy.read_secret,
  ]
}

