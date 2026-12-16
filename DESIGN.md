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
- [`src/components/LegalCockpitView.tsx`](./src/components/LegalCockpitView.tsx) and [`src/components/legal/`](./src/components/legal/) own the legal cockpit: seven tabs, the portaled contract-intake decision drawer, case-decision confirmation modal, and CSV ledger export. Its data comes from [`src/mock/legal.ts`](./src/mock/legal.ts) through `GET /api/legal/overview` and writes decisions/clause-fix transitions through `/api/legal/*`; it never mutates the workflow store directly.
- [`src/hooks/`](./src/hooks/) contains focused UI hooks: `useVirtualWindow` (list virtualization), `useTheme` (palette & dark mode), and `usePopoverPresence` (`open` → `closing` → unmount delayed exit lifecycle).
- [`src/utils/`](./src/utils/) contains browser-side helpers such as API fetching (`apiClient.ts`), attachment parsing (`chatAttachments.ts`), role scoping (`roleScope.ts`), and rich-text/WYSIWYG formatting (`richTextEditor.ts`, `wysiwygEditor.ts`).
- Chat attachments are a pure frontend pipeline: [`src/utils/chatAttachments.ts`](./src/utils/chatAttachments.ts) classifies formats, extracts filenames mentioned in message text, parses delimited tables, and builds context-derived structured previews; [`src/components/AttachmentBits.tsx`](./src/components/AttachmentBits.tsx) renders the format tags, type icons, inline mentions, and the conversation file summary; [`src/components/AttachmentPreviewModal.tsx`](./src/components/AttachmentPreviewModal.tsx) picks the preview branch (image, PDF iframe, table, plain text, structured, legacy summary). No new dependency and no real Office parsing: when an uploaded file has no body, the preview is labeled as generated from the workflow context rather than the original file. Chat uploads accept up to 25 MB per file; binaries over 3.5 MB keep their name, type, size, and PDF header metadata but not a base64 body, so evidence bundles still appear as chips without freezing the composer.
- [`src/types/workflow.ts`](./src/types/workflow.ts) is the shared frontend/mock contract. Add or change types there before wiring a new API shape.
- [`src/index.css`](./src/index.css) contains the global visual language, silky hover textures (`.sidebar-queue-item`, `.silky-hover-card`, `.gantt-trace-*`), tactile SVG icon animations (`.icon-anim-*`), and overlay/popover motion utilities. Prefer existing Tailwind utilities and established CSS tokens before adding new global rules.
- [`src/components/OverlayScrollArea.tsx`](./src/components/OverlayScrollArea.tsx) provides the unified custom overlay capsule scrollbar across Left-2, Left-3, Right-1, Kanban, Log Drawer, and ChatComposer (with `.scrollbar-light` fallback for native/portaled scrollables). [`src/components/ErrorBoundary.tsx`](./src/components/ErrorBoundary.tsx) guards top-level runtime rendering.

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
- Legal cockpit: `GET /api/legal/overview`, `POST /api/legal/intake-decision`, `POST /api/legal/case-decision`, `POST /api/legal/clause-fix`

## To-Be Litigation Fixtures & Triage Rules

[`src/mock/litigationTobe.ts`](./src/mock/litigationTobe.ts) seeds four cases aligned with the latest litigation blueprint (`001–032`, `R0–R7`, `6000` threshold triage, `013` subpoena attachment, and dual post-judgment timelines):

- `wf-1201` — entry-1 (`自行催收无果`) ≥ `¥6,000` full chain from `001` through `002` store-manager approval, `003` auto-assignment, `007/008` R1 supplement loop, parked at `009` seal/borrow request, continuing through `013` subpoena attachment and `014` fork (lane 0 recovery `015–020` / lane 1 enforcement `021–023`) to `024/025`.
- `wf-1209` — entry-1 `< ¥6,000` (`¥4,800` merged deducted arrears) intercepted by `6000` triage (`evaluateLitigationTriage`) and parked at `法务专员加签复核`; rejecting at `002` or `<6000` legal add-sign triggers `void_application` (voids the current application without redirecting to store track).
- `wf-1202` — enforcement tail: recovery completed at 34%, parked at `021 申请强制执行` (20-day post-judgment rule, submitted by counsel in the court mini-program), forked into `020` recovery / `023` termination (`终本`) and merged at `024/025`.
- `wf-1203` — store branch `026–032`, executed by `门店商务` (`李昶`) while headquarters observes.

