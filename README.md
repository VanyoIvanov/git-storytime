# Git Storytime (VS Code Extension)

Git Storytime turns raw git activity into a readable sprint/month engineering story with evidence.

## What it does

- Pick a repo/workspace and range (last sprint, month, custom)
- Collect git commits with:
  - commit metadata
  - file status (`A/M/D/R`)
  - basic churn stats (additions/deletions)
- Filter noise (merge commits, WIP/formatting/build-lock noise)
- Extract ticket IDs (`ABC-123`, `#42`) and infer area (frontend/backend/infra/general)
- Group commits into chunks (ticket-first, then area/time proximity fallback)
- Score chunk importance for report prioritization
- Run a multi-stage summary pipeline:
  - per-chunk summary with evidence
  - narrative composition
  - optional QA pass
- Render a preview webview and export a Markdown report with evidence appendix
- Include metrics in report output:
  - commits scanned / filtered
  - unique files touched
  - top directories
  - top authors
  - additions/deletions

## Commands

- `Git Storytime: Generate Report`
- `Git Storytime: Export Last Report`

## Privacy defaults

- Diff content is **off by default** (`gitStorytime.privacy.includeDiffs = false`)
- Built-in redaction includes JWT/private key/high-entropy token patterns
- Custom `privacy.redactPatterns` are also applied
- Path controls are supported:
  - `privacy.blockedPaths`
  - `privacy.allowedPaths`
- Chunk summaries are cached in extension workspace state

## Settings

Key settings (`gitStorytime.*`):

- `ai.provider`: `none | openai`
- `ai.openaiApiKey`
- `ai.openaiModel` (default `gpt-4.1-mini`)
- `ai.qaPass` (default `true`)
- `privacy.includeDiffs` (default `false`)
- `privacy.maxDiffChars` (default `2000`)
- `privacy.redactPatterns` (regex list)
- `privacy.blockedPaths` / `privacy.allowedPaths` (glob-like lists)
- `pipeline.maxCommits` (default `300`)
- `pipeline.cacheTtlHours` (default `168`)
- `integrations.github.enabled` / `integrations.github.token` (scaffolding)
- `integrations.issues.enabled` (scaffolding)

## Development

```bash
npm install
npm run compile
npm test
```

Then press `F5` in VS Code to launch the Extension Development Host.

## Packaging

```bash
npm run package:vsix
```

## CI

A GitHub Actions workflow is included at `.github/workflows/ci.yml` and runs compile + tests on pushes and pull requests.
