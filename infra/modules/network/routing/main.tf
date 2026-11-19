# The local VPC route allows Lambda to reach the database.
# No internet gateway or NAT route is needed for this connection.
resource "aws_route_table" "private" {
  vpc_id = var.vpc_id

  tags = {
    Name = "${var.name}-private"
  }
}

resource "aws_route_table_association" "private_1" {
  subnet_id      = var.private_subnet_1_id
  route_table_id = aws_route_table.private.id
}

resource "aws_route_table_association" "private_2" {
  subnet_id      = var.private_subnet_2_id
  route_table_id = aws_route_table.private.id
}

# Lets Lambda confirm and delete recordings in S3 without internet access.
# Gateway endpoints have no hourly charge.
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = var.vpc_id
  service_name      = "com.amazonaws.${var.aws_region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.private.id]

  tags = {
    Name = "${var.name}-s3"
  }
}
