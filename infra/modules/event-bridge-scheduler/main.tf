terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

# The API creates one schedule per reminder in this group. Each runs once, at
# a UTC time, and deletes itself afterwards.
resource "aws_scheduler_schedule_group" "reminders" {
  name = var.name
}

data "aws_iam_policy_document" "assume_role" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }

    # Only schedules in this account may use the role.
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_iam_role" "scheduler" {
  name               = "${var.name}-scheduler"
  assume_role_policy = data.aws_iam_policy_document.assume_role.json
}

# Schedules may invoke only the reminder sender.
data "aws_iam_policy_document" "invoke_sender" {
  statement {
    actions   = ["lambda:InvokeFunction"]
    resources = [var.target_function_arn]
  }
}

resource "aws_iam_role_policy" "invoke_sender" {
  name   = "invoke-reminder-sender"
  role   = aws_iam_role.scheduler.id
  policy = data.aws_iam_policy_document.invoke_sender.json
}
