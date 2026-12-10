# Project Design

## Purpose

This project is **擎天智流**, a pure-frontend React prototype with an in-browser mock API for end-to-end litigation recovery coordination. It gives a manager, executor, or approver one workspace for workflow instances, a queue/kanban view, a SuperAgent conversation, process supervision cards, and an H5 task guide.

The current product is an in-memory, local-first workflow demonstrator. It is not a production persistence layer, identity system, or general workflow platform.

## Design Principles

- Start with the simplest obviously-correct implementation.
- After each change, ask whether it can be fewer lines and whether the abstraction earns its cost.
- Three repeated lines are acceptable when they are clearer than premature abstraction.
- Implement the current requirement only; do not build speculative extension points.
- Let layout and hierarchy explain the page; do not compensate for weak layout with helper labels.
- Every decision should improve UX, DX, and AX without breaking existing behavior.
- Complex work follows Trellis planning and confirmation before code changes. See [`AGENTS.md`](./AGENTS.md) and [`.trellis/workflow.md`](./.trellis/workflow.md).

## Runtime Shape

```text
Browser
  └─ React app (src/)
      ├─ workspace / kanban / supervision / H5 / legal-cockpit views
      ├─ local UI state and fetch coordination
      └─ apiFetchJson (src/utils/apiClient.ts)
              │ in-process dispatch (no HTTP)
              ▼
          Browser mock API (src/mock/api.ts)
              ├─ route validation and response shaping
              ├─ workflow transition orchestration (src/mock/engine.ts)
              ├─ deterministic SuperAgent mock (src/mock/agent.ts)
              └─ in-memory store (src/mock/store.ts)
                    └─ workflow/domain types (src/types/workflow.ts)
```

Vite serves the client during development and builds the browser bundle. There is no Node/Express runtime: every `/api/*` request is dispatched in-browser to the mock API layer, so the whole app runs in the browser.

Bundle policy: the workspace shell, its timeline pane, and the external-system panel stay in the main chunk so the default view paints without a loading gap. Views that mount later or only on demand — `KanbanView` (recharts), the chat pane (`SuperAgentWorkspace` / `DraftGuideWorkspace`), `SupervisionCenterView`, `H5TaskGuide` — are `lazy()` + `Suspense` imports in [`src/App.tsx`](./src/App.tsx). Keep every emitted chunk under the 500 kB warning threshold; if a new view pulls in a large dependency, split it the same way.

The chat pane is conversation-first and shared: a case has one conversation, and everyone who touches the case (approver, manager, executor, 法脉 AI) speaks in it, each message attributed to its author. Switching demo identity changes who `我` is and which actions are available, never the history; the whole thread is also the agent's context. The action card hangs off the newest AI turn and only when that turn was addressed to the current identity (the manager's console card stays open, since supervision is not a turn). When a delivery or transition receipt moves the workflow into a station that needs the current identity, the card appears as a trailing card after the thread and the chat scrolls it into view; it must not depend on a new AI message. Once answered it collapses into the receipt turn, and the next turn (addressed to the next person) carries the card. An approver may pre-review an approval station before it reaches her: the opinion is stored on the station (`StepPreReview`) and posted into the shared thread, and it never changes the station's status — 预审 is reading ahead, not approving. Do not pin a standalone flow board or action card above/below the conversation, do not put an in-card 调度/执行/审批 switcher back, and do not add caption strips (承接/当前/下一站 rows) to explain the flow — the messages and the timeline must say it themselves.

The timeline is shared context, not a per-role sub-graph: every identity sees the same ten stations and the same connectors, and role differences only appear as `（我）` on owned stations and a `待我审` hint on stations waiting for that role's approval. Role filtering belongs to queue counts and personal work lists, never to the map itself. It uses a stable-summary interaction: branch cards are bounded to `50–70px` and carry only the branch id (`A 线`/`B 线`), station index, title, status, assignee, and node type. Clicking a station opens the single `节点详情` panel below the map, which owns the branch name, timestamps, dwell vs. expected hours, pause reason, AI/human/output/receipt copy, attachments, and the two actions (`打开外部系统`, `问 AI`). Do not put variable-length operational copy back into the branch cards, or the SVG route and connector labels get visually obscured again.

