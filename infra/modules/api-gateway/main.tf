terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

locals {
  # Every application method uses the same Cognito authorizer. OPTIONS remains
  # public so browsers can complete CORS preflight before sending an ID token.
  routes = {
    (var.rest_api_path)                                                = ["get", "post"]
    "${var.rest_api_path}/{meetingId}"                                 = ["get", "patch", "delete"]
    "${var.rest_api_path}/{meetingId}/participants"                    = ["post"]
    "${var.rest_api_path}/{meetingId}/action-items"                    = ["post"]
    "${var.rest_api_path}/{meetingId}/participants/{userId}"           = ["delete"]
    "${var.rest_api_path}/{meetingId}/recordings"                      = ["post"]
    "${var.rest_api_path}/{meetingId}/recordings/{fileId}"             = ["patch"]
    "${var.rest_api_path}/{meetingId}/recordings/{fileId}/transcripts" = ["post"]
    "${var.rest_api_path}/{meetingId}/transcripts/{transcriptId}"      = ["patch"]
    "${var.rest_api_path}/{meetingId}/decisions"                       = ["post"]
    "${var.rest_api_path}/{meetingId}/decisions/{decisionId}"          = ["patch"]
    "${var.rest_api_path}/{meetingId}/summaries"                       = ["post"]
    "${var.rest_api_path}/{meetingId}/summaries/{summaryId}"           = ["patch"]
    "${var.rest_api_path}/{meetingId}/action-item-drafts/{draftId}"    = ["patch"]
    "${var.rest_api_path}/{meetingId}/video-call"                      = ["post", "delete"]
    "${var.rest_api_path}/{meetingId}/video-call/recording"            = ["post", "delete"]
    "${var.rest_api_path}/{meetingId}/video-call/finalize/{callId}"    = ["post"]
    "/profile"                                                         = ["get", "patch"]
    "/users"                                                           = ["get"]
    "/action-items"                                                    = ["get"]
    "/action-items/{itemId}"                                           = ["patch"]
    "/search"                                                          = ["get"]
  }
}

resource "aws_api_gateway_rest_api" "this" {
  body = jsonencode({
    openapi = "3.0.1"
    info = {
      title   = var.rest_api_name
      version = "1.0"
    }
    components = {
      securitySchemes = {
        Cognito = {
          type                         = "apiKey"
          name                         = "X-Auth-Token"
          in                           = "header"
          x-amazon-apigateway-authtype = "cognito_user_pools"
          x-amazon-apigateway-authorizer = {
            type         = "cognito_user_pools"
            providerARNs = [var.user_pool_arn]
          }
        }
      }
    }
    x-amazon-apigateway-gateway-responses = {
      DEFAULT_4XX = {
        responseParameters = {
          "gatewayresponse.header.Access-Control-Allow-Origin" = "'*'"
        }
      }
      DEFAULT_5XX = {
        responseParameters = {
          "gatewayresponse.header.Access-Control-Allow-Origin" = "'*'"
        }
      }
    }
    paths = {
      for path, methods in local.routes : path => merge(
        {
          parameters = [
            for name in regexall("\\{([^}]+)\\}", path) : {
              name     = name[0]
              in       = "path"
              required = true
              schema   = { type = "string" }
            }
          ]
        },
        {
          for method in methods : method => {
            security  = [{ Cognito = [] }]
            responses = { "200" = { description = "Application response" } }
            x-amazon-apigateway-integration = {
              httpMethod = "POST"
              type       = "aws_proxy"
              uri        = var.integration_uri
            }
          }
        },
        {
          options = {
            responses = {
              "200" = {
                description = "CORS preflight"
                headers = {
                  "Access-Control-Allow-Origin"  = { schema = { type = "string" } }
                  "Access-Control-Allow-Headers" = { schema = { type = "string" } }
                  "Access-Control-Allow-Methods" = { schema = { type = "string" } }
                }
              }
            }
            x-amazon-apigateway-integration = {
              type = "mock"
              requestTemplates = {
                "application/json" = "{\"statusCode\": 200}"
              }
              responses = {
                default = {
                  statusCode = "200"
                  responseParameters = {
                    "method.response.header.Access-Control-Allow-Origin"  = "'*'"
                    "method.response.header.Access-Control-Allow-Headers" = "'X-Auth-Token,Content-Type'"
                    "method.response.header.Access-Control-Allow-Methods" = "'GET,POST,PATCH,DELETE,OPTIONS'"
                  }
                }
              }
            }
          }
        }
      )
    }
  })
  name = var.rest_api_name

  endpoint_configuration {
    types = ["REGIONAL"]
  }
}

resource "aws_lambda_permission" "api_gateway" {
  statement_id  = "AllowRestApiInvoke"
  action        = "lambda:InvokeFunction"
  function_name = var.lambda_function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.this.execution_arn}/*/GET/*"
}

resource "aws_lambda_permission" "api_gateway_post" {
  statement_id  = "AllowRestApiPostInvoke"
  action        = "lambda:InvokeFunction"
  function_name = var.lambda_function_name
  principal     = "apigateway.amazonaws.com"

  source_arn = "${aws_api_gateway_rest_api.this.execution_arn}/*/POST/*"
}

resource "aws_lambda_permission" "api_gateway_update" {
  for_each      = toset(["PATCH", "DELETE"])
  statement_id  = "AllowRestApi${each.value}Invoke"
  action        = "lambda:InvokeFunction"
  function_name = var.lambda_function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_api_gateway_rest_api.this.execution_arn}/*/${each.value}/*"
}

resource "aws_api_gateway_deployment" "this" {
  rest_api_id = aws_api_gateway_rest_api.this.id

  triggers = {
    redeployment = sha1(jsonencode(aws_api_gateway_rest_api.this.body))
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_api_gateway_stage" "this" {
  deployment_id = aws_api_gateway_deployment.this.id
  rest_api_id   = aws_api_gateway_rest_api.this.id
  stage_name    = var.stage_name
}
