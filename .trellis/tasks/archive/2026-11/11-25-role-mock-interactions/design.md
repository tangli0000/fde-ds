# 技术设计

## 方案
以浏览器内 `mock session` 作为当前登录用户事实来源：在 `src/mock/store.ts` 增加三套 `PersonProfile` 与会话状态，提供 `getCurrentUser/setCurrentUser/resetCurrentUser`；会话状态写入 `localStorage`，mock API 与 UI 都通过同一上下文读取。现有 `WorkbenchRole` 继续作为角色标识，避免引入真实鉴权。

## 数据流
1. App 初始从 mock API 获取 overview/detail，并从 URL/localStorage 恢复 role。
2. 顶部切换调用 `POST /api/session/switch-role`，mock store 更新 current user，返回 overview 与推荐 workflow id。
3. App 用返回的 overview/currentUser 更新身份，必要时切换到推荐实例并重新获取 detail；角色切换清理 guided/chat 临时 UI 状态。
4. 所有 mutation body 仍携带 role，但 api 先解析成当前 session 用户；actorName、聊天欢迎语、审批/执行摘要来自 session user，而不是固定 `CURRENT_USER`。
5. roleScope 只负责显示/能力判断；诉讼线不再无条件绕过角色可见性，管理者全量、执行者自己的步骤、审批人审批站点。

## API 契约
- `POST /api/session/switch-role` body `{ role: WorkbenchRole }`，返回 `{ currentUser, role, recommendedWorkflowId, overview }`。
- 现有 overview 返回 `currentUser`；新 session 读取/切换不改变其他 API 路径。
- 角色切换失败返回既有 `badRequest` 格式，不污染当前 session。

## 兼容与边界
- 默认仍为 manager，首次加载保持 `wf-0918`，不改变现有链接。
- 旧 API body 未传 role 时按当前 session role；传入 role 与 session 不一致时，mock demo 允许切换上下文并同步 session，保证现有 UI 调用兼容。
- 不做真实登录、服务端持久化、生产授权、网络请求或 webhook。
