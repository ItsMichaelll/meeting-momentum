terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

# Private storage for meeting recordings. Browsers upload with short-lived
# presigned POSTs issued by the API; nothing in this bucket is public.
resource "aws_s3_bucket" "this" {
  bucket = var.name

  # Teardown must remove the bucket even when it still holds recordings.
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "this" {
  bucket = aws_s3_bucket.this.id

  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = true
  restrict_public_buckets = true
}

# The browser sends the file straight to S3, so the site's origin must be allowed.
resource "aws_s3_bucket_cors_configuration" "this" {
  bucket = aws_s3_bucket.this.id

  cors_rule {
    allowed_methods = ["POST"]
    allowed_origins = var.allowed_origins
    allowed_headers = ["*"]
    max_age_seconds = 3000
  }
}

# Raw call chunks are only needed until Chime joins them into one MP4.
resource "aws_s3_bucket_lifecycle_configuration" "video_capture" {
  bucket = aws_s3_bucket.this.id

  rule {
    id     = "expire-video-capture-chunks"
    status = "Enabled"

    filter {
      prefix = "video-capture/"
    }

    expiration {
      days = 2
    }
  }
}

data "aws_caller_identity" "current" {}

data "aws_iam_policy_document" "tls_only" {
  statement {
    # Concatenation reads the capture chunks back from this same bucket, so
    # Chime also needs to list and read them, not just write.
    sid       = "AllowChimeMediaPipelines"
    effect    = "Allow"
    actions   = ["s3:PutObject", "s3:PutObjectAcl", "s3:GetObject", "s3:ListBucket"]
    resources = [aws_s3_bucket.this.arn, "${aws_s3_bucket.this.arn}/*"]

    principals {
      type        = "Service"
      identifiers = ["mediapipelines.chime.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = ["arn:aws:chime:*:${data.aws_caller_identity.current.account_id}:*"]
    }
  }

  statement {
    sid       = "DenyInsecureTransport"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.this.arn, "${aws_s3_bucket.this.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "tls_only" {
  bucket = aws_s3_bucket.this.id
  policy = data.aws_iam_policy_document.tls_only.json

  depends_on = [aws_s3_bucket_public_access_block.this]
}
