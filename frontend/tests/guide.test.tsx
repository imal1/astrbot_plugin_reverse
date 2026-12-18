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

test('使用指南抽屉默认跟随当前页面，并支持目录切换全部文档与术语速查', async () => {
  const apiPost = vi.fn().mockResolvedValue({ ok: true, data: snapshot })
  vi.stubGlobal('AstrBotPluginView', { apiPost, ready: async () => {} })
  vi.stubGlobal('scrollTo', vi.fn())
  render(<App />)

  await screen.findByRole('button', { name: '全局设置' })

  // 切换到「对话绑定」后点开使用指南，自动定位到对话绑定指南
  fireEvent.click(screen.getByRole('button', { name: '对话绑定' }))
  fireEvent.click(screen.getByRole('button', { name: '使用指南' }))

  const drawer = document.querySelector('#trialDrawer') as HTMLElement
  expect(drawer).toBeTruthy()
  expect(within(drawer).getByRole('heading', { name: '为私聊和群聊指定角色' })).toBeTruthy()
  const nav = within(drawer).getByRole('navigation', { name: '指南目录' })
  const activeBindingsBtn = within(nav).getByRole('button', { name: /对话绑定/ })
  expect(activeBindingsBtn.getAttribute('aria-current')).toBe('page')
  expect(activeBindingsBtn.textContent).toContain('本页')

  // 目录切换到「全局设置」
  fireEvent.click(within(nav).getByRole('button', { name: '全局设置' }))
  expect(within(drawer).getByRole('heading', { name: '试聊、合成和评估分别用什么模型？' })).toBeTruthy()
  expect(within(drawer).getByText(/回复失败时私信管理员/)).toBeTruthy()
  fireEvent.click(within(nav).getByRole('button', { name: '反差养成' }))
  expect(within(drawer).getByText(/记忆权限仍由原来的记忆插件决定/)).toBeTruthy()
  fireEvent.click(within(nav).getByRole('button', { name: '角色档案' }))
  expect(within(drawer).getByText(/只带档位，不带精确数值/)).toBeTruthy()
  fireEvent.click(within(nav).getByRole('button', { name: '快速入门' }))
  expect(within(drawer).getByRole('heading', { name: '如何使用反差？' })).toBeTruthy()
  expect(within(drawer).getByText(/微弱反差、较弱反差、中等反差、较强反差、强烈反差、完全反差/)).toBeTruthy()
  expect(within(drawer).getByText('达标保护中')).toBeTruthy()
  expect(within(drawer).getByText('参与成员')).toBeTruthy()

  // 关闭后切到「养成记录」再点开，自动定位到养成记录指南
  fireEvent.click(within(drawer).getByRole('button', { name: '关闭窗口' }))
  fireEvent.click(screen.getByRole('button', { name: '养成记录' }))
  fireEvent.click(screen.getByRole('button', { name: '使用指南' }))
  const reopened = document.querySelector('#trialDrawer') as HTMLElement
  expect(within(reopened).getByRole('heading', { name: '查看养成记录和运行状态' })).toBeTruthy()
})
