# 纯前端 Mock 迁移方案（design）

> 目标：把当前 React + Express 项目改造成「前端 + mock 纯前端」项目——去掉 Node/Express 运行时与 Gemini 服务端依赖，前端 `pnpm dev`（Vite）即可完整跑起来，所有 API 在浏览器内存里用确定性 mock 响应，业务 UI 行为与数据契约保持不变。
> 范围：本文只做**方案**。不修改任何业务源码。实现由后续 `mock-layer` / `frontend-entry` 成员执行，并需 Lead/用户确认后才开工（项目宪法第 7 条：复杂工作先规划确认再实现）。

---

## 1. 现状与关键结论（盘点结果）

### 1.1 架构边界（来自 DESIGN.md）
- 前端 `src/`：React 组件纯 props 渲染，数据只经 `src/utils/apiClient.ts` 的 `apiFetchJson<T>()` 获取；无全局状态库；`src/types/workflow.ts` 是全项目共享类型契约（前端 + server 都 import）。
- 后端 `server/` + 根级 `server.ts`：Express 路由 + 内存 store + 流程引擎 + SuperAgent(Gemini) 调用。
- 依赖关系：`server/store.ts` 仅 import 类型 + `server/engine.ts` 的 `deriveEngineState`；`server/engine.ts` 仅 import 类型——**两者都是纯函数/纯数据，零 Node API，可直接搬进浏览器运行**。`server/agent.ts` import `@google/genai` + 读 `process.env.GEMINI_API_KEY`——**唯一真正的服务端专属依赖**。

### 1.2 前端 API 调用全盘点（唯一出口 = `apiFetchJson`）
| 端点 | 调用方（文件:行） | 请求 | 响应 |
|---|---|---|---|
| GET `/api/overview` | App.tsx:126 | — | `WorkbenchOverviewPayload` |
| GET `/api/workflows/query` | App.tsx:156,223 | query 参数 | `WorkflowQueryResponse` |
| GET `/api/workflows/:id` | App.tsx:136,300 | — | `WorkflowDetailResponse` |
| POST `/api/workflows/reset` | App.tsx:705 | — | `{ overview }` |
| POST `/api/workflows/create-instance` | App.tsx:377 | body | `{ createdId, overview, detail }` |
| POST `/api/workflows/draft-chat` | App.tsx:463 | body | `{ replyMessage, readyToLaunch, suggestedTitle?, suggestedPriority?, extractedFields? }` |
| POST `/api/workflows/:id/chat` | App.tsx:534 | body | `{ replyMessage, overview, detail }`（响应含 replyMessage） |
| POST `/api/workflows/:id/complete-step` | App.tsx:563 | body | `{ overview, detail, nextApproverName? }` |
| POST `/api/workflows/:id/approve-next` | App.tsx:579 | body | `{ overview, detail }` |
| POST `/api/workflows/:id/engine-transition` | App.tsx:604 | body | `{ message, overview, detail }` |
| POST `/api/workflows/:id/simulate-step` | App.tsx:627 | body | `{ stepIndex, totalSteps, overview, detail }` |
| POST `/api/workflows/:id/supervise` | App.tsx:663 | body | `{ cards, overview, detail }` |
| POST `/api/workflows/batch-action` | App.tsx:682 | body | `{ processedCount, overview }` |
| POST `/api/attachments/classify-groups` | AttachmentPreviewModal.tsx:164 | body | `{ groups }` |

> 关键点：`apiFetchJson` 是**唯一**网络出口（grep 确认只有 App.tsx 与 AttachmentPreviewModal.tsx 两处调用它，其余组件无 fetch）。因此 mock 只需接管这一个函数，**无需改动任何组件**。

