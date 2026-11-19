variable "vpc_id" {
  type = string
}

variable "subnet_ids" {
  type = list(string)
}

variable "subnet_azs" {
  description = "Availability Zone of each subnet, in the same order as subnet_ids."
  type        = list(string)
}

variable "aws_region" {
  type = string
}

variable "name" {
  type = string
}
