import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { App } from '../src/App'
export const empty = {
  version: 3,
  personas: [],
  bindings: [],
  host_meta: {
    platforms: [],
    base_personas: [],
    chat_models: [],
    decision_models: [],
    memory_sources: [],
  },
  settings: { enabled: true },
  diagnostics: [],
}
test('指定评估模型失效时服务状态为待配置', async () => {
  vi.stubGlobal('AstrBotPluginView',{ready:async()=>{},apiPost:async()=>({ok:true,data:{...empty, settings:{...empty.settings,eval_model_mode:'decision',eval_model_id:'missing'},host_meta:{...empty.host_meta,chat_models:[{id:'m',name:'模型'}]}}})})
  vi.stubGlobal('scrollTo',vi.fn())
  render(<App />)
  expect(await screen.findByText('待配置')).toBeTruthy()
})

test('首次打开只展示创建入口，绑定页能直接返回新建，重复点当前页不会丢草稿', async () => {
  vi.stubGlobal('AstrBotPluginView', { apiPost: async () => ({ ok: true, data: empty }), ready: async () => {} })
  vi.stubGlobal('scrollTo', vi.fn())
  render(<App />)
  await screen.findByText('新建反差人格')
  expect(screen.queryByText('已绑定')).toBeNull()
  fireEvent.click(screen.getByText('场景绑定'))
  expect(screen.queryByText('添加私聊绑定')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '新建反差人格' }))
  expect(screen.getByLabelText(/人格名称/)).toBeTruthy()
  fireEvent.click(screen.getByText('插件设置'))
  fireEvent.click(screen.getByRole('switch', { name: '启用反差' }))
  fireEvent.click(document.querySelector('nav [aria-current="page"]')!)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('switch', { name: '启用反差' }).getAttribute('aria-checked')).toBe('false')
})

test('导航保护草稿，冲突保留输入且提交原始版本，重复点击不重复保存', async () => {
  const apiPost = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, data: empty })
    .mockResolvedValue({ ok: false, error: { code: 'version_conflict' } })
  vi.stubGlobal('AstrBotPluginView', { apiPost, ready: async () => {} })
  vi.stubGlobal('scrollTo', vi.fn())
  render(<App />)
  fireEvent.click(await screen.findByText('新建反差人格'))
  const name = screen.getByLabelText(/人格名称/)
  fireEvent.change(name, { target: { value: '雨' } })
  fireEvent.change(screen.getByLabelText(/反差人格正文/), { target: { value: '测试' } })
  fireEvent.click(screen.getByText('场景绑定'))
  fireEvent.click(screen.getByText('取消'))
  fireEvent.click(screen.getByText('保存更改'))
  const confirm = screen.getByRole('button', { name: '确认保存' })
  fireEvent.click(confirm)
  fireEvent.click(confirm)
  expect((await screen.findByRole('alert')).textContent).toContain('草稿已保留')
  expect(apiPost).toHaveBeenCalledTimes(2)
  expect(apiPost).toHaveBeenLastCalledWith(
    'api',
    expect.objectContaining({ version: 3, request_id: expect.any(String), action: 'persona.create' }),
  )
  fireEvent.click(screen.getByText('取消'))
  expect((name as HTMLInputElement).value).toBe('雨')
})

test('刷新返回时新输入的草稿仍保留，切走仍须确认', async () => {
  let finish!: () => void
  const apiPost = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, data: empty })
    .mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ ok: true, data: { ...empty, version: 4 } })
        }),
    )
  vi.stubGlobal('AstrBotPluginView', { apiPost, ready: async () => {} })
  vi.stubGlobal('scrollTo', vi.fn())
  render(<App />)
  fireEvent.click(await screen.findByText('新建反差人格'))
  fireEvent.click(screen.getByLabelText('刷新数据'))
  await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2))
  fireEvent.change(screen.getByLabelText(/人格名称/), { target: { value: '未提交' } })
  await act(async () => finish())
  expect((screen.getByLabelText(/人格名称/) as HTMLInputElement).value).toBe('未提交')
  fireEvent.click(screen.getByText('场景绑定'))
  expect(screen.getByText('放弃更改')).toBeTruthy()
})

test('同页放弃更改会丢弃表单，再次输入后恢复离开确认', async () => {
  vi.stubGlobal('AstrBotPluginView', {
    apiPost: async () => ({ ok: true, data: empty }),
    ready: async () => {},
  })
  vi.stubGlobal('scrollTo', vi.fn())
  render(<App />)
  fireEvent.click(await screen.findByText('新建反差人格'))
  const name = () => screen.getByLabelText(/人格名称/) as HTMLInputElement
  fireEvent.change(name(), { target: { value: '旧草稿' } })
  fireEvent.click(screen.getByLabelText('新建人格'))
  fireEvent.click(screen.getByText('放弃更改'))
  expect(name().value).toBe('')
  fireEvent.change(name(), { target: { value: '新草稿' } })
  fireEvent.click(screen.getByText('场景绑定'))
  expect(screen.getByText('放弃更改')).toBeTruthy()
})

