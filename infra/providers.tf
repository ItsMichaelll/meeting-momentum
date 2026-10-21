provider "aws" {
  # Set from vars.AWS_REGION via TF_VAR_aws_region in the GitHub Actions workflow.
  region = var.aws_region

  default_tags {
    tags = {
      Project = var.project_name
      Team    = "5"
    }
  }
}