Blueprint station numbers live in `stageTag` (`009 · …`), never in `title`, so the timeline shows one identifier per station. [`src/mock/engine.ts`](./src/mock/engine.ts) exposes `evaluateLitigationTriage` (`entry_1_manual` vs `entry_2_auto_910d`, summing merged contract deducted arrears against `¥6,000`) and `evaluatePostJudgmentChain` (20-day judgment execution vs mediation repayment date + 3-day buffer with repayment/zero-arrears truncation), and inserts the `<6000` legal add-sign step dynamically if `002` approves a `<6000` entry-1 legal case. Stations held by people outside the demo identities (`法院`, `律所`, `出纳`, `门店商务`) carry no `ownerUserId`, so no demo user is credited for them and the seeded conversation reports the station as handled by that external persona instead of asking as `我`.

## Legal Cockpit (法务驾驶舱)

One sidebar entry, `法务驾驶舱` (`data-nav="legal"`, deep link `?view=legal`), is the headquarters-legal decision surface. It is not a second case list: opening a case hands control back to the workbench through `onOpenCase`, so triage and trial work stay in one place.

- Tabs: 总览 / 合同准入 / 案件 / 回款 / 风险 / 律所与费用 / 复盘, each with `data-tab` and shared time/scope filters. The 4-card KPI strip (`KpiStrip`) lives inside 总览 only so secondary operational tabs keep their top tables and charts above the fold without a redundant shell header.
- Contract intake is scoped to litigation-relevant contracts only (overdue, disputed, or already in pre-suit assessment). Forced-suit rules: limitation period ≤ 90 days, overdue ≥ 730 days, security lost, or counterparty deterioration. A forced item cannot be deferred; the director either approves suit or files a documented exception.
- Decisions and clause-fix revisions persist to `localStorage` under `flowpulse_legal_v1` (action, actor, timestamp, note; clause-fix status `待修订` → `修订中` → `已修订` via `POST /api/legal/clause-fix`). Fixtures are the source of everything else. `resetLegalState()` restores the seeded decisions when demo data is reset.
- Approving a contract appends a case through the seven-station blueprint (`buildIntakeBlueprint`), so a new case appears in the workbench queue and in the 案件 tab. Created cases are not re-projected into the intake queue.
- Case decisions (`settlement`, `fee`, `write_off`) open a portaled confirmation modal (`CaseDecisionModal`) requiring explicit rejection rationale, while `DecisionDrawer` and `CaseDecisionModal` portal to `document.body` (`z-[9990]`) so `animate-panel-enter` transforms never clip fixed overlays.
- 律所与费用 covers open engagements only (archived and closed cases are excluded, matching the 在办 count), flags budget overruns and law-firm concentration > 50%, and projects the `003` regional four-dimension scoring model (`evaluateFirmFourDimScore`: 负荷 = 积压60%+份额40%, 产出 = 回款70%+结清30% with `口径降级` fallback, 效率 = 分配/立案/结案中位反向 with weight normalization when sample < 30, 风险 = 超期50%+终本50%, 效果 = 产出×0.5 + 效率×0.3 + 风险×0.2) into the load-vs-effect quadrant matrix (`核心主力` / `高负荷低效` / `高效空闲` / `低效待观察`). 总览 also surfaces `LEGAL_CALIBER_RULES` (`已定` / `待确认`). 复盘 covers closed cases, failure reasons, and interactive clause fixes ranked by impacted amount. The ledger export is a UTF-8-BOM CSV built from contract decisions plus case decisions; no second copy of the data is stored.
- Charts are CSS/SVG only using `--t-*` tokens; do not add a charting dependency for this view. Keep rows 28–32px, numbers/codes/dates in `font-mono tabular-nums`, and table filters using custom `role="combobox"` controls.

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

## Visual & Interaction Design System (Workbench & Kanban)

This section codifies the visual tokens, spatial shell, component patterns, and interaction choreography established by the completed **工作台 (`SuperAgentWorkspace` / `App`)** and **状态看板 (`KanbanView`)**. All subsequent pages (including `法务驾驶舱`, `群督办`, `H5`, and new operational views) must reuse these patterns rather than inventing ad-hoc palettes, spacing, or control styles.