test('主导航保留五个入口，点击服务状态直达运行诊断', async () => {
  const withDiag = {
    ...empty,
    diagnostics: [{ status: 'error', message: '检测到兼容异常' }],
    personas: [
      {
        id: 'p1',
        name: '霜月',
        body: '正文',
        fixed_settings: '',
        base_persona_id: 'b1',
        examples: [],
        example_mode: 'follow_persona',
        example_stage: 'full',
        content_revision: 1,
        growth: {
          x: 65,
          h: 50,
          c: 20,
          trend: 'up',
          initial: { x: 50, h: 50, c: 0, trend: 'flat' },
          progress_revision: 1,
          enabled: true,
          difficulty: 'normal',
          min_degree: 1,
          max_degree: 100,
          direction: 'both',
          completion_threshold: null,
          guide: '',
          protection_enabled: false,
          completion_active: false,
          protected_x_floor: null,
          protected_h_floor: null,
          paused_reason: null,
          access_mode: 'all',
          access_members: [],
          default_weight: 1,
          member_weights: [],
        },
        fusion_cache: {
          status: 'ready',
          source: 'fusion',
          last_error: null,
          updated_at: 1000,
          fused_x: 65,
        },
      },
    ],
    host_meta: {
      ...empty.host_meta,
      base_personas: [{ id: 'b1', name: '基础', body: '原', examples: [] }],
      chat_models: [{ id: 'm1', name: 'Model 1' }],
      decision_models: [{ id: 'd1', name: 'Decision 1' }],
    },
  }
  const apiPost = vi.fn(async (_, { action }) => {
    if (action === 'snapshot') return { ok: true, data: withDiag }
    if (action === 'growth.logs') return { ok: true, data: { records: [], sources: [], event_types: [] } }
    return { ok: true, data: withDiag }
  })
  vi.stubGlobal('AstrBotPluginView', { apiPost, ready: async () => {} })
  vi.stubGlobal('scrollTo', vi.fn())
  render(<App />)

  await screen.findByRole('button', { name: '插件设置' })
  const navButtons = Array.from(document.querySelectorAll('#rail nav button')).map((b) => b.textContent)
  expect(navButtons).toEqual(['反差人格', '场景绑定', '养成配置', '运行记录', '插件设置'])

  // 点击侧边栏服务状态直达运行诊断
  fireEvent.click(document.querySelector('#rail .service')!)
  const diagTab = screen.getByRole('tab', { name: /运行诊断/ })
  expect(diagTab.getAttribute('aria-selected')).toBe('true')
  expect(screen.getByText('检测到兼容异常')).toBeTruthy()
  expect(screen.getByRole('heading', { name: '融合缓存' })).toBeTruthy()

  // 切回养成记录可见 4 项共同进度指标与曲线区
  fireEvent.click(screen.getByRole('tab', { name: '养成记录' }))
  expect(screen.getByText('65%')).toBeTruthy()
  expect(screen.getByText('习惯值')).toBeTruthy()
  expect(screen.getByText('习惯牢固度')).toBeTruthy()
  expect(screen.getByText('近期变化')).toBeTruthy()
  expect(await screen.findByText('共同进度曲线')).toBeTruthy()
})

test('零人格时点击服务状态仍可直达运行诊断', async () => {
  const apiPost = vi.fn().mockResolvedValue({
    ok: true,
    data: { ...empty, diagnostics: [{ status: 'error', message: '尚未配置聊天模型' }] },
  })
  vi.stubGlobal('AstrBotPluginView', { apiPost, ready: async () => {} })
  vi.stubGlobal('scrollTo', vi.fn())
  render(<App />)

  await screen.findByRole('button', { name: '插件设置' })
  fireEvent.click(document.querySelector('#rail .service')!)
  expect(screen.getByRole('tab', { name: /运行诊断/ }).getAttribute('aria-selected')).toBe('true')
  expect(screen.getByText('尚未配置聊天模型')).toBeTruthy()
  expect(screen.getByRole('heading', { name: '融合缓存' })).toBeTruthy()
})

test('缺少聊天模型时侧栏与运行诊断统一显示待配置，配置后显示服务正常', async () => {
  vi.stubGlobal('AstrBotPluginView', {
    apiPost: vi.fn().mockResolvedValue({ ok: true, data: empty }),
    ready: async () => {},
  })
  vi.stubGlobal('scrollTo', vi.fn())
  const { unmount } = render(<App />)

  await screen.findByRole('button', { name: '插件设置' })
  const railStatus = document.querySelector('#rail .service')!
  expect(railStatus.textContent).toContain('待配置')
  expect(railStatus.querySelector('.dot.amber')).toBeTruthy()
  fireEvent.click(railStatus)
  expect(screen.getAllByText('待配置').length).toBeGreaterThanOrEqual(2)
  expect(screen.getByText('未检测到聊天模型，请在 AstrBot 配置后刷新。')).toBeTruthy()
  expect(screen.queryByText('服务正常')).toBeNull()
  unmount()

  vi.stubGlobal('AstrBotPluginView', {
    apiPost: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        ...empty,
        host_meta: { ...empty.host_meta, chat_models: [{ id: 'm1', name: 'Model 1' }] },
      },
    }),
    ready: async () => {},
  })
  render(<App />)
  await screen.findByRole('button', { name: '插件设置' })
  const healthyRail = document.querySelector('#rail .service')!
  expect(healthyRail.textContent).toContain('服务正常')
  expect(healthyRail.querySelector('.dot.on')).toBeTruthy()
  fireEvent.click(healthyRail)
  expect(screen.getAllByText('服务正常').length).toBeGreaterThanOrEqual(2)
})
