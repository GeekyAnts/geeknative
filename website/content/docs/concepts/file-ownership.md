---
title: File ownership
description: Which files in a project belong to you, which belong to the framework, and which are generated.
---

Every file in a geeknative project has one owner. That's what makes framework upgrades possible without touching your work.

| Owner | Files | On upgrade |
|---|---|---|
| **Framework** | `.geeknative/framework.mk`, `.geeknative/playbooks/`, `.geeknative/templates/`, `.geeknative/hooks/`, `.claude/agents/ios-engineer.md`, `android-engineer.md` and `web-engineer.md`, and the managed block in each `AGENTS.md` and the root `CLAUDE.md` | Replaced |
| **You** | Everything else: PRODUCT.md, DESIGN.md, `spec/`, `contracts/`, `assets/`, all app code, your sections of `AGENTS.md`, the Makefile, `.claude/settings.json` | Never touched |
| **Generated** | `Generated/`, `generated/`, `generated_*.xml`, `Identity.xcconfig`, `identity.properties`, `.env.example`. Launcher PNGs, the Play Store image and `public/favicon.ico` are written by `make gen` on that machine and git-ignored | Rebuilt by `make gen` |

## Managed blocks

AGENTS.md files mix framework rules and your rules. The framework's part sits between markers:

```md
<!-- geeknative:begin (managed by geeknative: replaced on upgrade. Add your own rules under "Project rules" at the end.) -->
# How to work in this repo
...
<!-- geeknative:end -->

## Project rules

- Brand voice is playful.
- No bottom sheets on iOS.
```

Put your own rules under "Project rules". They override the framework defaults above them.

The same applies to `apps/ios/AGENTS.md`, `apps/android/AGENTS.md`, `apps/web/AGENTS.md` and the Claude Code section of the root `CLAUDE.md`.

## The lockfile

`geeknative create` writes `.geeknative/lock.json` with the framework version and a SHA-256 hash of every framework-owned file and block, as installed:

```json
{
  "geeknative": "0.1.0",
  "migrations": [],
  "migrationsPrepared": [],
  "files": {
    ".claude/agents/android-engineer.md": "sha256-3a8f...",
    ".geeknative/framework.mk": "sha256-fc52...",
    "...": "..."
  },
  "blocks": {
    "AGENTS.md": "sha256-...",
    "...": "..."
  }
}
```

`migrations` lists **completed** project-owned migration ids (or every known id after `create`). `migrationsPrepared` lists agent-assisted ids whose instructions were written to `.geeknative/migrations/pending/MIGRATION.md` but not yet completed with `migrate --complete`. Older lockfiles without `migrationsPrepared` are read as `[]`. `upgrade` rewrites the hashes and version but keeps both lists.

## Upgrades

`geeknative upgrade` (or `make upgrade`) applies this CLI's template to the framework-owned files, using the lockfile:

- framework files you never touched (their hash still matches) get replaced;
- framework files you edited get a three-way merge with the new version; a conflict leaves your file in place and writes `<path>.geeknative-new`. The next upgrade keeps your resolved file, deletes that copy, and records the incoming hashes;
- your files are never touched;
- generated files are rebuilt by `gen` after a clean apply.

Run `npx geeknative@latest upgrade` so the command and the template come from the release you want. See [upgrade](/docs/reference/cli/#upgrade).

## Migrations

Project-owned catch-up is opt-in: `geeknative migrate` (or `make migrate`). It applies scripted transforms and prepares agent-assisted work in `.geeknative/migrations/pending/MIGRATION.md` for you to hand to an agent. It does not call an agent. Use `--status` and `--complete <id>` to track agent-assisted work. Apply and prepare refuse a dirty git tree. `--complete` does not, so it can follow uncommitted agent edits. Migrate supports `--dry-run` and never commits. If you prefer the project as it was, restore the previous commit (including `.geeknative/lock.json`). See [migrate](/docs/reference/cli/#migrate).

## Generated files

Never edit generated files. Change the contract in `contracts/` and run `make gen`. The exception to "committed" is `AppSecrets.swift` and `AppSecrets.kt`: they are built from `.env`, git-ignored, and rewritten by every `make gen` and `make check`. A `.env.example` you wrote yourself is never deleted; only one that still has the generated banner is. `make check` fails if generated files are out of date:

```text
✖ contracts  Generated files are out of date:
  apps/web/src/generated/strings.ts
Run `make gen`, and never edit generated files by hand.
```
