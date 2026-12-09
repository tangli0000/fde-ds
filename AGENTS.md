<!-- TRELLIS:START -->
# Trellis Instructions

These instructions are for AI assistants working in this project.

This project is managed by Trellis. The working knowledge you need lives under `.trellis/`:

- `.trellis/workflow.md` — development phases, when to create tasks, skill routing
- `.trellis/spec/` — package- and layer-scoped coding guidelines (read before writing code in a given layer)
- `.trellis/workspace/` — per-developer journals and session traces
- `.trellis/tasks/` — active and archived tasks (PRDs, research, jsonl context)

If a Trellis command is available on your platform (e.g. `/trellis:finish-work`, `/trellis:continue`), prefer it over manual steps. Not every platform exposes every command.

If you're using Codex or another agent-capable tool, additional project-scoped helpers may live in:
- `.agents/skills/` — reusable Trellis skills
- `.codex/agents/` — optional custom subagents

Managed by Trellis. Edits outside this block are preserved; edits inside may be overwritten by a future `trellis update`.

<!-- TRELLIS:END -->

# Project Constitution

These rules apply to all work in this repository:

1. Start with the simplest obviously-correct implementation.
2. After implementation, ask whether it can be fewer lines and whether the abstraction earns its maintenance cost.
3. Three repeated lines are better than a premature abstraction.
4. Build only for the current requirement; do not add speculative providers, persistence, or plugin layers.
5. Let layout and hierarchy explain the UI; avoid explanatory filler.
6. Every decision should improve UX, DX, and AX without breaking existing behavior.
7. Plan complex work before code. For a complex feature, create the Trellis planning artifacts and wait for confirmation; small documentation and mechanical changes can be handled directly.

# Working Agreement

- Read the relevant `.trellis/spec/` guidance before changing frontend or backend code.
- Keep changes narrow and preserve existing APIs, routes, visual behavior, and data contracts unless the requirement explicitly changes them.
- Prefer existing types, components, utilities, store, and engine boundaries before adding abstractions.
- Validate application changes with `npm run lint`, `npm run build`, and `npm test`.
- Update `DESIGN.md` when a boundary, data flow, or durable product constraint changes.
- Do not use `pnpm` as a required project command: this checkout is verified with the npm scripts above and `package-lock.json` is the canonical lockfile.

# Directory and File Rules

- Product code belongs under `src/`: views and reusable UI in `src/components/`, focused hooks in `src/hooks/`, browser helpers in `src/utils/`, shared contracts in `src/types/`, deterministic fixtures and mock routes in `src/mock/`, and React integration tests in `src/test/`.
- Keep a unit test next to a mock/domain module when it tests projections or pure logic (`src/mock/*.test.ts`); use `src/test/` for mounted React behavior.
- Demo images belong in `src/assets/images/` and should be referenced by code. Brand assets (logo mark, favicon) belong in `src/assets/brand/` and are rendered through `src/components/BrandLockup.tsx`. Do not add unused generated images or a `public/` asset tree.
- Root files are reserved for tool entry points and repository-wide policy: `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `README.md`, `AGENTS.md`, and `DESIGN.md`.
- `.trellis/tasks/<id>/` owns a feature's PRD, design, implementation/check logs, and screenshots. Do not copy task requirements into README or DESIGN.md; link to the task instead.
- `.trellis/spec/` owns layer-specific coding conventions. Update the relevant spec rather than creating another root policy file.
- Keep generated output and local state out of git: `dist/`, `node_modules/`, `.env*` (except `.env.example`), `.memsearch/`, `.tmp-shots/`, coverage, and logs are ignored.
- Before adding a new directory or root file, state its owner and why an existing owner cannot hold the content. Avoid duplicate documentation.

# Documentation and Convention Files

`README.md` answers how to run the project, what the product is, the repository map, and where durable knowledge lives. Update it when setup, entry points, dependencies, or directory ownership changes.

`AGENTS.md` contains instructions that every coding agent must follow: workflow, safety, validation, file placement, and forbidden dependencies. Keep it short and operational; do not put product requirements here.

`DESIGN.md` records architecture and rationale: runtime/data flow, module boundaries, state/persistence, external-system safety, AI/provider policy, and non-goals. Update it in the same change when those boundaries change.

`.trellis/spec/` contains detailed implementation conventions and examples for a layer. `.trellis/tasks/` contains task-specific requirements and evidence. These are the source of truth for their respective scopes.

# AI and Provider Policy

- This product is offline-first and has no hosted model or API-key dependency. `src/mock/agent.ts` is the replacement for any AI Studio/Gemini integration: deterministic keyword/document-metadata behavior with typed mock responses.
- Do not reintroduce AI Studio banners, `metadata.json`, `GEMINI_API_KEY`, provider SDKs, remote model calls, or unused AI Studio assets as part of product work.
- If a real provider becomes an approved requirement, first add a provider-neutral typed port under `src/` and a deterministic adapter for tests; document secrets, failure behavior, data handling, and an explicit opt-in in `DESIGN.md` before adding an SDK.
- Gemini references inside `.claude/` or `.cursor/` Trellis platform maps/hooks are tooling compatibility code, not application dependencies. Do not remove them unless the Trellis platform support itself is being retired; product docs must not treat them as runtime capability.
