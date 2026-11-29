# Credential-free guard against accidentally publishing a new unauthenticated API.
mock_provider "aws" {}

run "application_routes_require_cognito" {
  command = plan

  module {
    source = "./modules/api-gateway"
  }

  variables {
    integration_uri      = "arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/arn:aws:lambda:us-east-1:123456789012:function:test/invocations"
    user_pool_arn        = "arn:aws:cognito-idp:us-east-1:123456789012:userpool/us-east-1_test"
    lambda_invoke_arn    = "arn:aws:lambda:us-east-1:123456789012:function:test"
    lambda_function_name = "test"
  }

  assert {
    condition     = contains(keys(jsondecode(aws_api_gateway_rest_api.this.body).paths["/meetings/{meetingId}"]), "delete")
    error_message = "Meeting deletion must be exposed."
  }

  assert {
    condition     = can(jsondecode(aws_api_gateway_rest_api.this.body).paths["/meetings/{meetingId}/video-call/finalize/{callId}"].post)
    error_message = "Stopped video recordings must have a dedicated finalization route."
  }

  assert {
    condition = alltrue(flatten([
      for path, definition in jsondecode(aws_api_gateway_rest_api.this.body).paths : [
        for method, operation in definition : try(length(operation.security) == 1 && length(operation.security[0].Cognito) == 0, false)
        if contains(["get", "post", "patch", "delete"], method)
      ]
    ]))
    error_message = "Every application method must require Cognito authentication."
  }

  assert {
    condition = alltrue([
      for path, definition in jsondecode(aws_api_gateway_rest_api.this.body).paths :
      try(definition.options["x-amazon-apigateway-integration"].responses.default.responseParameters["method.response.header.Access-Control-Allow-Methods"] == "'GET,POST,PATCH,DELETE,OPTIONS'", false)
    ])
    error_message = "Every route needs public preflight supporting PATCH and DELETE."
  }

  assert {
    condition = alltrue([
      for path in ["/meetings/{meetingId}/summaries", "/meetings/{meetingId}/summaries/{summaryId}", "/meetings/{meetingId}/action-item-drafts/{draftId}", "/profile", "/meetings", "/meetings/{meetingId}", "/meetings/{meetingId}/participants", "/meetings/{meetingId}/participants/{userId}", "/meetings/{meetingId}/action-items", "/meetings/{meetingId}/recordings", "/meetings/{meetingId}/recordings/{fileId}", "/meetings/{meetingId}/recordings/{fileId}/transcripts", "/meetings/{meetingId}/transcripts/{transcriptId}", "/meetings/{meetingId}/decisions", "/meetings/{meetingId}/decisions/{decisionId}", "/meetings/{meetingId}/video-call", "/meetings/{meetingId}/video-call/recording", "/search", "/users", "/action-items", "/action-items/{itemId}"] :
      contains(keys(jsondecode(aws_api_gateway_rest_api.this.body).paths), path)
    ])
    error_message = "A required profile/permission endpoint is missing."
  }
  assert {
    condition = (
      contains(keys(jsondecode(aws_api_gateway_rest_api.this.body).paths["/search"]), "get") &&
      !contains(keys(jsondecode(aws_api_gateway_rest_api.this.body).paths["/search"]), "post") &&
      length(jsondecode(aws_api_gateway_rest_api.this.body).paths["/search"].get.security[0].Cognito) == 0
    )
    error_message = "Search must be a Cognito-protected GET only."
  }
}
