terraform {
  # bucket and key are supplied at init time:
  #   -backend-config="bucket=${{ vars.TF_STATE_BUCKET }}"
  #   -backend-config="key=${{ secrets.TF_STATE_KEY }}"
  backend "s3" {
    workspace_key_prefix = "state/garyshadders-RIT/env"
    region               = "us-east-1"
    use_lockfile         = true
  }
}
