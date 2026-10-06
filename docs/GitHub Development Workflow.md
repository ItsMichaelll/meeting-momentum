# GitHub Development Workflow

## 1. Creating a development branch

First, move your ticket to "In Progress" on the Trello board

Next, create a branch to develop on:

`git switch -c "<initials>/<type>/<subject>"`

**Notes:**
- Branch names should use imperative present tense language, i.e. `add-login-page` instead of `adding-login-page` or `added-login-page`.
- See [Scope and Type Naming Conventions](#Scope%20and%20Type%20Naming%20Conventions) for `<type>` examples.

Example: `git switch -c "mc/feat/add-login-page"`

## 2. Committing changes

This is up to you, commits are getting squashed so it's not very important but I'll share what I have seen in the industry and what I use:

`git commit -m "<type>(<scope>): <subject>"`

**Notes:**
- Commit names should also use imperative present tense language.
- See [Scope and Type Naming Conventions](#Scope%20and%20Type%20Naming%20Conventions) for `<type>` and `<scope>` examples.

Example: `git commit -m "feat(frontend): add login page"`

## 3. Pushing changes to your development branch

First, make sure you're on the right branch:

`git branch --show-current`

Then, when you're ready to push:

`git push -u origin <branch-name>` (if first commit on branch, otherwise `git push`)

Example: `git push -u origin mc/feat/add-login-page`

## 4. Opening a PR

When you're finished with your ticket and have pushed your changes, open the GitHub repository in your browser and click the "Compare & Pull Request" button in the banner at the top of the page.

Give your PR a title:

`<type>(<scope>): <subject>`

**Notes:**
- PR titles should use imperative present tense language, i.e. `add login page` instead of `adding login page` or `added login page`.
- See [Scope and Type Naming Conventions](#Scope%20and%20Type%20Naming%20Conventions) for `<type>` and `<scope>` examples.

Example: `feat(frontend): add login page`

## 5. Waiting for your PR to be reviewed

Once you've opened your PR, move your Trello ticket to "Ready for Review" on the Trello board and ping the Discord group to let us know you are waiting for your PR to be reviewed.

## 6. Reviewing a PR

Open the GitHub repository in your browser, navigate to the "Pull requests" tab, and select the PR you want to review.

Next, navigate to the "Files changed" tab and select the "Review changes" button. Review the changes and select the "Approve" button.

Finally, select the "Submit review" button and send a message in the Discord group to let the branch owner know that the branch is good to be merged.

PR reviews do not need to be exhaustive. A quick pass over the edited files is more than enough; GitHub Actions already ensures everything builds fine.

## 7. Merging your PR

Once your PR has been reviewed and approved, you're good to merge.

Open the GitHub repository in your browser, navigate to the "Pull requests" tab, and select your PR.

Select the dropdown arrow within the "Merge pull request" button and choose from one of the following options:

- **Squash and merge** - Select this if your branch has a messy, poorly-documented commit history that you don't want to keep (e.g., typo fixes, small changes, > 10 commits, etc.)
- **Rebase and merge** - Select this if your branch has a clean, well-documented commit history that you want to keep

If you're ever in doubt, just squash and merge.

## 8. Deleting your development branch

Once your branch has successfully been merged into main, you should delete it.

Near the bottom of your closed PR, there should be a "Delete branch" button; click this to delete the branch.

Finally, move your Trello ticket to "Complete" on the Trello board.

---

<div id="Scope and Type Naming Conventions"></div>

## Scope and Type Naming Conventions

### Types:

- `feat`: Developing new features / functional additions (most branches will use this)
- `fix`: Fixing bugs or errors
- `chore`:  Non-functional additions (e.g., docs, deps, CI/CD pipeline tweaks, etc.)
- `refactor`: Restructuring code without changing behavior

### Scopes:

- `frontend`: Frontend changes — **go with this if you don't want to be too granular**
- `backend`: Backend changes — **go with this if you don't want to be too granular**
- `ui`: Styling, design, CSS adjustments, etc.
- `auth`: Authentication and authorization systems (e.g., JWT, OAuth, etc.)
- `db`: Database changes, queries, migrations, etc.
- `ci/cd`: Pipeline workflows, GitHub Actions, deployment scripts, etc.
- `infra`: Terraform, AWS, etc.
- `unit`: Unit test additions, updates, mocks, etc.
- `docs`: Readme files, inline code comments, API documentation, etc.
- `config`: Linters, formatters build tools, etc.