### 1. Aesthetic Direction & Anti-Slop Rules

- **Linear Workstation + Editorial Paper**: Crisp `1px` hairline borders (`--t-border`), four-step neutral elevation (`shell` → `subtle` → `surface` → `elevated`), restrained saturation, and high information density without visual clutter.
- **No Unbounded Hardcoded Colors**: All surfaces, borders, text, CTAs, and status semantics must reference `--t-*` CSS variables / Tailwind `t-*` utilities (`bg-t-surface`, `text-t-text`, `border-t-border`, etc.). The sole intentional channel exception is WeChat / H5 integration (`#07C160` / `#06AD56` / `#ECFDF5` / `dark:bg-[#10B981]/15`), reserved strictly for `微信群` / `微信群卡片` entry points.
- **Tinted Surfaces via `color-mix()`**: When soft translucent status tints are needed (such as active sidebar selection or risk banners), compute them from tokens (`color-mix(in srgb, var(--t-danger) 6.5%, var(--t-surface))`) so every theme palette and dark mode stays harmonious.
- **Anti-Clutter**: Keep resting rows and cards clean; reveal secondary actions (such as Kanban card quick actions or column select-all) on hover/focus with gradient scrims rather than crowding resting cards.

### 2. Multi-Palette & Dark Mode Token System

Defined in [`src/index.css`](./src/index.css) (`@theme inline`) and managed by [`src/hooks/useTheme.ts`](./src/hooks/useTheme.ts). Persistence uses `localStorage` keys `flowpulse_palette` and `flowpulse_theme`.

- **Supported Palettes**:
  - `indigo` (`极简曜靛`, default in [`index.html`](./index.html) & `DEFAULT_PALETTE`) — slate/indigo workstation contrast (`#F6F7FA` shell, `#1E1B4B` → `#4F46E5` CTA/accent in light; neutral obsidian `#101012` → `#1B1B1E` surfaces, `#32333B` graphite CTA, and restrained `#7D88F4` accent in dark).
  - `stone` (`暖石纸墨`, CSS fallback `:root`) — warm stone paper (`#F7F6F3` shell, `#1C1917` CTA, `#B85322` terracotta accent in light; warm charcoal `#111110` → `#1B1B19` surfaces, `#35322F` CTA, `#DE8659` accent in dark).
  - `teal` (`松烟青黛`) — Nordic slate & petrol teal (`#F2F5F4` shell, `#0F3D3E` CTA, `#0D9488` accent in light; neutral pine-charcoal `#101212` → `#1A1D1D` surfaces, `#2E3535` CTA, `#2EC4B1` accent in dark).
  - `swiss` (`瑞士银灰与信号朱砂`) — neutral monochrome (`#F4F4F5` shell, `#09090B` CTA, `#D93829` vermilion accent in light; zinc charcoal `#0F0F10` → `#19191B` surfaces, `#333338` CTA, `#E85D4E` accent in dark).
  - `plum` (`暮紫沉香`) — muted plum (`#F6F3F7` shell, `#4A154B` CTA, `#7E22CE` accent in light; ash-obsidian `#111012` → `#1B1A1D` surfaces, `#343139` CTA, `#BE8FEF` accent in dark).
  - **Dark Mode Neutrality Rule**: Across all five palettes, dark surfaces (`--t-shell`, `--t-subtle`, `--t-surface`, `--t-elevated`), borders, muted grays, and primary `--t-cta` surfaces stay neutral charcoal/graphite (`< 5%` saturation, with `dark:ring-1 dark:ring-white/[0.08..0.12]` edge definition), reserving `--t-accent` strictly for small focal indicators, links, focus states, and chart/timeline lines rather than washing backgrounds or user bubbles in saturated primary color.
