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
data "aws_iam_policy_document" "read_secret" {
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [var.db_secret_arn]
  }
}

resource "aws_iam_role_policy" "read_secret" {
  name   = "read-db-secret"
  role   = var.execution_role_name
  policy = data.aws_iam_policy_document.read_secret.json
}

# The API signs browser uploads, confirms they arrived, and removes recordings
# when their meeting is deleted.
data "aws_iam_policy_document" "media" {
  statement {
    actions   = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]
    resources = ["${var.media_bucket_arn}/*"]
  }
}

resource "aws_iam_role_policy" "media" {
  name   = "meeting-recordings"
  role   = var.execution_role_name
  policy = data.aws_iam_policy_document.media.json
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
  role             = var.execution_role_arn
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
      DB_HOST       = var.db_host
      DB_PORT       = tostring(var.db_port)
      DB_NAME       = var.db_name
      DB_SECRET_ARN = var.db_secret_arn
      MEDIA_BUCKET  = var.media_bucket_name
    }
  }

  depends_on = [aws_iam_role_policy.read_secret, aws_iam_role_policy.media]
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
  role             = var.execution_role_arn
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
      DB_HOST       = var.db_host
      DB_PORT       = tostring(var.db_port)
      DB_NAME       = var.db_name
      DB_SECRET_ARN = var.db_secret_arn
    }
  }

  depends_on = [
    aws_iam_role_policy.read_secret,
  ]
}

