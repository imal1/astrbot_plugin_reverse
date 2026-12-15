# GitHub Issues

Track specs and development tickets in [imal1/astrbot_plugin_reverse](https://github.com/imal1/astrbot_plugin_reverse/issues). Use `gh` from this repository. Check `gh repo view --json nameWithOwner` before publishing. Local drafts under `.scratch/` stay private until explicitly published.

## Specs and tickets

- Search existing issues before creating one with `gh issue list --state all --search "<title>"`.
- Publish the spec as a parent issue with `gh issue create --title "<title>" --body-file <spec> --label ready-for-agent`.
- Create each ticket as a native sub-issue with `gh issue create --parent <spec-number> --title "<title>" --body-file <ticket>`. Add `--blocked-by <number>,<number>` when the ticket depends on other tickets.
- For existing issues use `gh issue edit <spec-number> --add-sub-issue <ticket-number>` and `gh issue edit <ticket-number> --add-blocked-by <blocker-number>`.
- A parent groups work. Only native blocking dependencies determine whether a ticket can start. Check `gh api repos/imal1/astrbot_plugin_reverse/issues/<number> --jq .issue_dependencies_summary.blocked_by` for the open blocker count. Zero means unblocked.

## Reading and updating issues

Read the issue and its discussion with `gh issue view <number> --json number,title,body,labels,comments,state`. Use `gh issue list --state open --label <label>` to find work and `gh issue edit <number> --add-label <new> --remove-label <old>` to change state. See [triage labels](triage-labels.md). When closing an issue with an explanation, post it with `gh issue comment` before `gh issue close`.

## Pull requests as a triage surface

**PRs as a request surface: no.** Exclude external pull requests from the issue triage queue.
