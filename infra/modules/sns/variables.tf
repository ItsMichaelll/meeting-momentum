variable "name" {
  description = "Name of the reminder topic."
  type        = string
}

variable "display_name" {
  description = "Sender name shown in reminder and confirmation emails."
  type        = string
  default     = "Meeting Momentum"
}
