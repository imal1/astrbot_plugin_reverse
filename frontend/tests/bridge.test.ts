import { expect, test, vi } from 'vitest'
import { request } from '../src/lib/bridge'

test('确认标识过期时明确提示重新预览', async () => {
  vi.stubGlobal('AstrBotPluginView', {
    ready: async () => {},
    apiPost: async () => ({
      ok: false,
      error: { code: 'version_conflict', field: 'impact_id', message: '范围变化' },
    }),
  })
  await expect(request('growth.update_config', {}, 4)).rejects.toThrow('重新预览')
})

test('脱离宿主时拒绝加载，不尝试未授权的直连请求', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  await expect(request('snapshot')).rejects.toThrow('AstrBot')
  expect(fetch).not.toHaveBeenCalled()
})

test('宿主未就绪时不发送写请求，拒绝身份时显示权限提示', async () => {
  let resume!: () => void
  const apiPost = vi.fn().mockRejectedValue({ code: 'FORBIDDEN' })
  vi.stubGlobal('AstrBotPluginView', {
    ready: () =>
      new Promise<void>((resolve) => {
        resume = resolve
      }),
    apiPost,
  })
  const pending = request('persona.create', { name: '春雨' }, 3)
  expect(apiPost).not.toHaveBeenCalled()
  resume()
  await expect(pending).rejects.toThrow(/权限|管理员/)
  expect(apiPost).toHaveBeenCalledOnce()
})
