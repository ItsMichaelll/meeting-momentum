terraform {
  # S3 backend native locking (use_lockfile) requires Terraform >= 1.10.
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
    # Zips Lambda source directories (modules/lambda).
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.0"
    }
  }
}
