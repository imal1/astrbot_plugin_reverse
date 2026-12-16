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
  expect(screen.getByText(/已禁用对话示例/)).toBeTruthy()
  expect(screen.getByText('初始反差程度 72% · 习惯值 72%')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('新名称'), { target: { value: '副本' } })
  fireEvent.click(screen.getByText('确认导入'))
  await vi.waitFor(() => expect(saved).toHaveBeenCalledWith('new'))
  expect(write).toHaveBeenCalledWith('persona.import', {
    name: '副本',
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
  fireEvent.change(screen.getByLabelText('授权范围'), { target: { value: 's' } })
  fireEvent.click(screen.getByText('评估并预览'))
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
  fireEvent.click(screen.getByLabelText('更多操作'))
  fireEvent.click(screen.getByText('删除人格'))
  await screen.findByText('确认删除')
  expect(screen.getByText('QQ · 群聊 → 默认使用 甲')).toBeTruthy()
  expect(screen.getByText('微信 · 私聊 → 默认使用 AstrBot 原生设置')).toBeTruthy()
  expect(screen.getByText('全平台 · 私聊 → 默认使用 AstrBot 原生设置')).toBeTruthy()
  fireEvent.click(screen.getByText('确认删除'))
  await vi.waitFor(() => expect(removed).toHaveBeenCalledOnce())
  expect(write).toHaveBeenCalledWith('persona.delete', { persona_id: 'b', impact_id: 'removal' })
})
test('彻底清除先列出实际范围，取消保留', async () => {
  const write = vi.fn()
  mock({ personas: 2, bindings: 3, records: 42, caches: 1 })
  render(<SettingsPage state={state} write={write} dirty={vi.fn()} cleared={vi.fn()} />)
  fireEvent.click(screen.getByText('清除全部数据'))
  expect(await screen.findByText(/42 条记录/)).toBeTruthy()
  fireEvent.click(screen.getByText('取消'))
  expect(write).not.toHaveBeenCalled()
})
