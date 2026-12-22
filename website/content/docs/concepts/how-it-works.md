---
title: How it works
description: The three layers that keep three codebases consistent, the loop every change follows, and what "done" means.
---

Screens, navigation chrome, and storage stay in each app. When `logic` is `shared`, product state for a feature lives in `core/crates/modules/<name>`, re-exported with `pub use <name>::*` from `core/crates/app/src/lib.rs`, as a pure `load` and `reduce`, plus a store that keeps the current snapshot. `make gen` writes the view model beside that feature's screen. The view model owns the store, copies each field from `state()` after `dispatch`, writes a field only when that value changed, and performs the effects. It does not decide the transitions. That crate also owns HTTP (`sdk::http`), key-value storage (`sdk::storage`), and the realtime socket protocol (`sdk::ws`). Each app only supplies the pipe. The geeknative-logic SDK owns the bridge, and `make gen` compiles that public API into one Swift, Kotlin, and WebAssembly library. When `logic` is `native`, each app writes the view model itself and there is no crate. The rules an agent follows for either mode are in `.geeknative/playbooks/logic.md`. The apps stay in step because every change goes through shared docs and contracts first, and the agent keeps all three in step.

{{architecture}}

## Three layers

### 1. One source of truth, read by agents

| What | Where |
|---|---|
| What the product is, who it's for, glossary | PRODUCT.md |
| Visual language, components, what adapts per platform | DESIGN.md |
| How each feature behaves, with acceptance criteria | `spec/features/<id>.md` |
| Screens and routes | `spec/navigation.md` |
| Decisions and assumptions, dated | `spec/decisions.md` |

These are written for agents and people alike. When an implementation reveals something the spec didn't say, the spec is fixed first, then the apps.

### 2. Contracts compiled into every app

| What | Contract |
|---|---|
| App name, ID and version | `contracts/app.json` |
| Colors, spacing, radii, icon sizes and type | `contracts/tokens.json` |
| The typeface, with its font files | `contracts/tokens.json` `font` and `contracts/fonts/` |
| Backend URLs and other per-environment settings | `.env` keys prefixed with `GEEKNATIVE_PUBLIC_` |
| HTTP calls | `core/crates/services/src/api/endpoints/<segment>.rs` and `dto/`, written by `geeknative import-api` from an OpenAPI document. Functions call `crate::api::client`. The server address is `GEEKNATIVE_PUBLIC_API_BASE_URL__<environment>` in `.env` |
| All user-facing text | `contracts/strings/<locale>.json` |
| Icons (Lucide names, or your own SVGs) | `contracts/icons.json` and `contracts/icons/` |
| Product state (`<Name>State`, `<Name>Action`, `<Name>Effect`, `<name>_load`, `<name>_reduce`) and other shared rules | `core/crates/modules/<name>`, re-exported with `pub use <name>::*` from `core/crates/app/src/lib.rs` |

`make gen` compiles them into Swift, Kotlin, Android resources, TypeScript and a Tailwind theme. Generated files are committed and never edited by hand, and `make check` fails if they're out of date or were produced by a different logic SDK than this CLI. See the [contracts reference](/docs/reference/contracts/).

### 3. The same architecture, with the same names

A feature called `notes` is `NotesScreen`, `NotesViewModel` and `NotesRepository` in every app. `make gen` writes the view model and the repository interface from `NotesStore` into that feature's folder. The screen and the repository implementation live there too. See [Architecture](/docs/concepts/architecture/).

## The loop

Every change follows the same steps, from AGENTS.md:

1. **Update the source of truth**: the spec, DESIGN.md, PRODUCT.md or a contract.
2. **Regenerate** with `make gen` if contracts or `core/` changed.
3. **Implement on each platform**, reading `apps/<platform>/AGENTS.md` first. Agents with sub-agents give each platform its own; only the lead edits `spec/`, `contracts/`, PRODUCT.md and DESIGN.md.
4. **Compile while editing** with `make build-<platform>` or `make run-<platform>`. `make build` compiles every app at the same time and skips tests.
5. **Finish with `make check` once**, after the last edit. That runs the tests and the lint.
6. **Record** each platform's status in the feature's front matter, then run `make parity`.
7. **Report** one line per platform, the checks run, and the assumptions made.

## Keeping the apps aligned

- **Build from the spec, not by porting.** If the agent had to read another app's code to know how something should behave, the spec has a gap, and the spec gets fixed first.
- **Same IDs everywhere.** Test IDs (`notes.addButton`), storage keys and stored values match across apps.
- **Tests name acceptance criteria.** The ID (for example `AC-notes-2`) goes in each test's name, so `make parity` can show coverage.
- **Native, not identical.** Features, flows, data, copy and brand match. Navigation chrome, controls, gestures and system conventions follow each platform.
- **One feature at a time.** A feature is finished on every platform before the next one starts.
- **Spec changes ripple.** If building one platform changes the spec, the platforms already done get rechecked.

## Done means

- The docs and contracts describe the new behavior.
- `make gen` leaves no changes.
- Checks pass for every platform touched. One agent uses `make check`. A lead whose platform checks already passed uses `make lint` for spec status and parity.
- Each platform's status is recorded and `spec/parity.md` is current.
- Anything left undone is in the report, with the reason.
