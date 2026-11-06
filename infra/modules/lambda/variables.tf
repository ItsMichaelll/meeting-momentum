variable "runtime" {
  description = "Lambda runtime"
  type        = string
  default     = "python3.12"
}


variable "timeout" {
  description = "Timeout in seconds"
  type        = number
  default     = 10
}
variable "memory_size" {
  description = "Memory in MB"
  type        = number
  default     = 128
}
variable "enable_function_url" {
  description = "Create a public Lambda function URL"
  type        = bool
  default     = false
}

variable "lambda_source_dir"{
    description = "path for backend directory"
    type        = string
    default     = "./backend/Handler.py"
}
variable "vpc_id" {
  type = string
}

variable "private_subnet_ids" {
  type = list(string)
}