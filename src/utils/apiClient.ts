import { mockApi } from '../mock/api';

/**
 * 统一 API 客户端入口：在浏览器 mock 模式下，所有 `/api/*` 请求
 * 均由本地 mock dispatcher 处理（见 src/mock/api.ts），不再发起 HTTP。
 * 保持原有 `apiFetchJson<T>(input, init, fallbackError)` 调用契约，
 * 组件无需任何改动。
 */
export async function apiFetchJson<T>(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  _fallbackError: string
): Promise<T> {
  return mockApi<T>(input, init);
}
