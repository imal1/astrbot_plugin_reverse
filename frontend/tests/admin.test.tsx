import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { ImportDialog, More } from '../src/Sharing'
import { SettingsPage } from '../src/Settings'
import { HistoryInit } from '../src/History'
import type { Snapshot, Draft, Persona } from '../src/types'
const scope = { id: 's', name: '允许范围' },
  source = { id: 'r', status: 'available', name: '来源', scopes: [scope] }
const state = {
  personas: [],
  bindings: [],
  diagnostics: [],
  settings: {
    enabled: true,
    eval_every_turns: 5,
    eval_idle_minutes: 10,
    memory_source_id: 'r',
    memory_linkage_enabled: true,
  },
  host_meta: { chat_models: [], base_personas: [], memory_sources: [source] },
  clear_summary: { personas: 0, bindings: 0, caches: 0, records: 0 },
} as unknown as Snapshot
test('管理员范围默认沿用 AstrBot，自定义名单同时用于指令和通知', async () => {
  const bot = { platform: 'qq', platform_instance_id: 'one' }
  const current = { ...state, host_meta: { ...state.host_meta, platforms: [bot] } }
  const write = vi.fn(async (_, settings) => ({ ...current, settings }))
  render(<SettingsPage state={current} write={write} dirty={vi.fn()} cleared={vi.fn()} />)
  const scope = screen.getByLabelText('管理员范围') as HTMLSelectElement
  expect(scope.value).toBe('astrbot')
  fireEvent.change(scope, { target: { value: 'custom' } })
  fireEvent.click(screen.getByText('保存设置'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText(/至少添加一位/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('账号 ID'), { target: { value: '42' } })
  fireEvent.click(screen.getByText('添加管理员'))
  fireEvent.click(screen.getByRole('switch', { name: '回复失败时私信管理员' }))
  fireEvent.click(screen.getByText('保存设置'))
  fireEvent.click(await screen.findByText('确认应用'))
  await vi.waitFor(() => expect(write).toHaveBeenCalledWith('settings.update', expect.objectContaining({
    admin_scope: 'custom', plugin_admins: [{ ...bot, user_id: '42' }], notify_admin_on_error: true,
  })))
  fireEvent.click(screen.getByLabelText('移除账号 42'))
  fireEvent.click(screen.getByText('撤销本页修改'))
  expect(screen.getByLabelText('移除账号 42')).toBeTruthy()
})

const mock = (data: object) => {
  const apiPost = vi.fn().mockResolvedValue({ ok: true, data })
  vi.stubGlobal('AstrBotPluginView', { ready: async () => {}, apiPost })
  return apiPost
}
test('导入超过 100000 字节在读取前拒绝，取消不提交', async () => {
  const api = mock({})
  render(<ImportDialog state={state} write={vi.fn()} close={vi.fn()} saved={vi.fn()} />)
  fireEvent.change(screen.getByLabelText('选择 JSON 文件'), {
    target: { files: [new File(['你'.repeat(33334)], 'test.json')] },
  })
  expect((await screen.findByRole('alert')).textContent).toContain('100,000')
  expect(api).not.toHaveBeenCalled()
})
test('导入预览显示调整后的初始值、警告及纯文本正文，确认提交重新指定的名称', async () => {
  const write = vi.fn().mockResolvedValue({ selected_id: 'new' }),
    saved = vi.fn()
  mock({
    draft: {
      name: '测试',
      body: '<b>文本</b>',
      examples: [],
      stage: 'revealing',
      example_mode: 'disabled',
    },
    growth: { min_degree: 72, max_degree: 80, x: 72, h: 72 },
    warnings: ['已按范围调整到 72%'],
  })
  render(<ImportDialog state={state} write={write} close={vi.fn()} saved={saved} />)
  fireEvent.change(screen.getByLabelText('选择 JSON 文件'), {
    target: { files: [{ size: 2, arrayBuffer: async () => new TextEncoder().encode('{}').buffer }] },
  })
  expect(await screen.findByText('<b>文本</b>')).toBeTruthy()
  expect(screen.getByText('已按范围调整到 72%')).toBeTruthy()
  expect(screen.getByText(/对话示例已停用/)).toBeTruthy()
  expect(screen.getByText('起始反差值 72% · 起始习惯值 72%')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('新档案名'), { target: { value: '另存' } })
  fireEvent.click(screen.getByText('导入为新档案'))
  await vi.waitFor(() => expect(saved).toHaveBeenCalledWith('new'))
  expect(write).toHaveBeenCalledWith('persona.import', {
    name: '另存',
    text: '{}',
    base_persona_id: null,
  })
})
test('历史评估只预览，不同步档位，取消不创建', async () => {
  const write = vi.fn()
  mock({
    suggestion_id: 'x',
    progress: { x: 67.3, h: 52.8, c: 43, trend: 'up' },
    completion_active: false,
  })
  render(
    <HistoryInit
      state={state}
      draft={{ name: '月', body: '测试', base_persona_id: 'b' } as Draft}
      write={write}
      saved={vi.fn()}
      validate={() => true}
    />,
  )
  fireEvent.change(screen.getByLabelText('本次读取范围'), { target: { value: 's' } })
  fireEvent.click(screen.getByText('预览初始进度'))
  expect(await screen.findByText('67.3%')).toBeTruthy()
  for (const v of ['52.8%', '43%', '上升']) expect(screen.getByText(v)).toBeTruthy()
  fireEvent.click(screen.getByText('取消'))
  expect(write).not.toHaveBeenCalled()
})
test('尚无已知场景也要展示删除后每条批量规则的去向，确认携带预览标识', async () => {
  const write = vi.fn().mockResolvedValue(state),
    removed = vi.fn()
  const p = { id: 'b', name: '乙', growth: { x: 73, h: 78, c: 12, trend: 'flat' } } as Persona
  mock({
    impact_id: 'removal',
    records: 0,
    targets: 0,
    rules: 3,
    scenes: [],
    bulk_rules: [
      { scope: 'platform', platform: 'QQ', chat_type: 'group', after: 'a' },
      { scope: 'platform', platform: '微信', chat_type: 'private', after: null },
      { scope: 'all', platform: '', chat_type: 'private', after: null },
    ],
  })
  render(
    <More
      state={{ ...state, personas: [p, { id: 'a', name: '甲' } as Persona] }}
      write={write}
      persona={p}
      saved={vi.fn()}
      removed={removed}
      changed={false}
    />,
  )
  fireEvent.click(screen.getByLabelText('档案操作'))
  fireEvent.click(screen.getByText('删除档案'))
  await screen.findByText('永久删除这份档案')
  expect(screen.getByText('QQ · 群聊 → 之后用 甲')).toBeTruthy()
  expect(screen.getByText('微信 · 私聊 → 之后用 AstrBot 原人格')).toBeTruthy()
  expect(screen.getByText('全部平台 · 私聊 → 之后用 AstrBot 原人格')).toBeTruthy()
  fireEvent.click(screen.getByText('永久删除这份档案'))
  await vi.waitFor(() => expect(removed).toHaveBeenCalledOnce())
  expect(write).toHaveBeenCalledWith('persona.delete', { persona_id: 'b', impact_id: 'removal' })
})
test('切换评估方式后保留尚未保存的模型选择', () => {
  const snapshot = {...state, settings: {...state.settings, eval_model_mode: 'decision', eval_model_id: 'a'}, host_meta: {...state.host_meta, decision_models: [{id:'a',name:'A'},{id:'b',name:'B'}], chat_models:[{id:'c',name:'C'}]}} as Snapshot
  render(<SettingsPage state={snapshot} write={vi.fn()} dirty={vi.fn()} cleared={vi.fn()} />)
  expect(screen.getByRole('heading', { name: '通用模型' })).toBeTruthy()
  expect(screen.getByLabelText('设定合成模型')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('评估用的决策模型'), {target:{value:'b'}})
  fireEvent.click(screen.getByRole('radio', {name:'指定聊天模型'}))
  fireEvent.change(screen.getByLabelText('评估用的聊天模型'), {target:{value:'c'}})
  fireEvent.click(screen.getByRole('radio', {name:'AstrBot 决策模型'}))
  expect((screen.getByLabelText('评估用的决策模型') as HTMLSelectElement).value).toBe('b')
})

test('设置可撤销，改回原值后取消离开提醒，保存前只列出实际变更', () => {
  const dirty = vi.fn()
  render(<SettingsPage state={state} write={vi.fn()} dirty={dirty} cleared={vi.fn()} />)
  const save = screen.getByRole('button', { name: '保存设置' }) as HTMLButtonElement
  expect(save.disabled).toBe(true)
  const toggle = screen.getByRole('switch', { name: '启用反差' })
  fireEvent.click(toggle)
  expect(dirty).toHaveBeenLastCalledWith(true)
  fireEvent.click(toggle)
  expect(dirty).toHaveBeenLastCalledWith(false)
  fireEvent.change(screen.getByLabelText('每聊几轮评估'), { target: { value: '8' } })
  fireEvent.click(save)
  const dialog = screen.getByRole('dialog')
  expect(dialog.textContent).toContain('5 轮 → 8 轮')
  expect(dialog.textContent).not.toContain('启用反差')
  fireEvent.click(screen.getByText('取消'))
  fireEvent.click(screen.getByText('撤销本页修改'))
  expect(save.disabled).toBe(true)
  expect(screen.getByDisplayValue('5')).toBeTruthy()
})

test('彻底清除先列出实际范围，取消保留', async () => {
  const write = vi.fn()
  mock({ personas: 2, bindings: 3, records: 42, caches: 1 })
  render(<SettingsPage state={state} write={write} dirty={vi.fn()} cleared={vi.fn()} />)
  fireEvent.click(screen.getByText('清空全部数据'))
  expect(await screen.findByText(/42 条养成记录/)).toBeTruthy()
  fireEvent.click(screen.getByText('取消'))
  expect(write).not.toHaveBeenCalled()
})

test('具体决策模型失效后保留原选择并提示重选，显式改为跟随默认后才保存空 ID', async () => {
  const snapshot: Snapshot = {
    ...state,
    settings: { ...state.settings, eval_model_mode: 'decision', eval_model_id: 'removed' },
    host_meta: { ...state.host_meta, decision_models: [] },
  }
  const write = vi.fn(async (_action, settings) => ({ ...snapshot, settings }))
  render(<SettingsPage state={snapshot} write={write} dirty={vi.fn()} cleared={vi.fn()} />)
  const select = screen.getByLabelText('评估用的决策模型') as HTMLSelectElement
  expect(select.value).toBe('removed')
  expect(screen.queryByText(/当前沿用 AstrBot 默认决策模型/)).toBeNull()
  expect(screen.getByText(/原来的评估模型已不可用，请重新选择/)).toBeTruthy()
  fireEvent.click(screen.getByRole('switch', { name: '启用反差' }))
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  expect((await screen.findByRole('alert')).textContent).toContain('请重新选择')
  expect(document.activeElement).toBe(select)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(write).not.toHaveBeenCalled()
  fireEvent.change(select, { target: { value: '' } })
  expect(screen.getByText(/当前沿用 AstrBot 默认决策模型/)).toBeTruthy()
  expect(screen.queryByText(/原来的评估模型已不可用/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  fireEvent.click(screen.getByRole('button', { name: '确认应用' }))
  await vi.waitFor(() => expect(write).toHaveBeenCalledWith(
    'settings.update',
    expect.objectContaining({ eval_model_mode: 'decision', eval_model_id: null }),
  ))
})

test('插件设置支持出错时私聊管理员默认关闭、记忆联动改名与评估模型 Radio 二选一', async () => {
  const settingsState = {
    ...state,
    settings: {
      enabled: true,
      command_enabled: true,
      fusion_model_id: null,
      eval_model_mode: 'decision',
      eval_model_id: null,
      eval_every_turns: 5,
      eval_idle_minutes: 10,
      memory_linkage_enabled: false,
      memory_source_id: null,
    },
    host_meta: {
      platforms: [],
      base_personas: [],
      chat_models: [{ id: 'chat-a', name: 'Chat A' }],
      decision_models: [{ id: 'dec-a', name: 'Decision A' }],
      memory_sources: [source],
    },
  } as unknown as Snapshot
  const write = vi.fn(async (_action, payload) => ({
    ...settingsState,
    settings: payload,
  }))
  render(<SettingsPage state={settingsState} write={write} dirty={vi.fn()} cleared={vi.fn()} />)

  // 不再包含运行诊断和融合缓存（已整合到运行记录）
  expect(screen.queryByRole('heading', { name: '运行检查' })).toBeNull()
  expect(screen.queryByRole('heading', { name: '合成缓存' })).toBeNull()

  // 记忆联动改名（需求 6）
  expect(screen.queryByText('允许只读联动')).toBeNull()
  expect(screen.getByRole('switch', { name: '评估时参考记忆' })).toBeTruthy()
  expect(screen.getByText(/不修改原记忆库/)).toBeTruthy()

  // Issue #23：旧配置缺失 notify_admin_on_error 时默认关闭，开启后提交持久化
  const notifySwitch = screen.getByRole('switch', { name: '回复失败时私信管理员' })
  expect(notifySwitch.getAttribute('aria-checked')).toBe('false')
  fireEvent.click(notifySwitch)
  expect(notifySwitch.getAttribute('aria-checked')).toBe('true')

  // 需求 5：决策模型 Radio + 选择具体决策模型并保存回显
  const decisionRadio = screen.getByRole('radio', { name: /AstrBot 决策模型/ }) as HTMLInputElement
  const llmRadio = screen.getByRole('radio', { name: /指定聊天模型/ }) as HTMLInputElement
  expect(decisionRadio.checked).toBe(true)
  expect(llmRadio.checked).toBe(false)
  const decisionSelect = screen.getByLabelText('评估用的决策模型') as HTMLSelectElement
  expect(decisionSelect.value).toBe('')
  expect(screen.getByText('沿用默认决策模型')).toBeTruthy()
  fireEvent.change(decisionSelect, { target: { value: 'dec-a' } })
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  fireEvent.click(await screen.findByRole('button', { name: '确认应用' }))
  await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1))
  expect(write).toHaveBeenLastCalledWith(
    'settings.update',
    expect.objectContaining({
      notify_admin_on_error: true,
      eval_model_mode: 'decision',
      eval_model_id: 'dec-a',
    }),
  )
  expect((screen.getByLabelText('评估用的决策模型') as HTMLSelectElement).value).toBe('dec-a')

  // 切换到指定聊天模型：必选具体聊天模型，未选时拦截保存，选择后保存回显
  fireEvent.click(llmRadio)
  expect(llmRadio.checked).toBe(true)
  const llmSelect = screen.getByLabelText('评估用的聊天模型') as HTMLSelectElement
  expect(llmSelect.value).toBe('')
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect((await screen.findByRole('alert')).textContent).toContain('评估变化')
  expect(document.activeElement).toBe(llmSelect)
  expect(write).toHaveBeenCalledTimes(1)
  fireEvent.change(llmSelect, { target: { value: 'chat-a' } })
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  fireEvent.click(await screen.findByRole('button', { name: '确认应用' }))
  await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2))
  expect(write).toHaveBeenLastCalledWith(
    'settings.update',
    expect.objectContaining({
      eval_model_mode: 'custom_llm',
      eval_model_id: 'chat-a',
    }),
  )
  expect((screen.getByLabelText('评估用的聊天模型') as HTMLSelectElement).value).toBe('chat-a')
})
