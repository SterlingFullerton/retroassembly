# GitHub

Rules for any agent working in this repository. They apply to `git` and `gh` alike, and to GitHub's API and website.

## Where writes go

The only repository this project writes to is the fork, `SterlingFullerton/retroassembly`. Every other repository is
read-only, above all the upstream `arianrhodsandlot/retroassembly`, and the projects it builds on, such as the
emulator cores.

Reading anywhere is fine: cloning, fetching, reading code, and viewing issues, PRs and releases (`gh repo view`,
`gh pr view`, `gh api` GET requests).

## What counts as a write

Anything that changes what someone else can see on GitHub:

- Pushes, including new or deleted branches and tags
- Issues, PRs, reviews and comments: opening, editing, closing, reopening or deleting them
- Reactions, labels, assignees and milestones
- Merges, releases and workflow runs
- Repository settings (`gh repo edit`, `gh repo set-default` is local and fine)
- New forks, gists and stars
- `gh api` with any method other than GET

When unsure whether an action is a write, treat it as one.

## Asking first

- **On the fork**: the user's instruction naming the action is the go-ahead, such as "push", "merge PR 20" or "commit
  and deploy". Anything beyond it (another branch, a comment, closing a PR) needs its own go-ahead.
- **Anywhere else**: never write without the user approving that exact action beforehand, in the current conversation.
  Show the exact command and wait for a yes. Approval doesn't carry over to a later action or another conversation.
- Run a write on its own, never batched in with reading commands. Stopping a chat doesn't recall a request that was
  already sent, so the approval has to come first.
- When something belongs upstream (a bug report, a fix worth sharing), write a draft in a local file and let the user
  post it.

## Naming the repository

The fork's parent is the upstream, and `gh` may pick it: `gh pr create` in a fork targets the parent by default. Always
name the fork:

```sh
gh pr create --repo SterlingFullerton/retroassembly --base main
gh issue list --repo SterlingFullerton/retroassembly
```

## Commits and PRs

- Commit and push only when the user asks.
- No attribution lines (such as `Co-Authored-By`) in commit messages or PR descriptions.
- GitHub Actions are turned off on the fork on purpose; leave them off.

## If something goes to the wrong place

Tell the user straight away, with a link to it. Don't delete or edit it to cover the mistake unless they ask.
