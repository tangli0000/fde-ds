# PRD：纯前端 Mock 迁移

## 背景
当前项目是 React + Express 的端到端诉讼追偿协调工作台原型，`pnpm dev` 依赖 `tsx server.ts` 启动 Express（含 Gemini SuperAgent 调用），部署与演示成本高。目标是把项目改造成「前端 + mock 纯前端」，去掉 Node 运行时与 Gemini 服务端依赖，`pnpm dev`（Vite）即可完整演示，业务 UI 行为与数据契约保持不变。

## 目标（Goals）
- 纯前端可运行：`pnpm dev` 单进程启动，浏览器打开即完整工作台。
- API 全量 mock：14 个 `/api/*` 端点在浏览器内存里响应，前端零真实 `/api` 网络请求。
- 行为等价：查询/排序/分页、流程引擎流转、SuperAgent 对话、附件分组、批量处理、重置等交互全部可演示。
- 类型契约不变：`src/types/workflow.ts` 及所有 API 请求/响应 shape 保持不变。

## 非目标（Non-goals）
- 不做真实数据持久化（刷新重置为预期行为）。
- 不接真实 Gemini（AI 用确定性规则 mock；如需保真另行立项）。
- 不做真实 webhook 推送（默认模拟结果）。
- 不改任何业务 UI 源码（组件、App、工具类除 apiClient.ts 外零改动）。

## 约束
- 复用 `server/engine.ts`（纯函数）与 `server/store.ts`（fixtures + 内存态 + 查询）——原样搬入 `src/mock/`，不重写。
- 唯一网络出口 `apiFetchJson` 接管，组件无感。
- 遵守项目宪法：最简正确版本、只为当前需求、改动窄范围、更新 DESIGN.md。

## 验收标准（Acceptance Criteria）
1. `pnpm dev` 单进程启动，无 Node server，浏览器打开即出工作台。
2. 14 个端点全部走 mock，Network 面板无真实 `/api` 请求。
3. 全交互走通：overview/detail 加载 → 看板查询/筛选/分页 → 选实例 → chat 对话（含 action 分支）→ complete-step → approve-next → engine-transition → simulate-step → supervise → batch-action → reset → draft 发起（draft-chat + create-instance）→ 附件 classify-groups。
4. mutation 后看板/详情实时刷新（`{overview,detail}` 双快照生效）。
5. `pnpm run lint`（tsc --noEmit）与 `pnpm run build` 通过；`pnpm preview` 可打开静态产物。
6. `server/` 目录、根级 `server.ts` 已删除；`express`/`@google/genai`/`dotenv`/`tsx` 依赖已移除。
7. 业务源码（App/组件/类型/工具）除 `apiClient.ts` 外零改动。

## 关联文档
- 技术设计：`design.md`（本目录）
- 实现清单：待实现阶段补齐 `implement.md`