## Frontend Boundaries

- [`src/App.tsx`](./src/App.tsx) owns top-level view selection, selected workflow state, API loading, and cross-view coordination.
- [`src/components/`](./src/components/) contains view-level and reusable UI components. Components receive typed props and should not reach into the mock store.
- [`src/components/LegalCockpitView.tsx`](./src/components/LegalCockpitView.tsx) owns the legal cockpit: seven tabs, the contract-intake decision drawer, and the CSV ledger export. Its data comes from [`src/mock/legal.ts`](./src/mock/legal.ts) through `GET /api/legal/overview`; it never mutates the workflow store directly.
- [`src/hooks/`](./src/hooks/) contains focused UI hooks such as virtual-window behavior.
- [`src/utils/`](./src/utils/) contains browser-side helpers such as API fetching, attachment parsing, and role scoping.
- Chat attachments are a pure frontend pipeline: [`src/utils/chatAttachments.ts`](./src/utils/chatAttachments.ts) classifies formats, extracts filenames mentioned in message text, parses delimited tables, and builds context-derived structured previews; [`src/components/AttachmentBits.tsx`](./src/components/AttachmentBits.tsx) renders the format tags, type icons, inline mentions, and the conversation file summary; [`src/components/AttachmentPreviewModal.tsx`](./src/components/AttachmentPreviewModal.tsx) picks the preview branch (image, PDF iframe, table, plain text, structured, legacy summary). No new dependency and no real Office parsing: when an uploaded file has no body, the preview is labeled as generated from the workflow context rather than the original file. Chat uploads accept up to 25 MB per file; binaries over 3.5 MB keep their name, type, size, and PDF header metadata but not a base64 body, so evidence bundles still appear as chips without freezing the composer.
- [`src/types/workflow.ts`](./src/types/workflow.ts) is the shared frontend/mock contract. Add or change types there before wiring a new API shape.
- [`src/index.css`](./src/index.css) contains the global visual language and animation utilities. Prefer existing Tailwind utilities and established CSS tokens before adding new global rules.

Frontend data flow is intentionally straightforward: fetch overview/detail/query data, keep it in React state, render the active view, and refetch the affected overview/detail after a mutation. Avoid introducing a global state library for local workflow state.

## Mock API Boundaries

- [`src/utils/apiClient.ts`](./src/utils/apiClient.ts) is the single entry point (`apiFetchJson`) and dispatches every `/api/*` call in-browser to the mock API layer. No HTTP request leaves the app.
- [`src/mock/api.ts`](./src/mock/api.ts) defines the route handlers: request normalization, validation, error messages, and orchestration of store/engine/agent operations.
- [`src/mock/store.ts`](./src/mock/store.ts) owns the in-memory workflow fixtures, chat/group histories, summaries, and query operations. It is the source of mutable runtime state.
- [`src/mock/engine.ts`](./src/mock/engine.ts) owns workflow transition rules and engine-state derivation. Handlers should call it rather than duplicating transition logic.
- [`src/mock/agent.ts`](./src/mock/agent.ts) owns deterministic SuperAgent and draft-intake behavior. There is no model provider; responses are derived from keywords and document metadata.

## Demo Session and Roles

There is no authentication. The logged-in user is a demo identity chosen in the header, stored in `localStorage` (`flowpulse_demo_role`) and resolved through `getCurrentUser()` / `getCurrentRole()` in [`src/mock/store.ts`](./src/mock/store.ts). Three users map to the three roles: 林知远 (manager), 顾明远 (executor), 陈岚 (approver).

