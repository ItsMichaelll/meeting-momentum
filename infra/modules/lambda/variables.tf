variable "runtime" {
  description = "Lambda runtime"
  type        = string
  default     = "python3.12"

  validation {
    condition     = var.runtime == "python3.12"
    error_message = "The dependency package is built for Python 3.12. Update the build script before changing the runtime."
  }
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

variable "vpc_id" {
  type = string
}

variable "private_subnet_ids" {
  type = list(string)
}

variable "db_host" {
  type = string
}

variable "db_port" {
  type = number
}

variable "db_name" {
  type = string
}

variable "db_secret_arn" {
  type = string
}

variable "execution_role_arn" {
  type = string
}

variable "execution_role_name" {
  type = string
}

variable "media_bucket_name" {
  description = "Bucket that stores uploaded meeting recordings."
  type        = string
}

variable "media_bucket_arn" {
  type = string
}

variable "transcript_bucket_name" {
  description = "Bucket where Amazon Transcribe writes transcript JSON."
  type        = string
}

variable "transcript_bucket_arn" {
  type = string
}

variable "transcribe_vocabulary_name" {
  description = "Custom vocabulary applied to transcription jobs."
  type        = string
}

variable "bedrock_model_id" {
  type = string
}
variable "bedrock_model_arn" {
  type = string
}
