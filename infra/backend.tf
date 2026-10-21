terraform {
  backend "s3" {
    bucket               = "team-5-project-terraform"
    key                  = "state/garyshadders-RIT/terraform.tfstate"
    workspace_key_prefix = "state/garyshadders-RIT/env"
    region               = "us-east-1"
    use_lockfile         = true
  }
}