- **Semantic Token Roles**:
  - **Surfaces**: `bg-t-shell` (app chrome, rails, top bars), `bg-t-subtle` (scroll canvas behind cards/messages), `bg-t-surface` (cards, active tabs, tables, popovers), `bg-t-elevated` (recessed tracks, segmented wells, hover fills), `bg-t-input` (form fields).
  - **Borders**: `border-t-border` (`1px` structural hairline), `border-t-border-strong` (interactive controls, inputs, floating popovers).
  - **Typography Ink**: `text-t-text` (headings/titles), `text-t-text-2` (body/labels), `text-t-text-3` (tertiary icons), `text-t-muted` (timestamps, placeholders, secondary counters).
  - **Actions & Status**: `t-cta` / `t-cta-hover` (primary commits & user bubbles), `t-accent` / `t-accent-soft` / `t-accent-border` (selection, active links, in-flight indicators), `t-danger*` (blocked/overdue/reject), `t-warn*` (awaiting approval/stalled/warning), `t-ok*` (completed/healthy).

### 3. Typography & Numeric Discipline

- **Font Stacks** (`index.html` + `src/index.css`):
  - Display (`h1`, `h2`, `h3`, `.font-display`): `'Plus Jakarta Sans', 'PingFang SC', 'Microsoft YaHei', sans-serif` with `text-wrap: balance`.
  - Body (`body`): `'DM Sans', 'PingFang SC', 'Microsoft YaHei', sans-serif`.
  - Monospace (`.font-mono`, `.tabular-nums`): `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace` with `font-variant-numeric: tabular-nums`.
- **Type Scale**:
  - **KPI Hero Metrics**: `18px–21px` `font-bold font-mono tabular-nums leading-none` (e.g., Kanban `240°` gauge `18px`, 3-col KPI `21px`, Legal Cockpit `19px`).
  - **View / Header Titles**: `14px` `font-semibold` (`SuperAgentWorkspace` `h1`) or `13px` `font-display font-bold` (`擎天智流` chrome title).
  - **Card Titles & Chat Prose**: `13px` (`text-[13px]`), `font-semibold leading-[1.42]` on Kanban cards (`line-clamp-2`), `leading-relaxed` in chat bubbles.
  - **Controls, Tabs & Table Cells**: `12px` (`text-xs`) with `font-medium` (inactive/secondary) or `font-semibold` (active/primary).
  - **Telemetry, Badges, Codes & Metadata**: `10px–11.5px` (`text-[11px]`, `text-[10.5px]`, `text-[10px]`). Always apply `font-mono tabular-nums` to case codes (`CASE-2026-0918`), station tags (`第 6 站`, `#06`), SLA deltas (`+36h`), counts, and timestamps.

### 4. Spatial Shell & Page Chrome

1. **Primary Icon Rail (Left-1, `src/App.tsx`)**: Fixed `lg:w-[54px]` (`bg-t-shell`, horizontal bar below `lg`). Top `h-11` [`BrandLockup`](./src/components/BrandLockup.tsx) mark aligns with all view headers; nav buttons are `w-9 h-9 rounded-xl` with `w-[18px] h-[18px]` icons — unselected items render linear stroke icons (`text-t-text-3 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-t-text`), while the active item preserves the crisp `bg-t-surface dark:bg-t-elevated shadow-[0_1px_2px_rgba(15,23,42,0.08)] dark:ring-1 dark:ring-white/[0.12]` box and switches only the glyph to a deeper solid **面性** SVG icon matched to the exact `24×24` optical bounding box of its `strokeWidth=2` Lucide counterpart (`text-t-cta dark:text-t-text`, or `#06AD56` / `#10B981` for `微信群`) — plus `bg-t-cta text-white` hover tooltips. Bottom utilities (Palette Preview — likewise solid-icon `bg-t-surface dark:bg-t-elevated` when open, Light/Dark toggle, Reset) share the same neutral `hover:bg-black/[0.05] dark:hover:bg-white/[0.07] hover:text-t-text` hover state without switching to accent color, followed by Avatar + `role="dialog"` identity popover (`usePopoverPresence` + `lg:origin-bottom-left` spring card, interactive `待我处理`/`我的流程` filter tiles, and sliding segmented role switcher).
2. **Workbench Queue Drawer (Left-2, optional)**: `lg:w-[244px]` collapsible rail (`h-11 bg-t-shell` header + `bg-t-subtle lg:rounded-tl-2xl border-t border-l border-t-border` body) with `bg-t-elevated rounded-xl` search box, underline tabs (`2px` bottom bar), `OverlayScrollArea`, and Agent-grouped items (`h-[18px] px-1.5 rounded-[4px] text-[10px]` stage badge; selected rows use neutral `dark:bg-t-elevated` in dark mode). In `全部` view, instances group under collapsible Agent headers; in `阻塞` or search view, results flatten by urgency, and matched search substrings highlight strictly via text color (`<mark className="bg-transparent text-t-accent font-semibold">`, no background fill).
3. **Workbench Split Workspace (`Left-3` + `Right-1`)**:
   - Both columns use `h-11 bg-t-shell` top strips (`Left-3`: Agent avatar + case code + staggered `.avatar-stack-slot` member stack + compact `data-role-tab` menu + `推演 | 日志 | 督办` or `AI 研判` header controls; `Right-1`: progressive-shrinking horizontal tab strip with edge fade, hover `×` close on tabs, `流程地铁图`, `群组设置` [`GroupSettingsPanel`], `WorkflowGanttPanel`, `ExternalSystemPanel`, `RightWebPanel` custom/recommended site tabs, plus `+ / ... / maximize / collapse` `.icon-anim-*` buttons).
   - Split divider is a continuous `1px` hairline (`role="separator"`, `60%` default clamped `30%–75%`, double-click/`0` resets).
   - Inner workspaces (`SuperAgentWorkspace` & `DraftGuideWorkspace`) rest on `bg-t-subtle border-t border-t-border`.
