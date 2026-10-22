terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

resource "aws_s3_bucket" "transcribe_bucket" {
  bucket = var.bucket_name
  # Delete bucket because audio files shouldn't be stored long term in here anyways
  force_destroy = true
}

resource "aws_transcribe_vocabulary" "meeting" {
  vocabulary_name = var.vocabulary_name
  language_code   = "en-US"
  phrases         = var.vocabulary_phrases
  force_destroy   = true
}