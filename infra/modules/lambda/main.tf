terraform {
  required_providers {
    aws = {
        source = "hashicorp/aws"
    }
  }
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
resource "aws_iam_role_policy_attachment" "basic_execution" {
  role       = aws_iam_role.momentum.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_cloudwatch_log_group" "log" {
  name              = "/aws/lambda/momentum_lambda_function"
  retention_in_days = var.log_retention_days
}
data "archive_file" "lambda_zip"{

    type        = "zip"
    source_dir  = "${path.module}/backend/Handler.py"
    output_path = "${path.module}/backend/function.zip"
}
resource "aws_lambda_function" "this"{
    filename        = data.archive_file.lambda_zip.output_path
    function_name   = "momentum_lambda_function"
    role            = aws_iam_role.momentum.arn
    handler         = "handler.lambda_handler"
    runtime         = var.runtime
    memory_size     = var.memory_size
    timeout         = var.timeout
    
    environment {
    variables = {
      LOG_LEVEL = "INFO"
    }
  }

  depends_on = [
    aws_iam_role_policy_attachment.basic_execution,
    aws_cloudwatch_log_group.lambda,
  ]
}
resource "aws_lambda_function_url" "this" {
  count              = var.enable_function_url ? 1 : 0
  function_name      = aws_lambda_function.this.function_name
  authorization_type = "NONE" # change to "AWS_IAM" to require signed requests
}

