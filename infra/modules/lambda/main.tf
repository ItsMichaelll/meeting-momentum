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
# and transcripts when their meeting is deleted. Transcribe reads recordings
# and writes transcripts using these same permissions.
data "aws_iam_policy_document" "media" {
  statement {
    actions   = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]
    resources = ["${var.media_bucket_arn}/*", "${var.transcript_bucket_arn}/*"]
  }

  statement {
    # Only these two read/start actions are granted; no delete or vocabulary changes.
    actions   = ["transcribe:StartTranscriptionJob", "transcribe:GetTranscriptionJob"]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "media" {
  name   = "meeting-recordings"
  role   = var.execution_role_name
  policy = data.aws_iam_policy_document.media.json
}

# The API subscribes notification emails and creates or removes one schedule
# per reminder; the sender checks a subscription and publishes the reminder.
data "aws_iam_policy_document" "reminders" {
  statement {
    actions = [
      "sns:Subscribe",
      "sns:Unsubscribe",
      "sns:GetSubscriptionAttributes",
      "sns:Publish",
    ]
    # The topic, and the subscriptions under it.
    resources = [var.reminder_topic_arn, "${var.reminder_topic_arn}:*"]
  }

  statement {
    actions   = ["scheduler:CreateSchedule", "scheduler:DeleteSchedule"]
    resources = [var.reminder_schedule_arn_pattern]
  }

  statement {
    # Lets new schedules use the role that may only invoke the sender.
    actions   = ["iam:PassRole"]
    resources = [var.reminder_scheduler_role_arn]

    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["scheduler.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "reminders" {
  name   = "action-item-reminders"
  role   = var.execution_role_name
  policy = data.aws_iam_policy_document.reminders.json
}

# Creates and ends Chime calls and records them to the media bucket.
data "aws_iam_policy_document" "video" {
  statement {
    actions = [
      "chime:CreateMeeting",
      "chime:GetMeeting",
      "chime:DeleteMeeting",
      "chime:CreateAttendee",
      "chime:ListAttendees",
      "chime:DeleteAttendee",
      "chime:CreateMediaCapturePipeline",
      "chime:CreateMediaConcatenationPipeline",
      "chime:DeleteMediaCapturePipeline",
    ]
    resources = ["*"]
  }

  statement {
    # Chime checks the destination bucket before it starts recording.
    actions   = ["s3:GetBucketPolicy", "s3:GetBucketLocation"]
    resources = [var.media_bucket_arn]
  }
}

resource "aws_iam_role_policy" "video" {
  name   = "video-calls"
  role   = var.execution_role_name
  policy = data.aws_iam_policy_document.video.json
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
      DB_HOST               = var.db_host
      DB_PORT               = tostring(var.db_port)
      DB_NAME               = var.db_name
      DB_SECRET_ARN         = var.db_secret_arn
      MEDIA_BUCKET          = var.media_bucket_name
      TRANSCRIPT_BUCKET     = var.transcript_bucket_name
      TRANSCRIBE_VOCABULARY = var.transcribe_vocabulary_name
      BEDROCK_MODEL_ID      = var.bedrock_model_id
      BEDROCK_WORKER_NAME   = aws_lambda_function.bedrock_worker.function_name

      REMINDER_TOPIC_ARN          = var.reminder_topic_arn
      REMINDER_SCHEDULE_GROUP     = var.reminder_schedule_group
      REMINDER_SCHEDULER_ROLE_ARN = var.reminder_scheduler_role_arn
      REMINDER_FUNCTION_ARN       = aws_lambda_function.reminders.arn
      REMINDER_LEAD_MINUTES       = tostring(var.reminder_lead_minutes)
    }
  }

  depends_on = [
    aws_iam_role_policy.read_secret,
    aws_iam_role_policy.media,
    aws_iam_role_policy.reminders,
    aws_iam_role_policy.dispatch_summary,
    aws_iam_role_policy.video,
  ]
}

# Invoked by a reminder's one-time EventBridge Scheduler schedule. Re-checks
# the action item and recipient, then publishes the reminder to SNS.
resource "aws_lambda_function" "reminders" {
  filename         = data.archive_file.lambda_zip.output_path
  source_code_hash = data.archive_file.lambda_zip.output_base64sha256
  function_name    = "momentum_reminders"
  role             = var.execution_role_arn
  handler          = "Reminders.lambda_handler"
  runtime          = var.runtime
  architectures    = ["x86_64"]
  memory_size      = var.memory_size
  timeout          = 30

  vpc_config {
    subnet_ids         = var.private_subnet_ids
    security_group_ids = [aws_security_group.lambda.id]
  }

  environment {
    variables = {
      DB_HOST            = var.db_host
      DB_PORT            = tostring(var.db_port)
      DB_NAME            = var.db_name
      DB_SECRET_ARN      = var.db_secret_arn
      REMINDER_TOPIC_ARN = var.reminder_topic_arn
      SITE_URL           = var.site_url
    }
  }

  depends_on = [aws_iam_role_policy.read_secret, aws_iam_role_policy.reminders]
}

# Saves each finished or failed Transcribe job. Jobs run for minutes, so no
# API request waits for one.
resource "aws_lambda_function" "transcription_events" {
  filename         = data.archive_file.lambda_zip.output_path
  source_code_hash = data.archive_file.lambda_zip.output_base64sha256
  function_name    = "momentum_transcription_events"
  role             = var.execution_role_arn
  handler          = "TranscribeEvents.lambda_handler"
  runtime          = var.runtime
  architectures    = ["x86_64"]
  # Transcript JSON for a long meeting can be several megabytes.
  memory_size = 256
  timeout     = 30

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

resource "aws_cloudwatch_event_rule" "transcription_finished" {
  name        = "momentum-transcription-finished"
  description = "Completed or failed Transcribe jobs started by this application."

  event_pattern = jsonencode({
    source        = ["aws.transcribe"]
    "detail-type" = ["Transcribe Job State Change"]
    detail = {
      TranscriptionJobStatus = ["COMPLETED", "FAILED"]
      TranscriptionJobName   = [{ prefix = "mm-" }]
    }
  })
}

resource "aws_cloudwatch_event_target" "transcription_finished" {
  rule = aws_cloudwatch_event_rule.transcription_finished.name
  arn  = aws_lambda_function.transcription_events.arn
}

resource "aws_lambda_permission" "transcription_finished" {
  statement_id  = "AllowTranscriptionEvents"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.transcription_events.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.transcription_finished.arn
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


# Scope inference to the selected foundation model, never bedrock:*.
data "aws_iam_policy_document" "bedrock" {
  statement {
    actions   = ["bedrock:InvokeModel"]
    resources = [var.bedrock_model_arn]
  }
}
resource "aws_iam_role_policy" "bedrock" {
  name   = "meeting-summaries"
  role   = var.execution_role_name
  policy = data.aws_iam_policy_document.bedrock.json
}

resource "aws_cloudwatch_log_group" "bedrock_worker" {
  name              = "/aws/lambda/momentum_bedrock_summaries"
  retention_in_days = 7
}

resource "aws_lambda_function" "bedrock_worker" {
  filename         = data.archive_file.lambda_zip.output_path
  source_code_hash = data.archive_file.lambda_zip.output_base64sha256
  function_name    = "momentum_bedrock_summaries"
  role             = var.execution_role_arn
  handler          = "BedrockJobs.lambda_handler"
  runtime          = var.runtime
  architectures    = ["x86_64"]
  memory_size      = 256
  timeout          = 120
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
    aws_iam_role_policy.bedrock,
    aws_cloudwatch_log_group.bedrock_worker,
  ]
}

# Do not automatically repeat a paid inference after an ambiguous failure.
resource "aws_lambda_function_event_invoke_config" "bedrock_worker" {
  function_name                = aws_lambda_function.bedrock_worker.function_name
  maximum_event_age_in_seconds = 60
  maximum_retry_attempts       = 0
}

data "aws_iam_policy_document" "dispatch_summary" {
  statement {
    actions   = ["lambda:InvokeFunction"]
    resources = [aws_lambda_function.bedrock_worker.arn]
  }
}
resource "aws_iam_role_policy" "dispatch_summary" {
  name   = "dispatch-meeting-summary"
  role   = var.execution_role_name
  policy = data.aws_iam_policy_document.dispatch_summary.json
}

# Saves finished call recordings and keeps call status in step with Chime.
resource "aws_lambda_function" "video_events" {
  filename         = data.archive_file.lambda_zip.output_path
  source_code_hash = data.archive_file.lambda_zip.output_base64sha256
  function_name    = "momentum_video_events"
  role             = var.execution_role_arn
  handler          = "VideoEvents.lambda_handler"
  runtime          = var.runtime
  architectures    = ["x86_64"]
  memory_size      = var.memory_size
  timeout          = 30

  vpc_config {
    subnet_ids         = var.private_subnet_ids
    security_group_ids = [aws_security_group.lambda.id]
  }

  environment {
    variables = {
      DB_HOST               = var.db_host
      DB_PORT               = tostring(var.db_port)
      DB_NAME               = var.db_name
      DB_SECRET_ARN         = var.db_secret_arn
      MEDIA_BUCKET          = var.media_bucket_name
      TRANSCRIPT_BUCKET     = var.transcript_bucket_name
      TRANSCRIBE_VOCABULARY = var.transcribe_vocabulary_name
    }
  }

  depends_on = [aws_iam_role_policy.read_secret, aws_iam_role_policy.media]
}

resource "aws_cloudwatch_event_rule" "video_events" {
  name        = "momentum-video-events"
  description = "Ended Chime meetings and failed recording pipelines."

  event_pattern = jsonencode({
    source        = ["aws.chime"]
    "detail-type" = ["Chime Meeting State Change", "Chime Media Pipeline State Change"]
    detail = {
      eventType = ["chime:MeetingEnded", "chime:MediaPipelinePermanentFailure"]
    }
  })
}

resource "aws_cloudwatch_event_target" "video_events" {
  rule = aws_cloudwatch_event_rule.video_events.name
  arn  = aws_lambda_function.video_events.arn
}

resource "aws_lambda_permission" "video_events" {
  statement_id  = "AllowChimeEvents"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.video_events.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.video_events.arn
}

resource "aws_lambda_permission" "video_recordings" {
  statement_id  = "AllowFinishedRecordings"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.video_events.function_name
  principal     = "s3.amazonaws.com"
  source_arn    = var.media_bucket_arn
}

resource "aws_s3_bucket_notification" "video_recordings" {
  bucket = var.media_bucket_name

  lambda_function {
    lambda_function_arn = aws_lambda_function.video_events.arn
    events              = ["s3:ObjectCreated:*"]
    filter_prefix       = "video-recordings/"
    filter_suffix       = ".mp4"
  }

  depends_on = [aws_lambda_permission.video_recordings]
}