- Role switching goes through `POST /api/session/switch-role`, which returns `{ role, currentUser, recommendedWorkflowId, overview }`. The UI must not switch roles locally, because store projections and permissions depend on the active role.
- Route handlers authorize against `getCurrentRole()`, never against a role sent in the request body. `src/mock/api.ts` keeps the permission matrix (`ENGINE_ACTION_ROLES`); step completion is executor-only and approvals are approver-only. Approval authority follows the role, not `ownerUserId`: the approver node on a submitted executor step is still approved by the approver, so do not gate `approve-next` on the executor's ownership.
- Node ownership is data, not identity: `WorkflowStep.ownerUserId` drives `isMyStep`, recomputed by `applyStepOwnership()` on init, role switch, and reset. Steps without `ownerUserId` belong to no human role. Do not hardcode "（我）" in fixtures — the timeline appends it from `isMyStep`.
- Reads are projected by role: `isWorkflowVisibleFor()` / `visibleWorkflows()` scope overview counts, `queryWorkflows`, `getWorkflowDetail`, and `getRecommendedWorkflowId`. Managers see everything; executors see workflows with an unfinished own step; approvers see workflows with an unfinished approver-visible step, where an approver-visible step is the approver's own step, a step in `awaiting_approval`, or an approver station (`isApproverStation`). Keep read projections in the store so new views cannot bypass them. Each agent group lists at most five cases in the sidebar, in fixture order, so the curated cases and the To-Be cases stay visible without pagination.
- `GET /api/overview` carries `recommendedWorkflowId` for the active role. `loadInitialWorkspace()` in `src/App.tsx` tries the `?wf` deep link first and falls back to that id when the case is gone (instances created at runtime live only in memory) or invisible to the current role, then rewrites the `wf` query parameter so a refresh does not repeat the failed lookup.

## Simulation (推演)

推演 is a manager rehearsal tool, not an actor: it only advances stations whose `nodeType` is `AI`, and it parks at the first unfinished station that needs a human (`HUMAN` or `AI_HUMAN`). It never completes someone's delivery or approval, so progress past a human gate comes from that person acting in the role. `simulateWorkflowStep` clamps both `next` and `jump` to that gate, returns `parkedAtHuman`, and the chat pane disables 单步/推演/jump past the gate with a title naming who is blocking.

推演 results stay out of the conversation: the route no longer appends a chat message, because a rehearsal is not something a person said in the shared case thread. Results live in the timeline plus `workflow.autoReminderLog`.

Current API groups:

- Session: `POST /api/session/switch-role`
- Read: `GET /api/overview`, `GET /api/workflows/query`, `GET /api/workflows/:id`
- Workspace setup: `POST /api/workflows/reset`, `POST /api/workflows/create-instance`
- Agent/intake: `POST /api/attachments/classify-groups`, `POST /api/workflows/draft-chat`, `POST /api/workflows/:id/chat`
- Queue/actions: `POST /api/workflows/batch-action`, `POST /api/workflows/:id/complete-step`, `POST /api/workflows/:id/approve-next`
- Engine/supervision: `POST /api/workflows/:id/engine-transition`, `POST /api/workflows/:id/simulate-step`, `POST /api/workflows/:id/supervise`

## To-Be Litigation Fixtures

[`src/mock/litigationTobe.ts`](./src/mock/litigationTobe.ts) seeds three cases that follow the redesigned litigation blueprint (stations 001–032, four passive entry points, contract and litigation timelines):

- `wf-1201` — full chain from 001 发起诉讼申请 to 022 阶段更新, parked at 009 微信群提用印/借阅需求. Its fork splits into A 线 回款领款 (015 → 020) and B 线 强制执行 (021 → 023), then merges at 024.
- `wf-1202` — enforcement tail: 回款 completed at 34%, parked at 021 申请强制执行, forked into 领款 / 终本 and merged at 024.
- `wf-1203` — store branch 026–032, executed by 门店商务 (李昶) while headquarters observes.

