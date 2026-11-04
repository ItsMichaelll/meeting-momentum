terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

# Hosts the Next.js static export (output: 'export').
resource "aws_s3_bucket" "this" {
  bucket = var.name

  # Teardown must remove the bucket even when it still holds the built site.
  force_destroy = true
}

resource "aws_s3_bucket_website_configuration" "this" {
  bucket = aws_s3_bucket.this.id

  # Relies on trailingSlash: true in frontend/next.config.ts so /meeting/ resolves to meeting/index.html.
  index_document {
    suffix = var.index_document
  }

  error_document {
    key = var.error_document
  }
}

resource "aws_s3_bucket_cors_configuration" "this" {
  bucket = aws_s3_bucket.this.id

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET"]
    allowed_origins = ["*"]
  }
}

# Allow a public bucket policy so the website endpoint can serve objects.
# TODO(GARY): confirm the course AWS account does not enforce account-level S3 Block Public Access — if it does, this module must switch to CloudFront + OAC instead
resource "aws_s3_bucket_public_access_block" "this" {
  bucket = aws_s3_bucket.this.id

  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = false
  restrict_public_buckets = false
}

data "aws_iam_policy_document" "public_read" {
  statement {
    sid       = "PublicReadGetObject"
    effect    = "Allow"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.this.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }
  }
}

resource "aws_s3_bucket_policy" "public_read" {
  bucket = aws_s3_bucket.this.id
  policy = data.aws_iam_policy_document.public_read.json

  # The policy is rejected until the public access block allows public policies.
  depends_on = [aws_s3_bucket_public_access_block.this]
}

# Site content is not managed here: the workflow syncs the Next.js export (frontend/out) into this bucket after apply.
