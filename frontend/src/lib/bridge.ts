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
  return error instanceof Error ? error.message : '这次没能完成，请稍后再试。'
}
export async function request<T>(
  action: string,
  payload: object = {},
  version?: number,
  requestId?: string,
): Promise<T> {
  const bridge = window.AstrBotPluginView ?? window.AstrBotPluginPage
  if (!bridge) throw new Error('请回到 AstrBot 管理后台，从插件页进入「反差」。')
  let timer = 0
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('等了 90 秒仍没有回应。请先检查插件是否在运行。')), 90000)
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
      throw new Error('需要 AstrBot 管理员权限，请确认登录账号。')
    throw new Error('连不上反差。请检查网络和插件状态，确认已用管理员账号登录。')
  } finally {
    clearTimeout(timer)
  }
  if (!result?.ok) {
    const error = result?.error
    throw Object.assign(
      new Error(
        error?.code === 'version_conflict'
          ? error.field === 'impact_id'
            ? '进度或受影响的对话变了。请关闭此窗口，重新预览再确认。'
            : '刚才有别的改动。草稿已保留，请先对照最新内容。'
          : error?.message || '没读到有效数据，请在 AstrBot 确认反差已启用。',
      ),
      { field: error?.field, code: error?.code },
    )
  }
  return result.data
}
