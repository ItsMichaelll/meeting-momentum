# Meeting Momentum Frontend

The Next.js frontend for Meeting Momentum.

## Prerequisites

- Node.js 20.9 or newer
- pnpm 12.9.1

## Configure sign-in

1. Run the Terraform apply workflow for your GitHub environment. In the completed run, open **Terraform Apply** and find `user_pool_id`, `user_pool_client_id`, and `api_invoke_url` under **Outputs**.
2. Create a file named `.env.local` inside the `frontend` directory. Copy the output values into it:

```dotenv
NEXT_PUBLIC_COGNITO_USER_POOL_ID=<user_pool_id>
NEXT_PUBLIC_COGNITO_CLIENT_ID=<user_pool_client_id>
NEXT_PUBLIC_MEETINGS_API_URL=<api_invoke_url>
```

Restart the development server after creating or changing this file.

If Terraform is initialized locally with the same backend, you can also retrieve the IDs from the repository root:

```bash
terraform -chdir=infra output -raw user_pool_id
terraform -chdir=infra output -raw user_pool_client_id
terraform -chdir=infra output -raw api_invoke_url
```

## Run locally

From this `frontend` directory:

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000), or the local URL printed in the terminal if port 3000 is in use. Changes update automatically. Press `Ctrl+C` to stop the server.

## Profiles and permissions

The API must be deployed with the profile/permission routes for this branch.
The three environment values above are unchanged. On an existing database, use
the workflow's **Verify existing tables** option rather than initializing it again.

After signing in, open **Profile** to see your account details and save
notification preferences. Your database profile is created automatically. Any
signed-in user can create a meeting and manage that meeting; lists show only
meetings they own or have joined. No admin role selection is needed.

Sample profiles use placeholder Cognito subjects. A new registration will start
with an empty meeting list rather than inherit the sample users' records.
