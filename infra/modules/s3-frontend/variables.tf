variable "name" {
  description = "Globally unique name of the S3 bucket that hosts the frontend."
  type        = string
}

variable "index_document" {
  description = "Object served for directory requests."
  type        = string
  default     = "index.html"
}

variable "error_document" {
  description = "Object served on 4xx errors. Next.js static export emits 404.html."
  type        = string
  default     = "404.html"
}