4. **Full-Width Sub-Views (`Kanban`, `Legal Cockpit`, `Supervision`, `H5`)**:
   - Shared `h-11 bg-t-shell` header with a raised browser-tab breadcrumb (`-mb-[1px] h-[38px] px-3.5 rounded-t-xl border-t border-x border-t-border bg-t-surface` + `w-2 h-2 rounded-full bg-t-accent`) overlapping the top border of the main `bg-t-surface lg:rounded-tl-2xl border-t border-l border-t-border` canvas.
   - Use `max-w-[1080px]` centered reading measure inside scrollable chat streams; use full-bleed `px-6` grids for analytical boards and tables.

### 5. Core Component & Pattern Standards

- **Header & Toolbar Controls**:
  - **Segmented Groups & Sliding Thumb**: `p-0.5 bg-t-elevated border border-t-border rounded-lg` with `bg-t-surface text-t-text shadow-xs` active pills (Kanban chart mode, stage filter, board/table toggle), `h-7 rounded-lg border border-t-border-strong/75 bg-t-surface p-0.5` with `h-3 w-px bg-t-border/75` dividers (Workbench `推演 | 日志 | 督办`), or an animated sliding indicator (`translate3d(idx * 100%, 0, 0)`, `200ms cubic-bezier(0.16, 1, 0.3, 1)`) in the Left-1 identity role switcher.
  - **Custom Select / Combobox (`CustomSelect` & `BoardFilterSelect`)**: Never use native `<select>` for form or filter bars. Build `role="combobox"` opening a `role="listbox"` popover (`rounded-xl bg-t-surface/96 backdrop-blur-xl border border-t-border-strong/75`) driven by `usePopoverPresence`, directional `origin-*`, outside-click/`Escape` dismissal, and arrow-key navigation.
  - **Inline Risk Banner**: Single-line clickable strip (`px-2.5 py-1 rounded-md border` tinted via `color-mix`) showing severity prefix (`阻断告警：` / `风险提示：`), concise title, and `定位节点 ↗`.
