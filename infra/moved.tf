moved {
  from = module.lambda.aws_db_instance.this
  to   = module.database.aws_db_instance.application
}

moved {
  from = module.lambda.aws_db_subnet_group.this
  to   = module.database.aws_db_subnet_group.this
}

moved {
  from = module.lambda.aws_iam_role.momentum
  to   = module.lambda_execution.aws_iam_role.momentum
}

moved {
  from = module.lambda.aws_iam_role_policy_attachment.vpc_access
  to   = module.lambda_execution.aws_iam_role_policy_attachment.vpc_access
}