Blueprint station numbers live in `stageTag` (`009 · …`), never in `title`, so the timeline shows one identifier per station. A branch lane may carry several stations: `lane` groups them and the timeline stacks each lane into a single column, while a lane with one station still renders as the original two-branch shape. Stations held by people outside the demo identities (法院, 律所, 出纳, 门店商务) carry no `ownerUserId`, so no demo user is credited for them and the seeded conversation reports the station as handled by that external persona instead of asking as 我.

## Legal Cockpit (法务驾驶舱)

One sidebar entry, `法务驾驶舱` (`data-nav="legal"`, deep link `?view=legal`), is the headquarters-legal decision surface. It is not a second case list: opening a case hands control back to the workbench through `onOpenCase`, so triage and trial work stay in one place.

- Tabs: 总览 / 合同准入 / 案件 / 回款 / 风险 / 律所与费用 / 复盘, each with `data-tab` and shared time/scope filters.
- Contract intake is scoped to litigation-relevant contracts only (overdue, disputed, or already in pre-suit assessment). Forced-suit rules: limitation period ≤ 90 days, overdue ≥ 730 days, security lost, or counterparty deterioration. A forced item cannot be deferred; the director either approves suit or files a documented exception.
- Decisions persist to `localStorage` under `flowpulse_legal_v1` (action, actor, timestamp, note). Fixtures are the source of everything else. `resetLegalState()` restores the seeded decisions when demo data is reset.
- Approving a contract appends a case through the seven-station blueprint (`buildIntakeBlueprint`), so a new case appears in the workbench queue and in the 案件 tab. Created cases are not re-projected into the intake queue.
- 律所与费用 covers open engagements only (archived and closed cases are excluded, matching the 在办 count) and flags budget overruns and law-firm concentration > 50%. 复盘 covers closed cases, failure reasons, and clause fixes ranked by impacted amount. The ledger export is a UTF-8-BOM CSV built from contract decisions plus case decisions; no second copy of the data is stored.
- Charts are CSS/SVG only; do not add a charting dependency for this view. Keep rows 28–32px, numbers right-aligned with `tabular-nums`.

## Domain Model

A `WorkflowItem` contains the case identity, stage, SLA state, SuperAgent metadata, ordered `WorkflowStep[]`, optional graph edges, metrics, anomaly state, H5 field schema, uploaded files, and reminder history.

A `WorkflowStep` is the unit of execution. It can be human, AI, or AI-human; can be serial or part of a fork/branch/merge; and carries status, assignee, output, timing, attachments, and optional external-system action metadata.

The engine derives aggregate `EngineState` from step statuses. Step transitions are the source of truth; route handlers must not invent conflicting aggregate state. The store remains mutable because this is a local prototype and reset is an explicit user-facing operation.

Demo state is persisted to `localStorage` (`flowpulse_demo_state`, versioned by `DEMO_STATE_VERSION`): only workflows marked in `touchedWorkflowIds` plus all chat/group histories are written after each mutating request. On load, saved workflows replace fixtures by id and newly created instances are prepended; `applyStepOwnership()` then re-derives `isMyStep` for the active role. `重置数据` clears the key and rewrites fixtures. Bump `DEMO_STATE_VERSION` whenever fixture shape changes, and add a migration when prior saves should be retained. The v2-to-v3 migration replaces redundant generated attachment copy in chat history and writes back once on load without resetting workflows or group conversations. Chat attachment `dataUrl` payloads are stripped before writing, so a multi-megabyte upload cannot exceed the `localStorage` quota and drop the newest messages; reload keeps the attachment name, type, size, and text snippet as a chip.

## AI Capability and Replacement Plan

There is no model provider. [`src/mock/agent.ts`](./src/mock/agent.ts) answers SuperAgent and draft-intake turns deterministically from keywords, attachment metadata, and workflow state, so the demo runs offline and every test is reproducible. `src/mock/store.ts` holds persona and role copy; nothing calls a network API.

