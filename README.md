# 擎天智流 · SuperAgent 流程协同工作台

A pure-frontend React prototype for end-to-end litigation recovery coordination. One workspace holds the 工作台 (case conversation + timeline), 状态看板 (queue in kanban), 微信群督办 cards, the H5 task guide, and the 法务驾驶舱 (legal cockpit) that headquarters legal uses to run intake, cases, collections, risk, law-firm fees, and post-mortems.

It is a demonstrator, not a product backend: every `/api/*` call is dispatched in the browser to an in-memory mock API, demo identity is a `localStorage` switch, and no request — including any AI call — leaves the page.

## Run it

```bash
npm install
npm run dev      # Vite dev server, http://localhost:5173
npm run lint     # tsc --noEmit
npm test         # vitest run
npm run build    # production bundle in dist/
```

Node.js 20+. No environment variables and no API key are required: the app never calls a hosted model.

## Stack

React 19 · TypeScript · Vite 8 · Tailwind CSS 4 · lucide-react · recharts (kanban only). State is React state plus a mutable in-memory store; there is no router, no server, and no state library.

## Repository map

```text
src/
├─ App.tsx                 view switching, navigation, cross-view coordination
├─ main.tsx                React root + error boundary
├─ components/             one file per view or reusable UI piece
│  ├─ SuperAgentWorkspace.tsx    workbench: case thread, timeline, action cards
│  ├─ KanbanView.tsx             status board (lazy, pulls recharts)
│  ├─ SupervisionCenterView.tsx  群督办 cards (reachable by deep link; not in the sidebar)
│  ├─ H5TaskGuide.tsx            field-executor H5 guide
│  ├─ LegalCockpitView.tsx       法务驾驶舱: 7 tabs + decision drawer + ledger export
│  └─ …                          panel, modal, timeline, avatar primitives
├─ mock/                   in-browser API: routes, engine, fixtures, store
│  ├─ api.ts               route handlers and response shaping
│  ├─ engine.ts            workflow transitions and engine state
│  ├─ store.ts             fixtures, projections, demo session, localStorage
│  ├─ agent.ts             deterministic SuperAgent replies (no model provider)
│  ├─ legal.ts             legal cockpit fixtures and projections
│  ├─ litigationTobe.ts    to-be litigation blueprint fixtures
│  └─ *.test.ts            projection tests that live next to their module
├─ hooks/                  reusable UI hooks (virtual window)
├─ types/workflow.ts       shared contract between UI and mock API
├─ utils/                  api client, attachments, role scope
└─ test/                   React integration tests (jsdom)
.trellis/                  workflow engine: spec/, tasks/, workspace/
```

`src/assets/images/` holds the demo avatars and `src/assets/brand/` holds the 擎天智流 logo mark (SVG) and favicon, rendered through `src/components/BrandLockup.tsx`. `public/` is intentionally absent — add it only when a file must be served verbatim.

## Where knowledge lives

| File | Owns | Update when |
| --- | --- | --- |
| [`README.md`](./README.md) | how to run it, stack, repository map, doc map | setup, structure, or entry points change |
| [`AGENTS.md`](./AGENTS.md) | rules for humans and agents: constitution, working agreement, where documentation goes | a rule or convention changes |
| [`DESIGN.md`](./DESIGN.md) | architecture: runtime shape, boundaries, data contracts, product constraints | a boundary, data flow, or constraint changes |
| [`.trellis/spec/`](./.trellis/spec/) | layer-scoped coding conventions (frontend, backend, guides) | a coding convention is agreed or corrected |
| [`.trellis/tasks/`](./.trellis/tasks/) | per-task PRD, design, implementation log, screenshots | during a task; archived afterwards |

Rules for adding or changing these files are in [`AGENTS.md`](./AGENTS.md#documentation--convention-files). In short: extend the existing owner before creating a new file, never keep two copies of one rule, and put layer advice in `.trellis/spec/` rather than at the repository root.

## AI capability

The product has no model dependency. SuperAgent replies, draft intake, and supervision copy are deterministic functions in [`src/mock/agent.ts`](./src/mock/agent.ts), derived from keywords, document metadata, and workflow state.

This repository previously carried Google AI Studio scaffolding (a Gemini banner and `GEMINI_API_KEY` step in this README, `metadata.json` declaring `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`, and 23 MB of unused AI Studio images under `public/assets/aistudio/`). All of it was removed; nothing in `src/` ever called Gemini. If a real model is introduced later, the seam and its constraints are described in [`DESIGN.md`](./DESIGN.md#ai-capability-and-replacement-plan); the deterministic mock stays the default so the demo runs offline.