### 1.3 server.ts 业务逻辑盘点（必须搬进 mock 层的内容）
Express 路由里混有大量**不能丢的内联业务逻辑**，迁移时需整体搬运，不只是搬 store/engine：
- `advanceWorkflowMyStep()`（server.ts:136）——完成我的环节：找 myStep、落 h5SubmittedData/附件、调 `executeEngineTransition('advance')`、生成 approval_reminder 卡片。
- `createSupervisionCard()`（server.ts:219）——生成督办/审批催办/异常卡片（headline/summary/severity/h5ActionLabel 文案）。
- `validateOfficialWebhookUrl()` + `deliverRealWebhook()`（server.ts 顶部 ~40–134）——webhook 校验与真实推送（浏览器 `fetch` 可保留真实推送，但结果语义需复刻）。
- 各路由入参校验/错误码（404/400/502、413 15MB 上限等），见下 §4。

### 1.4 服务端专属（纯前端必须替换/删除）
- `server/agent.ts` 3 个函数：`runSuperAgentTurn` / `runDraftIntakeTurn` / `classifyAttachmentsWithAI`——都调 Gemini。
- Express + `dotenv` + `@google/genai` + `tsx`（dev 运行时）。
- `server.ts` 里的 `process.env.APP_URL || http://localhost:PORT` 生成 h5Link——纯前端改为 `window.location.origin`。

---

## 2. 迁移策略（核心决策）

**决策：浏览器内内存 mock API 层（in-browser mock dispatcher），而非 MSW / 静态 JSON fixture / 保留 Express。**
理由（宪法「最简单正确 + 不破行为 + 复用已有逻辑」）：
1. `store.ts` + `engine.ts` 是现成的、已被验证的纯逻辑（1280 条 fixture + 流转引擎 + 查询排序分页），直接搬进 `src/mock/` 原样运行，行为与现在完全一致，零重写。
2. 前端 14 个 API 全部走 `apiFetchJson`，在它内部加一次分流（`mockEnabled` 时直接同步/异步调用 mock 处理器并返回同 shape 数据）即可无感切换，改动面最小。
3. 内存态（模块级 `let`）恰好复刻服务端「重启即重置」语义；浏览器刷新即重置，符合演示需求。

**不选 MSW/JSON fixture 的原因**：MSW 引入新依赖与 Service Worker 生命周期复杂度；静态 fixture 无法支撑 mutation（engine-transition/simulate/complete-step 会改状态），必须重写引擎逻辑，违反「复用已有逻辑」。

### 2.1 目标文件布局（迁移后）
```
src/
  mock/                      # 新增：纯前端 mock 后端（浏览器运行）
    engine.ts                # 从 server/engine.ts 原样搬入（纯函数）
    store.ts                 # 从 server/store.ts 原样搬入（fixtures + 内存态 + query）
    agent.ts                 # 重写：确定性 mock 版 3 个函数（替代 Gemini）
    handlers.ts              # 新增：复刻 server.ts 14 个路由处理器（含内联业务逻辑）
    (可选) serverLogic.ts    # 把 advanceWorkflowMyStep/createSupervisionCard/webhook 校验等
                             # server.ts 顶部辅助函数搬到这里，供 handlers 复用
  types/workflow.ts          # 保留不动（共享契约）
  utils/apiClient.ts         # 修改：apiFetchJson 顶部加 mock 分流
  utils/chatAttachments.ts   # 保留不动
  utils/roleScope.ts         # 保留不动
  components/*  hooks/*  App.tsx  main.tsx  index.css  assets/*   # 全部保留不动
server/                      # 删除（内容已并入 src/mock/）
server.ts                    # 删除（根级）
```

---

## 3. 文件清单：保留 / 移动 / 删除 / 修改 / 新增

### 3.1 保留（完全不动）
- `src/types/workflow.ts` — 共享类型契约，前后端共用，mock 层 import 它。
- 全部组件 `src/components/*`（9 个）、`src/hooks/useVirtualWindow.ts`、`src/utils/chatAttachments.ts`、`src/utils/roleScope.ts`、`src/App.tsx`、`src/main.tsx`、`src/index.css`、`src/assets/**`、`public/**`、`index.html`、`metadata.json`。
- `vite.config.ts`（含 copy-unbundled-src-assets 插件，勿删）、`tsconfig.json`。
- `.trellis/**`、`AGENTS.md`、`README.md`、`DESIGN.md`（DESIGN.md 需更新「Runtime shape」，见 §7）。

