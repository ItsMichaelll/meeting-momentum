variable "name" {
  description = "Globally unique name of the recordings bucket."
  type        = string
}

variable "allowed_origins" {
  description = "Browser origins allowed to upload recordings directly to the bucket."
  type        = list(string)
}
