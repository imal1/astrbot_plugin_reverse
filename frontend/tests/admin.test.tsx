import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { ImportDialog } from '../src/Sharing'
import { SettingsPage } from '../src/Settings'
import { HistoryInit } from '../src/History'
import type { Snapshot, Draft } from '../src/types'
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
test('彻底清除先列出实际范围，取消保留', async () => {
  const write = vi.fn()
  mock({ personas: 2, bindings: 3, records: 42, caches: 1 })
  render(<SettingsPage state={state} write={write} dirty={vi.fn()} cleared={vi.fn()} />)
  fireEvent.click(screen.getByText('清除全部数据'))
  expect(await screen.findByText(/42 条记录/)).toBeTruthy()
  fireEvent.click(screen.getByText('取消'))
  expect(write).not.toHaveBeenCalled()
})