### 3.2 移动（内容原样搬，仅改相对 import 路径）
- `server/engine.ts` → `src/mock/engine.ts`（无改动，只 import 类型）。
- `server/store.ts` → `src/mock/store.ts`（把 `./engine.ts` 相对 import 与 `../src/types/...` 改成 `./engine` / `../types/workflow`）。当前 `allowImportingTsExtensions` 已开，`./engine.ts` 后缀可保留。

### 3.3 删除
- `server/agent.ts`（Gemini 版，被重写版取代）。
- `server.ts`（根级 Express 入口）。
- `server/` 目录整体（迁移完成后）。
- `package.json` 依赖：`express`、`@google/genai`、`dotenv`；devDeps：`tsx`、`@types/express`、`@types/node`（若不再需要 Node 类型）。
- `dist/` 里的旧服务端产物（`server.js` 等，`clean` 脚本已覆盖）。

### 3.4 修改
- `src/utils/apiClient.ts`：在 `apiFetchJson` 内加 mock 分流（见 §5.2），保留现有 3 次重试/warmup/HTML 识别/auth 拦截逻辑供真实 fetch 分支使用，或对 mock 分支直接短路返回。
- `package.json`：
  - scripts：`dev` → `vite`（去 `tsx server.ts`）；`start` → `vite preview`（或删除）；`build` 保持 `vite build`；`preview` 保持；`clean` 去掉 server.js；`lint` 保持 `tsc --noEmit`。
  - 移除上述依赖。
- `DESIGN.md`：更新「Runtime shape」为纯前端（Browser → in-browser mock API），更新「当前 API 分组」说明（端点不变，实现从 Express 变 mock 处理器）。

### 3.5 新增
- `src/mock/handlers.ts`（+ 可选 `src/mock/serverLogic.ts`）。
- `src/mock/agent.ts`（重写版，确定性 mock 版）。

---

## 4. Mock 数据与行为策略

### 4.1 数据（复用 store.ts，全量保留）
- 保留 `CURRENT_USER`（林知远/emp-lin）与 4 个 SuperAgent（法脉/磐石/衡准/司南）。
- 保留 5 个旗舰 `WorkflowItem`（wf-0918 诉讼紧急stalled / wf-0945 诉讼常规awaiting_approval / wf-1042 采购高优pending_action / wf-1105 商机紧急blocked / wf-1120 预算常规awaiting_approval）含全部业务文案（steps/edges/metrics/anomaly/h5Fields/autoReminderLog）。
- 保留 `generateScaleWorkflows()`（1280 条 wf-gen-*）。
- 保留初始 chat（createInitialChats）与 3 条群消息（createInitialGroupMessages）。
- 保留全部查询/统计函数：`queryWorkflows`（过滤 + urgency/dwell/recent 排序 + 分页 max500）、`getWorkbenchOverview`、`getAgentQueueStats`、`getWorkflowDetail`（懒生成 chat）、`toWorkflowSummary`、`resetWorkbenchStore`、`formatNowTime`。

### 4.2 引擎（复用 engine.ts，全量保留）
- `executeEngineTransition` 8 种 action（advance/pause/resume/rollback/approve/reject/pre_sign/post_sign）、`simulateWorkflowStep`（reset_zero/next/jump）、`deriveEngineState`、`syncWorkflowStageFromSteps`、`findCurrentEngineSteps`、`isMyControllableStep`。

### 4.3 状态生命周期
- 模块级内存 `let`（与现在 server 一致）：页面刷新 = 重置；`/api/workflows/reset` 走 `resetWorkbenchStore()`。
- 所有 mutation 返回 `{ overview, detail }`（或端点特定字段）双快照——**mock 处理器必须复刻此 shape**，前端 `refreshAfterMutation` 依赖它。

