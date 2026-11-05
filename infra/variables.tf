variable "aws_region" {
  description = "AWS region to deploy into. Supplied by the workflow from vars.AWS_REGION."
  type        = string
}

variable "project_name" {
  description = "Prefix for resource names."
  type        = string
  default     = "meeting-momentum"
}

variable "environment" {
  description = "Deployment environment, appended to resource names."
  type        = string
  default     = "dev"
}

# Database (RDS PostgreSQL)

variable "db_allocated_storage" {
  description = "Allocated storage in GB (20 is the RDS minimum for PostgreSQL)."
  type        = number
  default     = 20
}

variable "db_name" {
  description = "Initial database created on the instance (letters, digits and underscores only)."
  type        = string
  default     = "meeting_momentum"
}

variable "db_engine" {
  description = "RDS database engine."
  type        = string
  default     = "postgres"
}

variable "db_engine_version" {
  description = "PostgreSQL engine version."
  type        = string
  # TODO(GARY): set the PostgreSQL engine version — list options with `aws rds describe-db-engine-versions --engine postgres --query "DBEngineVersions[].EngineVersion"`
  default = "REPLACE_ME_POSTGRES_ENGINE_VERSION"
}

variable "db_instance_class" {
  description = "RDS instance class."
  type        = string
  default     = "db.t4g.micro"
}

variable "db_username" {
  description = "Master username. Supplied by the workflow from secrets.TF_VAR_DB_USERNAME."
  type        = string
  sensitive   = true
}

variable "db_password" {
  description = "Master password. Supplied by the workflow from secrets.TF_VAR_DB_PASSWORD."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.db_password) >= 8 && !can(regex("[/@\" ']", var.db_password))
    error_message = "db_password must be at least 8 characters and must not contain /, @, \", ' or spaces (RDS restriction)."
  }
}

variable "db_parameter_group_name" {
  description = "DB parameter group name. null uses the engine's default group."
  type        = string
  default     = null
}
