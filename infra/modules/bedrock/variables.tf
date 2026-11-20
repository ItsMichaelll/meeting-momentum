variable "aws_region" {
  type = string
}

variable "model_id" {
  description = "In-region Amazon Nova text model used for summaries and action-item drafts."
  type        = string
  default     = "amazon.nova-micro-v1:0"
}
