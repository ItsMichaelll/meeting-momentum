variable "db_identifier" {
  description = "RDS instance identifier shown in the console (lowercase letters, digits and hyphens)."
  type        = string
}

variable "db_allocated_storage" {
  description = "The allocated storage for the database in gigabytes."
  type        = number
}

variable "db_name" {
  description = "The name of the database."
  type        = string
}

variable "db_engine" {
  description = "The database engine to use (e.g., 'mysql', 'postgres')."
  type        = string
}

variable "db_engine_version" {
  description = "The version of the database engine."
  type        = string
}

variable "db_instance_class" {
  description = "The instance class for the database."
  type        = string
}

variable "db_username" {
  description = "The username for the database."
  type        = string
  sensitive   = true
}

variable "db_password" {
  description = "The password for the database."
  type        = string
  sensitive   = true
}

variable "db_parameter_group_name" {
  description = "The name of the DB parameter group to associate with this instance. null uses the engine's default group."
  type        = string
  default     = null
}
