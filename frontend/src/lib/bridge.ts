type Reply<T> =
  | { ok: true; version: number; data: T }
  | { ok: false; error: { code: string; message: string; field?: string } }
type Bridge = {
  ready: () => Promise<unknown>
  apiPost: <T>(path: string, body: object) => Promise<Reply<T> | { status: string; data: Reply<T> }>
}
declare global {
  interface Window {
    AstrBotPluginView?: Bridge
    AstrBotPluginPage?: Bridge
  }
}
export function failure(error: unknown) {
  return error instanceof Error ? error.message : '请求失败，请稍后重试。'
}
export async function request<T>(
  action: string,
  payload: object = {},
  version?: number,
  requestId?: string,
): Promise<T> {
  const bridge = window.AstrBotPluginView ?? window.AstrBotPluginPage
  if (!bridge) throw new Error('请从 AstrBot 管理后台打开反差。')
  let timer = 0
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('请求超时，请核对服务状态后再试。')), 90000)
  })
  let result: Reply<T>
  try {
    await Promise.race([bridge.ready(), timeout])
    const body =
      version === undefined
        ? { action, payload }
        : { action, payload, version, request_id: requestId ?? crypto.randomUUID() }
    const reply = await Promise.race([bridge.apiPost<T>('api', body), timeout])
    result = 'status' in reply ? reply.data : reply
  } catch (e) {
    const detail = e as { code?: string; message?: string }
    if (/forbidden|unauthorized|401|403/i.test([detail?.code, detail?.message].join(' ')))
      throw new Error('仅限 AstrBot 管理员访问，请检查权限。')
    throw new Error('无法连接反差服务，请检查管理员权限、插件状态与网络后重试。')
  } finally {
    clearTimeout(timer)
  }
  if (!result?.ok) {
    const error = result?.error
    throw Object.assign(
      new Error(
        error?.code === 'version_conflict'
          ? error.field === 'impact_id'
            ? '影响范围或进度已更新。请关闭确认框，重新预览并确认。'
            : '配置或进度已更新。草稿已保留，请核对最新数据后重新提交。'
          : error?.message || '服务未返回有效数据，请检查插件状态。',
      ),
      { field: error?.field, code: error?.code },
    )
  }
  return result.data
}
