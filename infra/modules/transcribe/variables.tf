variable "bucket_name" {
  type = string
}

variable "vocabulary_name" {
  type = string
}

variable "vocabulary_phrases" {
  type    = list(string)
  default = []
}