### 4.4 AI 三个函数 → 确定性 mock（agent.ts 重写）
替换策略：**保留返回类型，用确定性规则 + 固定文案生成，不调 Gemini。**
1. `runSuperAgentTurn(...)` → 返回 `AgentTurnResult`。规则：根据 userMessage 关键词映射到 action（如「推进/完成」→ ADVANCE_STEP、「暂停」→ PAUSE_STEP、「异常/阻塞」→ FLAG_ANOMALY、「督办」→ SEND_SUPERVISION_CARD，默认 NONE）；`reply`/`actionSummary`/`deliverableNote` 用模板文案拼 currentStep 标题。必须覆盖 App.tsx:720–854 的 8 个 action 分支，让交互演示可走通。
2. `runDraftIntakeTurn(...)` → 返回 `DraftIntakeTurnResult`。规则：提取关键词填 `extractedFields`（按 h5Fields 的 label 匹配），`suggestedTitle`/`suggestedPriority` 给默认值，`readyToLaunch` 在识别到足够信息时置 true（或第 N 轮强制 true，保证「确认发起」链路可演示）。
3. `classifyAttachmentsWithAI(...)` → 返回 `AttachmentGroupItem[]`。规则：按文件名关键词 + textSnippet 关键词归类到「合同/发票/证明/其他」四类（chatAttachments.ts 里已有类似的用途判断文案可复用）。

> 这三处是唯一「行为降级」点：从真实 Gemini 变为确定性规则。方案已明确记录，供 Lead 决定是否需要保留真实 AI（若保留，前端可用浏览器 `fetch` 直连 Gemini REST，但不建议——演示项目无需）。

### 4.5 外部系统（webhook）
- `validateOfficialWebhookUrl`：校验逻辑照搬（仅官方 dingtalk/qyapi 域名）。
- `deliverRealWebhook`：浏览器 `fetch` 可直接保留真实推送；若不想真推送，mock 返回 `{ delivered: false, statusText: '纯前端演示：模拟推送' }`。建议默认**模拟结果**，避免跨域/CORS 干扰演示。

### 4.6 入参校验与错误码（必须复刻，前端依赖）
- `/api/workflows/query`：stage∈[all,pending_action,blocked,awaiting_approval,completed]、sortBy∈[urgency,dwell,recent]，非法回退默认。
- `/api/attachments/classify-groups`：≤24 附件、dataUrl≤3.5MB、空清单 400。
- `/api/workflows/draft-chat` / `:id/chat`：附件 dataUrl≤7MB、≤6 附件；chat 空内容+空附件 400。
- `:id/engine-transition`：action∈8 种，非法 400；`result.ok=false` → 400 `{error}`。
- `:id/simulate-step`：mode∈[reset_zero,next,jump]，非法回退 next。
- 未知 id → 404 `{error:'未找到...'}`；未匹配 `/api/*` → 404 JSON（前端 apiClient 已能识别非 JSON/HTML 响应）。
- `apiClient` 现有重试与「HTML 响应识别」逻辑天然兼容 mock 抛出的错误对象（mock 应抛 `Error` 而非返回 4xx fetch Response，或让分流直接返回 shape 并在校验失败时 throw）。

---

## 5. API 替换方式（apiClient 分流）

`apiFetchJson` 顶部加入：

```ts
const USE_MOCK = true; // 或 import.meta.env.VITE_USE_MOCK !== 'false'

export async function apiFetchJson<T>(input: RequestInfo | URL, init?: RequestInit, fallbackError = '请求失败'): Promise<T> {
  if (USE_MOCK) {
    return mockDispatch<T>(input, init);  // 从 ./mock/handlers 导入
  }
  // ...现有真实 fetch + 重试 + HTML 识别逻辑原样保留
}
```

`mockDispatch` 的职责：
1. 解析 `input` 为 `{ method, path, query, body }`（`new URL(input, location.origin)` 解析 pathname + searchParams）。
2. 路由到 14 个处理器（switch 或正则，仿照 server.ts 的路由表）。
3. 处理器内部复用 `store/engine/agent` 函数，复刻 server.ts 的入参校验与返回 shape。
4. 校验失败/404 时 `throw new Error(msg)`（mock 层错误信息与 server 的 `{error}` 文案一致，前端 fallback 文案仍走原 fallbackError 兜底）。

> 这样组件层完全无感，未来要切回真实后端只需把 `USE_MOCK` 改为 false 且 `vite.config.ts` 加 `server.proxy` 即可回退。

---