The repository used to carry Google AI Studio scaffolding — an AI Studio banner and `GEMINI_API_KEY` setup step in `README.md`, `metadata.json` declaring `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`, and 23 MB of unused images in `public/assets/aistudio/`. That scaffolding was removed because no application code ever called Gemini. Gemini strings that remain under `.claude/` and `.cursor/` are Trellis platform-compatibility maps, not runtime dependencies.

If a hosted model becomes an approved requirement, keep the seam provider-neutral:

1. Add a typed port (for example `src/utils/chatModel.ts`) that takes messages and returns the existing reply shape; the mock adapter implements the same port.
2. Implement one adapter against an OpenAI-compatible chat-completions endpoint, configured by `VITE_LLM_BASE_URL` / `VITE_LLM_API_KEY` and disabled by default. Do not ship a provider SDK for a single fetch call.
3. Keep the deterministic adapter as the default and fall back to it on missing configuration or request failure, so the demo never hard-fails and tests stay offline.
4. Document key handling in this file before wiring it: browser-exposed keys are demo-only; a production deployment needs a server-side proxy, which turns this prototype into a different architecture and must be a separate decision.
5. Do not reintroduce Gemini/AI Studio entry points, `metadata.json`, or unused generated assets.

## External Systems and Safety

External actions are represented as typed metadata and links. In the browser mock, supervision and approval cards are generated locally and marked as simulated; no real webhook delivery or network side effects are performed. Do not turn these simulated actions into real network calls.

The embedded external-system panel ([`src/components/ExternalSystemPanel.tsx`](./src/components/ExternalSystemPanel.tsx)) loads third-party pages in an iframe. It only accepts https URLs whose hostname is in `ALLOWED_EXTERNAL_HOSTS`, shows an inline error for anything else, falls back to `about:blank`, and renders the frame with `sandbox` plus `referrerPolicy="no-referrer"`. Add a host to the allowlist rather than loosening the check. A browser engine (Electron `<webview>` / remote browser streaming) was considered and rejected: it would change the pure-frontend prototype into a desktop or server-backed app.

Remote calls (a future model adapter, or any real webhook) are failure-prone. Return a user-readable error, preserve existing state where possible, fall back to the deterministic mock where one exists, and use the established HTTP status conventions rather than leaking implementation details.

## Change Guide

1. Clarify the current user-visible behavior and acceptance criteria.
2. For complex work, create the Trellis planning artifacts and wait for confirmation before implementation.
3. Read the relevant frontend/backend spec files before editing that layer.
4. Reuse the existing type, component, utility, store, or engine boundary when it fits.
5. Keep the smallest correct change; do not introduce speculative abstractions or persistence.
6. Validate with `npm run lint`, `npm run build`, and `npm test` when application code changes. `npm test` covers projection tests under `src/mock/*.test.ts` plus mounted-UI tests under `src/test/`.
7. If a boundary or durable decision changes, update this document in the same change. If a rule for agents changes, update `AGENTS.md`; if setup or structure changes, update `README.md`. The file that owns each kind of knowledge is listed in [`README.md`](./README.md#where-knowledge-lives) and [`AGENTS.md`](./AGENTS.md#documentation-and-convention-files).

## Non-Goals

- No database or durable server-side persistence is currently defined. `localStorage` holds demo-only state and is not a data contract.
- No generalized workflow DSL or plugin architecture is currently defined.
- No production authentication/authorization model is currently defined. The demo role session is a presentation device, not a security boundary; its permission checks only guard against inconsistent demo flows.
- No model provider is used at all; SuperAgent and draft-intake behavior are deterministic in-browser mocks. No AI Studio/Gemini entry point, metadata, or asset remains in the product.
- The legal cockpit is a decision surface, not a case editor: it reads projections and writes decisions, and sends users to the workbench to work a case.
- No `群督办` sidebar entry: the supervision page is still reachable from the kanban quick action and `?view=supervision`, so it is a route, not a first-class navigation item.
