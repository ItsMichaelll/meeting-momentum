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

# The root module adds a rule allowing HTTPS from Lambda's security group.
resource "aws_security_group" "transcribe_endpoint" {
  name_prefix = "${var.name}-transcribe-"
  description = "Allow Lambda to access Amazon Transcribe privately"
  vpc_id      = var.vpc_id
}

data "aws_vpc_endpoint_service" "transcribe" {
  service      = "transcribe"
  service_type = "Interface"
}

# Lambda starts and checks transcription jobs through this endpoint.
resource "aws_vpc_endpoint" "transcribe" {
  vpc_id            = var.vpc_id
  service_name      = data.aws_vpc_endpoint_service.transcribe.service_name
  vpc_endpoint_type = "Interface"
  # Transcribe is not offered in every Availability Zone. Lambdas in another
  # zone still reach the endpoint through the VPC.
  subnet_ids = [
    for index, id in var.subnet_ids : id
    if contains(data.aws_vpc_endpoint_service.transcribe.availability_zones, var.subnet_azs[index])
  ]
  security_group_ids  = [aws_security_group.transcribe_endpoint.id]
  private_dns_enabled = true

  tags = {
    Name = "${var.name}-transcribe"
  }
}

# The root module adds a rule allowing HTTPS from Lambda's security group.
resource "aws_security_group" "reminders_endpoint" {
  name_prefix = "${var.name}-reminders-"
  description = "Allow Lambda to reach SNS and EventBridge Scheduler privately"
  vpc_id      = var.vpc_id
}

data "aws_vpc_endpoint_service" "reminders" {
  for_each     = toset(["sns", "scheduler"])
  service      = each.key
  service_type = "Interface"
}

# The API subscribes emails and creates reminder schedules; the reminder
# sender publishes to SNS. Neither has internet access.
resource "aws_vpc_endpoint" "reminders" {
  for_each          = data.aws_vpc_endpoint_service.reminders
  vpc_id            = var.vpc_id
  service_name      = each.value.service_name
  vpc_endpoint_type = "Interface"
  # Only the subnets in Availability Zones the service is offered in.
  subnet_ids = [
    for index, id in var.subnet_ids : id
    if contains(each.value.availability_zones, var.subnet_azs[index])
  ]
  security_group_ids  = [aws_security_group.reminders_endpoint.id]
  private_dns_enabled = true

  tags = {
    Name = "${var.name}-${each.key}"
  }
}

# Model generation runs in a separate Lambda. Both calls stay inside the VPC.
resource "aws_security_group" "ai_endpoints" {
  name_prefix = "${var.name}-ai-"
  description = "Private Bedrock and Lambda API access from application functions"
  vpc_id      = var.vpc_id
}

data "aws_vpc_endpoint_service" "ai" {
  for_each     = toset(["bedrock-runtime", "lambda"])
  service      = each.key
  service_type = "Interface"
}

resource "aws_vpc_endpoint" "ai" {
  for_each          = data.aws_vpc_endpoint_service.ai
  vpc_id            = var.vpc_id
  service_name      = each.value.service_name
  vpc_endpoint_type = "Interface"
  subnet_ids = [
    for index, id in var.subnet_ids : id
    if contains(each.value.availability_zones, var.subnet_azs[index])
  ]
  security_group_ids  = [aws_security_group.ai_endpoints.id]
  private_dns_enabled = true
  tags                = { Name = "${var.name}-${each.key}" }
}

# The API creates calls and recordings here. Call audio and video do not use
# this path: browsers connect directly to Chime.
resource "aws_security_group" "video_endpoints" {
  name_prefix = "${var.name}-video-"
  description = "Private Chime SDK API access from application functions"
  vpc_id      = var.vpc_id
}

data "aws_vpc_endpoint_service" "video" {
  for_each     = toset(["meetings-chime", "media-pipelines-chime"])
  service      = each.key
  service_type = "Interface"
}

resource "aws_vpc_endpoint" "video" {
  for_each          = data.aws_vpc_endpoint_service.video
  vpc_id            = var.vpc_id
  service_name      = each.value.service_name
  vpc_endpoint_type = "Interface"
  subnet_ids = [
    for index, id in var.subnet_ids : id
    if contains(each.value.availability_zones, var.subnet_azs[index])
  ]
  security_group_ids  = [aws_security_group.video_endpoints.id]
  private_dns_enabled = true
  tags                = { Name = "${var.name}-${each.key}" }
}
