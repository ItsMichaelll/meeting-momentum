variable "name" {
  description = "Name of the reminder schedule group and prefix for its role."
  type        = string
}

variable "target_function_arn" {
  description = "Lambda function each reminder schedule invokes."
  type        = string
}
