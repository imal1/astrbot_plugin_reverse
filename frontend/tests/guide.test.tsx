import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { App } from '../src/App'

const snapshot = {
  version: 1,
  personas: [],
  bindings: [],
  known_scenes: [],
  diagnostics: [],
  settings: {
    enabled: true,
    command_enabled: true,
    notify_admin_on_error: false,
    fusion_model_id: null,
    eval_model_mode: 'decision',
    eval_model_id: null,
    eval_every_turns: 3,
    eval_idle_minutes: 10,
    memory_linkage_enabled: false,
    memory_source_id: null,
  },
  host_meta: {
    platforms: [],
    base_personas: [],
    chat_models: [],
    decision_models: [],
    memory_sources: [],
  },
  clear_summary: { personas: 0, bindings: 0, records: 0, caches: 0 },
}

test('使用指南抽屉默认跟随当前所在大 Tab，并支持目录切换全部文档与术语速查', async () => {
  const apiPost = vi.fn().mockResolvedValue({ ok: true, data: snapshot })
  vi.stubGlobal('AstrBotPluginView', { apiPost, ready: async () => {} })
  vi.stubGlobal('scrollTo', vi.fn())
  render(<App />)

  await screen.findByRole('button', { name: '插件设置' })

  // 切换到「场景绑定」后点开使用指南，自动定位到场景绑定指南
  fireEvent.click(screen.getByRole('button', { name: '场景绑定' }))
  fireEvent.click(screen.getByRole('button', { name: '使用指南' }))

  const drawer = document.querySelector('#trialDrawer') as HTMLElement
  expect(drawer).toBeTruthy()
  expect(within(drawer).getByRole('heading', { name: '给一个人或一个群换人格' })).toBeTruthy()
  const nav = within(drawer).getByRole('navigation', { name: '使用指南目录' })
  const activeBindingsBtn = within(nav).getByRole('button', { name: /场景绑定/ })
  expect(activeBindingsBtn.getAttribute('aria-current')).toBe('page')
  expect(activeBindingsBtn.textContent).toContain('当前页')

  // 目录切换到「插件设置」
  fireEvent.click(within(nav).getByRole('button', { name: '插件设置' }))
  expect(within(drawer).getByRole('heading', { name: '哪些地方要用模型？' })).toBeTruthy()
  expect(within(drawer).getByText(/出错时私聊管理员/)).toBeTruthy()
  fireEvent.click(within(nav).getByRole('button', { name: '养成配置' }))
  expect(within(drawer).getByText(/记忆权限仍由原来的记忆插件决定/)).toBeTruthy()
  fireEvent.click(within(nav).getByRole('button', { name: '反差人格' }))
  expect(within(drawer).getByText(/只带档位，不带精确进度/)).toBeTruthy()
  fireEvent.click(within(nav).getByRole('button', { name: '上手与术语' }))
  expect(within(drawer).getByRole('heading', { name: '第一次用反差' })).toBeTruthy()
  expect(within(drawer).getByText(/偷偷想过、试探口风、半真半假、坦白心动、盼着下次、换我来约/)).toBeTruthy()
  expect(within(drawer).getByText('调教完成')).toBeTruthy()
  expect(within(drawer).getByText('NTR 名单')).toBeTruthy()

  // 关闭后切到「运行记录」再点开，自动定位到运行记录指南
  fireEvent.click(within(drawer).getByRole('button', { name: '关闭' }))
  fireEvent.click(screen.getByRole('button', { name: '运行记录' }))
  fireEvent.click(screen.getByRole('button', { name: '使用指南' }))
  const reopened = document.querySelector('#trialDrawer') as HTMLElement
  expect(within(reopened).getByRole('heading', { name: '查进度和排查故障' })).toBeTruthy()
})
