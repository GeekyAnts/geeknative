# Playbook: product

Use when the user describes an app (often the first prompt in a new project), or changes what it is, who it's for, or its scope.

1. **Understand.** Restate the product in one sentence. Read `consistency` from contracts/app.json and follow AGENTS.md, Consistency. Ask once during this first product prompt only if the user's scope conflicts with the tier. Ask only about things that would change the data model or the navigation structure (AGENTS.md section 6), and assume the rest.
2. **PRODUCT.md.** Fill in the one-sentence description, the audience, the feature list, the glossary and what's out of scope. Glossary terms become the names used in code on every platform.
3. **Design.** If the user described a look, write the direction in DESIGN.md and update contracts/tokens.json (colors in light and dark, type, spacing, radii). Run `make gen`.
4. **Navigation.** Update spec/navigation.md with the screens and how users move between them (tabs, stacks, modals). Keep the starter Settings screen unless the user says otherwise. On web there is one header (`apps/web/src/core/navigation/SiteHeader.tsx`): the app name always links to `/`. Put each extra primary destination in that file's `destinations` array once — a row in the header on a wide window, the same list in a left drawer below `md`. Do not add Home (the name is Home) or Settings (the gear). Do not add a sidebar, a bottom bar, or a second copy of the same links.
5. **Feature specs.** Write one spec per feature in spec/features/, starting from .geeknative/templates/feature.md, with every platform's status set to `planned`. Keep version one small: the core loop first.
6. **Data.** Features use repository interfaces with local implementations. Do not write HTTP calls unless a hosted backend is planned. When an OpenAPI document is dropped in, run `geeknative import-api <file>` so the calls are written in `logic/src/api` with `sdk::http`, then run `make gen`. Keep local repositories as the live backend until a server exists (`apiBaseUrl` and the exported functions wait for that).
7. **Build in vertical slices.** Take the first feature through the loop in AGENTS.md section 4 on every platform in contracts/app.json, verify it, record its status, then start the next. Never build every screen on one platform first. Do not add an app the list leaves out.
8. **Replace the starter content.** Once real features exist, update or remove Home's welcome card, and update spec/features/home.md to match.
9. **Report** what you built on each platform, what's planned next, and the assumptions you made.