- **Card Anatomy & Action Hierarchy**:
  - **Workbench Action Cards (`SuperAgentWorkspace`)**: Header uses `flex items-center justify-between gap-2` so `● 第 X 站 · 标题` sits on the left and any external action button (`在系统办理查封` / `跳转待审批`) stays on the **exact same single top row** on the right; status badge (`待确认调度` / `待确认交付` / `待确认审批`) sits on the second row below.
  - **Button Hierarchy**:
    - Primary commit (`推进节点` / `通过` / `提交交付结果` / `提交反馈`): `bg-t-cta hover:bg-t-cta-hover text-white rounded-lg` (`h-9 px-4`).
    - Destructive (`不通过` / `确认不通过`): `border-t-danger-border text-t-danger bg-t-surface hover:bg-t-danger-soft` (`bg-t-danger text-white` for confirmation).
    - Secondary (`挂起` / `回退` / `督办` / `驳回` / `前加签` / `后加签`): `bg-t-surface border-t-border-strong text-t-text` or `text-t-accent` (`h-9 px-3`).
  - **Kanban Cards (`KanbanCard`)**: `rounded-xl p-3.5 bg-t-surface border` (`border-l-[3px] border-l-t-accent` when selected; `.blocked-card-flash` when blocked). Strict 5-row structure: (1) Checkbox + mono `code` vs SLA status, (2) 2-line title, (3) `SegmentedStepMeter` + `第 X 站 · title` + dwell hours, (4) hairline anomaly or approver row, (5) `AgentBotAvatar` + name/category with hover-revealed gradient-scrimmed action cluster (`对话` / `微信群` / `督办`).
- **Conversational, Composer, Upload & Thinking Choreography**:
  - **Three-Tier Speaker Hierarchy & Inline Anchors**: Left-3 separates **我** (right-aligned `bg-t-cta text-white rounded-2xl rounded-tr-sm`), **别人** (left-aligned circular avatar + compact neutral `bg-t-elevated border-t-border/80 rounded-2xl rounded-tl-sm`), and **Agent** (left-aligned `AgentBotAvatar` + pure white `bg-t-surface rounded-2xl rounded-tl-sm` card). Human turns keep timestamps in the top sender row (`message-header-timestamp`), highlight matching `ownerRole` turns on hover, and flip seamlessly between `我` and `别人` on role switch. [`FormattedText`](./src/components/FormattedText.tsx) parses clickable theme-highlighted `@人名` and `第 X 站` station anchors (ignoring emails) to focus Right-1 stations.
  - **User Attachments & Upload Queue**: When attachments are included, render a two-zone card (`bg-t-cta` prompt header + subtle `color-mix` gradient attachment drawer below) displaying sequential 1-by-1 upload progress (`uploading` progress bar + `排队上传 i/N...`, `queued` `排队中` overlay, `ready` state).
  - **ChatComposer (`ChatComposer`)**: Compact mode starts at `rows={2}`, auto-grows up to `152px`/`168px`, and switches to `OverlayScrollArea` scrolling thereafter; expanded mode reveals a WYSIWYG rich-text toolbar (`wysiwygEditor.ts`), link insertion popover (`usePopoverPresence`), `liquid-gooey` radial attach menu (image/file), `ThinkingOrb` stoppable thinking button (`停止思考` on hover), and `animate-composer-send-up` launch motion.
  - **Two-Stage Thinking (`AgentThinkingCard`)**: While attachments are actively uploading (`isUploadingAttachments`), the thinking card holds in `"正在接收并同步材料..."` (`等待接收 N 份`, `orbState="listening"`). Once upload settles, it transitions into sequential file reading (`"正在读取 文件名 (i/N)..."`) and cardless vertical stepper reasoning (`connecting` → `working` → `solving`).
  - **Agent Reply (`AgentReplyCard`)**: Pure white `bg-t-surface` structured card with 4 generative body blocks (`preview_link` dark diagnostic card, `metric_trend` metric + SVG sparkline, `multi_cards` horizontal material tiles, `timeline_list` 3-step schedule), meta bar (`N 份关联材料 · v1 · 思考了 X.X 秒 · 查看我的思考过程` + `定位第 X 站`), `👍 / 👎 / Share` footer with micro-bounce animations (`.animate-action-*`), and portaled dislike feedback popover.
  - **Right-1 Workspace Panels**: [`ExternalSystemPanel`](./src/components/ExternalSystemPanel.tsx) keeps one slim URL toolbar; [`RightWebPanel`](./src/components/RightWebPanel.tsx) provides recommended/custom web tabs; [`WorkflowGanttPanel`](./src/components/WorkflowGanttPanel.tsx) renders interactive duration/branch traces; [`GroupSettingsPanel`](./src/components/GroupSettingsPanel.tsx) manages case title/tagline/instruction, browser scope, and member roster.
