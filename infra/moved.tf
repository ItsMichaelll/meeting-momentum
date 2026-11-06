moved {
  from = module.lambda.aws_db_instance.this
  to   = module.database.aws_db_instance.application
}

moved {
  from = module.lambda.aws_db_subnet_group.this
  to   = module.database.aws_db_subnet_group.this
}
