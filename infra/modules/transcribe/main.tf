terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

resource "aws_s3_bucket" "recordings" {
  bucket = var.bucket_name
}

resource "aws_transcribe_vocabulary" "meeting" {
  vocabulary_name = var.vocabulary_name
  language_code   = "en-US"
  phrases         = var.vocabulary_phrases
}