- **Data Visualization**:
  - **Precision SVG / CSS-First Charts**: Prefer custom lightweight SVG or CSS visuals (`240°` precision arc gauge, horizontal layered bullet/variance bars with target lines, 4D quadrant bubble plot, concentric micro-donuts, `Conic` donut & `StackBar`) driven directly by `--t-*` CSS variables and `tabular-nums`. Lazy-load heavier charting libraries if ever required.
  - **Tooltips & Hover Telemetry**: Floating tooltips use `bg-t-surface/95 dark:bg-t-elevated/95 backdrop-blur-md border border-t-border-strong/85 shadow-lg rounded-xl`.

### 6. Overlays, Motion & Accessibility Contracts

- **Top-Layer Portal Rule**: Any floating popover, feedback modal, or menu anchored inside a scrollable or `overflow-hidden` container (such as `AgentReplyCard`'s dislike feedback dialog and `CustomSelect` menus) **must** render into `document.body` via `createPortal(..., document.body)` using `fixed z-[9999]`, `useLayoutEffect` viewport-clamped positioning relative to its trigger's `getBoundingClientRect()`, `scroll(capture=true)`/`resize` tracking, outside-click dismissal, and `Escape` key closing.
- **Anchored Popover Presence & Spring Motion**: Click-triggered floating cards and dropdowns (Left-1 user card, Top-1 role menu, Left-3 log drawer, Agent dislike popover, `CustomSelect`, `BoardFilterSelect`, `GroupSettingsPanel` browser filter, `ChatComposer` link popover, Right-1 corner legend) standardize on [`usePopoverPresence`](./src/hooks/usePopoverPresence.ts) (`data-popover-state="open" | "closing"`, `155ms` delayed unmount), directional `origin-*` scaling, frosted surface (`bg-t-surface/96 backdrop-blur-xl`), `animate-rail-card-enter` (`220ms cubic-bezier(0.16, 1, 0.3, 1)`, `scale(0.9 → 1.01 → 1)` + `blur(2px → 0)`), `animate-rail-card-exit` (`150ms`), and `rail-card-stagger` (`190ms` inner section settle). Keep `roleMenuOpen` `[data-role-tab]` nodes mounted in DOM with matching `scale-90 -translate-y-1 blur-[1.5px]` CSS transitions.
- **Silky Hover & Tactile Icon Choreography**:
  - **List, Row & Gantt Waterfall Hover**: Left-2 queue items (`.sidebar-queue-item`) and reusable interactive cards/rows (`.silky-hover-card`, including `WorkflowGanttPanel` interactive KPI tiles & panel header) use `250ms cubic-bezier(0.22, 1, 0.36, 1)` transitions: `color-mix(in srgb, var(--t-elevated) 72%, transparent)` background tint, `-0.5px` lift, `+2px` inner text nudge (`*-inner`), subtle elevation shadow, and `active:scale(0.988)` press compression. Gantt waterfall rows (`.gantt-trace-row`, `.gantt-trace-row-inner`, `.gantt-trace-bar`, `.gantt-rollup-seg`) keep vertical time-gridlines stable via inset hairline shadows, `+2.5px` label nudge, `scaleY(1.15)` bar lift with color-matched halo, and bidirectional master-rollup segment highlighting.
  - **Left-1, Top-1, Composer & Workbench Icon Animations**: Wrap interactive icon buttons with `.icon-anim-btn` (`240ms cubic-bezier(0.22, 1, 0.36, 1)`) plus semantic action classes on `:not(:disabled):hover` / `focus-visible`: Left-1 rail uses `.icon-anim-dashboard` (45ms staggered tiles), `.icon-anim-kanban` (55ms wave), `.icon-anim-scale` (balance rock), `.icon-anim-chat` (pop tilt), `.icon-anim-megaphone` (announce tilt), `.icon-anim-palette` (`-14deg`), `.icon-anim-theme` (`-18deg`), `.icon-anim-reset` (`-48deg`); Top-1 / header strips use `.icon-anim-panel-left-close|open` & `.icon-anim-panel-right-close|open` (`±2px` nudge), `.icon-anim-plus` (`90deg` rotate), `.icon-anim-more` (55ms staggered dot hop), `.icon-anim-maximize|minimize`, `.icon-anim-settings` (`36deg` gear tilt), and `[data-stack-hovered="true"] .avatar-stack-slot` (45ms staggered member ripple); `ChatComposer` uses `.icon-anim-composer-plus` (`90deg` closed / `45deg→135deg` open), `.icon-anim-composer-option` (image/file upward pop), `.icon-anim-composer-send` (two-path upward launch spring on enabled state), and `.icon-anim-composer-expand|collapse` (diagonal arrow split outward/inward); workbench toolbars, cards, timeline inspector, Gantt controls, and web/external panels (`SuperAgentWorkspace`, `DraftGuideWorkspace`, `VerticalMetroTimeline`, `AgentReplyCard`, `WorkflowGanttPanel`, `RightWebPanel`, `ExternalSystemPanel`) use `.icon-anim-external` (`+1.5px/-1.5px` launch), `.icon-anim-arrow-right|left` (`±2px`), `.icon-anim-close` (`90deg`), `.icon-anim-play` (`+1.4px` nudge), `.icon-anim-logs` (`-6deg`), `.icon-anim-supervise`, `.icon-anim-h5`, `.icon-anim-refresh` (`90deg`), `.icon-anim-trash` (`-10deg`), `.icon-anim-download` (`+1.5px` down), `.icon-anim-eye` (`1.15` scale), `.icon-anim-globe` (`16deg`), and `.icon-anim-chevron-up|down` (`±1.5px` Y).
- **Near-Fullscreen Preview Sheet (`AttachmentPreviewModal`)**: File and image previews portal to `document.body` (`fixed inset-0 z-[9990] bg-transparent pt-8 sm:pt-9`) as a backdrop-free, top-peeking `rounded-t-2xl bg-t-surface` sheet rather than trapping inside a column with a dark modal overlay. Multi-file navigation uses a slim (`208–224px`) single-line switcher rail, top-right `i/N` counter, floating circular left/right stage arrows (`ChevronLeft`/`ChevronRight`), and keyboard arrow shortcuts.
- **Sticky Floating Batch Dock**: Multi-select bulk actions use a centered `sticky bottom-4 z-30 rounded-2xl sm:rounded-full bg-t-surface/95 backdrop-blur-md border border-t-border-strong/85 shadow-lg` bar with selected count badge, `清除`, and pill actions.
- **Motion & Reduced Motion**: In addition to popover and icon choreography, standardize structural views on `animate-panel-enter` (`220ms cubic-bezier(0.16, 1, 0.3, 1)`), `animate-message-enter` (`240ms`), `animate-bubble-send-up` (`380ms`), `animate-composer-send-up` (`350ms`), and `AgentBotAvatar` state choreography (`hover` / `working` / `sleeping` / `paused`). Keep the global `@media (prefers-reduced-motion: reduce)` rule in [`src/index.css`](./src/index.css) effective across all new animations.
- **A11y Attributes**: New interactive views must preserve `aria-current="page|true"`, `aria-expanded`, `aria-pressed`, `role="combobox"` / `listbox` / `option`, `role="dialog"`, `role="separator"` (keyboard resizable), and `sr-only` labels on icon-only controls.

### 7. New-Page Consistency Checklist

Before shipping any new view or sub-page, verify:
1. Shell uses `h-11 bg-t-shell` chrome + raised `rounded-t-xl bg-t-surface` breadcrumb tab + `bg-t-surface` or `bg-t-subtle` content container (`lg:rounded-tl-2xl border-t border-l border-t-border`).
2. All colors reference `--t-*` / `t-*` tokens and are verified across both `light`/`dark` modes and multiple palettes (including default `indigo`).
3. All numeric metrics, codes, timestamps, durations, and counts use `font-mono tabular-nums` and right-align in tables.
4. Dropdown filters use custom `role="combobox"` popovers with `usePopoverPresence` spring transitions; scrollable-container popovers use `createPortal(..., document.body)` with `z-[9999]`.
5. Card headers keep `序号/站点 · 标题` and primary inline link on one top row (`flex items-center justify-between gap-2`), with status tags below.

## Change Guide

1. Clarify the current user-visible behavior and acceptance criteria.
2. For complex work, create the Trellis planning artifacts and wait for confirmation before implementation.
3. Read the relevant frontend/backend spec files and the [Visual & Interaction Design System](#visual--interaction-design-system-workbench--kanban) section above before editing that layer.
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
