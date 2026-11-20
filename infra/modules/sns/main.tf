terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

# Action-item reminder emails. Each user's email subscription has a filter
# policy on their own user id, and each message names its single recipient,
# so a reminder reaches only the assignee it is for.
resource "aws_sns_topic" "reminders" {
  name = var.name
  # Shown as the sender of the confirmation and reminder emails.
  display_name = var.display_name
}
