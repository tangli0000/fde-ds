# 执行计划

1. 扩展 workflow 类型与 mock store：定义角色用户映射、session role 持久化、按角色推荐流程。
2. 扩展 mock API：新增 session switch route，并让 overview/chat/mutation actor 使用 session user。
3. 更新 App：初始化/切换角色走 session API，写入 URL 与 `data-user-id`，刷新 overview/detail，移除硬编码样例跳转依赖。
4. 更新角色视角组件：确保 H5/时间线/聊天的 role 来源一致，角色切换后不残留上一角色消息。
5. 收敛 roleScope：删除诉讼线全量放行例外，采用 manager/executor/approver 显式规则。
6. 验证 `npm run lint`、`npm run build`，手动检查三角色关键动作与刷新恢复。
7. 如发现设计边界变化，同步更新 DESIGN.md。
