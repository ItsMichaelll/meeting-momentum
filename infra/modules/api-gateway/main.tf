terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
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
      (var.rest_api_path) = {
        get = {
          security = [{ Cognito = [] }]
          x-amazon-apigateway-integration = {
            httpMethod = "POST"
            type       = "aws_proxy"
            uri        = var.integration_uri
          }
        }
        # this tells api gateway how to call the lambda function for post, same concept as above for get
        post = {
          security = [{ Cognito = [] }]
          x-amazon-apigateway-integration = {
            httpMethod = "POST"
            type       = "aws_proxy"
            uri        = var.integration_uri
          }
        }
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
                  "method.response.header.Access-Control-Allow-Methods" = "'GET,POST,OPTIONS'"
                }
              }
            }
          }
        }
      }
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
  source_arn    = "${aws_api_gateway_rest_api.this.execution_arn}/*/GET${var.rest_api_path}"
}

# also need one for post, may need to rename api_gateway to add _get later
resource "aws_lambda_permission" "api_gateway_post" {
  statement_id  = "AllowRestApiPostInvoke"
  action        = "lambda:InvokeFunction"
  function_name = var.lambda_function_name
  principal     = "apigateway.amazonaws.com"

  # This is what allows POST /meetings
  source_arn    = "${aws_api_gateway_rest_api.this.execution_arn}/*/POST${var.rest_api_path}"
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
