# The root module adds a rule allowing HTTPS from Lambda's security group.
resource "aws_security_group" "secrets_endpoint" {
  name_prefix = "${var.name}-secrets-"
  description = "Allow Lambda to access Secrets Manager privately"
  vpc_id      = var.vpc_id
}

# Lambda uses this endpoint to get the database password without internet access.
resource "aws_vpc_endpoint" "secretsmanager" {
  vpc_id              = var.vpc_id
  service_name        = "com.amazonaws.${var.aws_region}.secretsmanager"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = var.subnet_ids
  security_group_ids  = [aws_security_group.secrets_endpoint.id]
  private_dns_enabled = true

  tags = {
    Name = "${var.name}-secretsmanager"
  }
}