## 6. 分阶段执行计划

### Phase 0（准备，需确认）
- Lead/用户确认本方案；创建 `prd.md` + `implement.md`（补齐验收与 checklist）并 `task.py start` 后进入实现。

### Phase 1（搬逻辑，纯移动）
1. 建 `src/mock/`，把 `server/engine.ts`、`server/store.ts` 搬入，修 import 路径。
2. `pnpm run lint`（tsc --noEmit）验证类型通过（此时 mock 尚未接线，不影响）。

### Phase 2（重写 agent mock + 复刻 handlers）
3. 写 `src/mock/agent.ts`（确定性 mock 三函数，保留原导出签名与返回类型）。
4. 写 `src/mock/serverLogic.ts` + `src/mock/handlers.ts`，复刻 14 个处理器 + 内联业务逻辑 + 校验/错误码。

### Phase 3（接线 + 删服务端）
5. 改 `src/utils/apiClient.ts` 加 `mockDispatch` 分流。
6. 改 `package.json`（scripts + 删依赖）。
7. 删 `server/` 与根级 `server.ts`。
8. `pnpm install`（清依赖）+ `pnpm run lint` + `pnpm run build`。

### Phase 4（验证 + 收尾）
9. `pnpm dev` 手测全流程（见 §8 验收清单）。
10. 更新 `DESIGN.md` Runtime shape；提交。

---

## 7. 风险与注意

| 风险 | 说明 | 对策 |
|---|---|---|
| store/engine 相对 import 改坏 | 移动后路径变化 | 移动后立刻 `tsc --noEmit` 验证 |
| handlers 遗漏 server.ts 内联逻辑 | 完整行为藏在路由体内 | 按 §1.3 清单逐条搬运，对照 server.ts:130–1270 逐行核对 |
| AI 行为降级 | Gemini → 规则 mock，文案/action 不如真实 | 方案已声明；如需保真可后续接浏览器直连 Gemini，不在本期 |
| webhook 跨域/CORS | 浏览器 fetch 到钉钉/企微可能被 CORS 拦 | 默认模拟 `delivered:false`，不真推 |
| 内存态丢失 | 刷新即重置（与 server 重启一致） | 属预期行为；演示用，无持久化需求（DESIGN.md Non-goals 已有） |
| 浏览器无 `process.env` | agent.ts 已删；supervise 的 APP_URL 改 `window.location.origin` | 移植时注意 `process` 不出现于 src/mock |
| 大 payload | 附件 dataUrl 校验（3.5/7MB）逻辑照搬 | 前端 buildChatAttachment 已做压缩，无需变 |

---

## 8. 验收标准（供 Lead 审阅 / 后续 implement 使用）

1. `pnpm dev` 单进程启动，浏览器打开即出工作台，无需 Node server。
2. 14 个端点全部走 mock，前端无任何真实 `fetch('/api/...')` 网络请求（可 Network 面板确认）。
3. 全交互可走通：加载 overview/detail → 看板查询/筛选/分页 → 选实例 → chat 对话（含 8 种 action 至少 ADVANCE/FLAG/PAUSE 演示）→ complete-step → approve-next → engine-transition → simulate-step → supervise → batch-action → reset → draft 发起（draft-chat + create-instance）→ 附件 classify-groups。
4. mutation 后看板/详情实时刷新（`{overview,detail}` 双快照生效）。
5. `pnpm run lint`（tsc --noEmit）通过；`pnpm run build` 通过；`dist/` 静态可 `pnpm preview` 打开。
6. `server/`、根级 `server.ts` 已删除；`express`/`@google/genai`/`dotenv`/`tsx` 依赖已移除。
7. 业务源码（App/组件/类型/工具）除 apiClient.ts 外零改动。

---

## 9. 后续任务拆分建议（交 Lead）

- `mock-layer`：Phase 1 + Phase 2（搬 store/engine、写 agent mock + handlers）。
- `frontend-entry`：Phase 3（apiClient 分流、package.json、删服务端、build/验证）。
- 依赖顺序：mock-layer 先行（handlers 就绪）→ frontend-entry 接线；两者都依赖本方案落地。
