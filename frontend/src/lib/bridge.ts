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
  return error instanceof Error ? error.message : '操作未完成，请稍后重试。'
}
export async function request<T>(
  action: string,
  payload: object = {},
  version?: number,
  requestId?: string,
): Promise<T> {
  const bridge = window.AstrBotPluginView ?? window.AstrBotPluginPage
  if (!bridge) throw new Error('请从 AstrBot 管理后台的插件页打开「反差」。')
  let timer = 0
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('等了 90 秒仍未收到回复。请检查反差是否在运行。')), 90000)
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
      throw new Error('需要 AstrBot 管理员权限，请检查当前账号。')
    throw new Error('无法连接反差。请检查网络、插件状态和管理员登录状态。')
  } finally {
    clearTimeout(timer)
  }
  if (!result?.ok) {
    const error = result?.error
    throw Object.assign(
      new Error(
        error?.code === 'version_conflict'
          ? error.field === 'impact_id'
            ? '进度或受影响的对话有变化。请关闭窗口，重新预览后再确认。'
            : '内容刚有更新。草稿已保留，请先对照最新版本。'
          : error?.message || '未读到有效数据。请确认已在 AstrBot 启用反差。',
      ),
      { field: error?.field, code: error?.code },
    )
  }
  return result.data
}
