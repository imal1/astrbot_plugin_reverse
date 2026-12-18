import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { App } from '../src/App'
import { GrowthPage } from '../src/Growth'
import { Records } from '../src/Records'
import type { Snapshot, Persona } from '../src/types'
const after = { x: 92, h: 78, c: 43, trend: 'flat' }
const persona = {
  id: 'p',
  name: '月',
  base_persona_id: 'b',
  content_revision: 2,
  fusion_cache: { status: 'ready' },
  growth: {
    ...after,
    max_degree: 100,
    min_degree: 1,
    access_mode: 'all',
    access_members: [],
    member_weights: [],
    default_weight: 1,
    guide: '',
    completion_threshold: 80,
    progress_revision: 7,
    enabled: false,
    protection_enabled: true,
    completion_active: false,
  },
} as unknown as Persona
const state = {
  bindings: [],
  personas: [persona],
  host_meta: { platforms: [], base_personas: [{ id: 'b' }] },
} as unknown as Snapshot
function mock() {
  const apiPost = vi.fn().mockImplementation((_, { action }) =>
    Promise.resolve({
      ok: true,
      data:
        action === 'impact'
          ? {
              impact_id: 'first',
              rules: 0,
              targets: 0,
              scenes: [],
              progress: after,
              completion_active: false,
            }
          : {
              records: [
                {
                  timestamp: 10000,
                  source: '群',
                  target: '月',
                  direction: 'down',
                  delta: 0,
                  reason: '保护已启用',
                  after,
                  before: after,
                },
              ],
              sources: ['群'],
              event_types: [],
            },
    }),
  )
  vi.stubGlobal('AstrBotPluginView', { ready: async () => {}, apiPost })
  return apiPost
}
test('切换养成页签保留还未添加的成员 ID', () => {
  const p = {...persona, growth:{...persona.growth, access_mode:'whitelist' as const}}
  render(<GrowthPage sync={vi.fn()} state={{...state,host_meta:{...state.host_meta,platforms:[{platform:'qq',platform_instance_id:'one'}]}}} persona={p} write={vi.fn()} dirty={vi.fn()} open={vi.fn()} />)
  fireEvent.click(screen.getByRole('tab',{name:'参与成员'}))
  fireEvent.change(screen.getAllByLabelText('账号 ID')[0],{target:{value:'123'}})
  fireEvent.click(screen.getByRole('tab',{name:'养成规则'}))
  fireEvent.click(screen.getByRole('tab',{name:'参与成员'}))
  expect((screen.getAllByLabelText('账号 ID')[0] as HTMLInputElement).value).toBe('123')
})

test('选择超出范围的档位前就能看到限制，撤销选档不提交进度', () => {
  const dirty = vi.fn()
  const p = { ...persona, growth: { ...persona.growth, min_degree: 20, max_degree: 95 } }
  render(<GrowthPage sync={vi.fn()} state={state} persona={p} write={vi.fn()} dirty={dirty} open={vi.fn()} />)
  fireEvent.click(screen.getByRole('tab', {name:'手动换档'}))
  expect(screen.getByRole('button', {name:/完全反差/}).hasAttribute('disabled')).toBe(true)
  const stage = screen.getByRole('button', {name:/中等反差/})
  fireEvent.click(stage)
  expect(screen.getByText(/基础人格和反差设定共同影响/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /强烈反差/ }))
  expect(screen.getByText(/极少表现出基础人格的特点/)).toBeTruthy()
  expect(dirty).toHaveBeenLastCalledWith(true)
  fireEvent.click(screen.getByText('撤销选档'))
  expect(dirty).toHaveBeenLastCalledWith(false)
  expect(screen.getByText('应用所选档位').hasAttribute('disabled')).toBe(true)
})

test('3 个分段 Tab 聚焦单区编辑，空白名单提示与权重默认收起，分区写入不提交其他草稿', async () => {
  mock()
  const write = vi.fn().mockResolvedValue(state)
  const viewRecords = vi.fn()
  render(
    <GrowthPage
      sync={vi.fn()}
      state={state}
      persona={persona}
      write={write}
      dirty={vi.fn()}
      open={vi.fn()}
      viewRecords={viewRecords}
    />,
  )

  // 顶部精简状态摘要条 + 3 个分段 Tab
  expect(screen.getByRole('region', { name: '当前养成进度' })).toBeTruthy()
  const tabs = screen.getAllByRole('tab').map((t) => t.textContent)
  expect(tabs).toEqual(['养成规则', '参与成员', '手动换档'])
  fireEvent.click(screen.getByRole('button', { name: '查看记录' }))
  expect(viewRecords).toHaveBeenCalledOnce()

  // 在「养成规则」填写草稿后切到「参与成员」
  fireEvent.change(screen.getByLabelText('评估条件'), { target: { value: '测试引导' } })
  fireEvent.click(screen.getByRole('tab', { name: '参与成员' }))
  expect(screen.getByText(/成员影响权重/).closest('details')?.open).toBe(false)
  fireEvent.change(screen.getByLabelText('参与范围'), { target: { value: 'whitelist' } })
  expect(screen.getByText(/所有人的互动都不计入养成/)).toBeTruthy()
  fireEvent.click(screen.getByText('保存成员设置'))
  fireEvent.click(await screen.findByRole('button', { name: '确认保存' }))
  await waitFor(() => expect(write).toHaveBeenCalledOnce())
  expect(write.mock.calls[0][1]).toMatchObject({
    access_mode: 'whitelist',
    impact_id: 'first',
    progress_revision: 7,
    content_revision: 2,
  })
  expect(write.mock.calls[0][1]).not.toHaveProperty('guide')

  // 切回「养成规则」草稿依然保留
  fireEvent.click(screen.getByRole('tab', { name: /养成规则/ }))
  expect(screen.getByDisplayValue('测试引导')).toBeTruthy()
})
test('影响变化后保留名单草稿，重新预览带回新的确认标识', async () => {
  const api = mock()
  const write = vi.fn().mockRejectedValueOnce(new Error('请重新确认')).mockResolvedValue(state)
  render(
    <GrowthPage
      sync={vi.fn()}
      state={state}
      persona={persona}
      write={write}
      dirty={vi.fn()}
      open={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('tab', { name: '参与成员' }))
  fireEvent.change(screen.getByLabelText('参与范围'), { target: { value: 'whitelist' } })
  const save = async () => {
    fireEvent.click(screen.getByText('保存成员设置'))
    fireEvent.click(await screen.findByRole('button', { name: '确认保存' }))
  }
  await save()
  await screen.findByText('请重新确认')
  fireEvent.click(screen.getByText('取消'))
  expect(screen.getByText(/所有人的互动都不计入养成/)).toBeTruthy()
  api.mockResolvedValueOnce({
    ok: true,
    data: { impact_id: 'second', scenes: [], targets: 0, rules: 0, progress: { ...after, x: 93 } },
  })
  await save()
  await waitFor(() => expect(write).toHaveBeenCalledTimes(2))
  expect(write.mock.calls[1][1]).toMatchObject({ impact_id: 'second', access_mode: 'whitelist' })
})
test.each(['impact', 'growth.update_config'])(
  '%s 冲突后保留各区草稿，同步新版本并重新确认',
  async (at) => {
    const initial = {
      ...state,
      version: 3,
      settings: { enabled: true },
      diagnostics: [],
      personas: [persona],
    }
    const latest = {
      ...initial,
      version: 4,
      personas: [
        { ...persona, id: 'q', name: '另一人格' },
        {
          ...persona,
          content_revision: 3,
          growth: { ...persona.growth, progress_revision: 9, x: 93.123456, difficulty: 'hard' },
        },
      ],
    }
    let synced = false,
      conflict = true
    const apiPost = vi.fn(async (_, { action }) => {
      if (action === 'snapshot') {
        synced = !conflict
        return { ok: true, data: synced ? latest : initial }
      }
      if (action === at && conflict) {
        conflict = false
        const field = at === 'impact' ? 'version' : 'impact_id'
        return { ok: false, error: { code: 'version_conflict', field } }
      }
      if (action === 'impact')
        return {
          ok: true,
          data: { impact_id: synced ? 'new' : 'old', scenes: [], targets: 0, rules: 0 },
        }
      return { ok: true, data: action === 'growth.logs' ? { records: [] } : latest }
    })
    vi.stubGlobal('AstrBotPluginView', { apiPost, ready: async () => {} })
    vi.stubGlobal('scrollTo', vi.fn())
    render(<App />)
    fireEvent.click(await screen.findByText('反差养成', { selector: 'button' }))
    fireEvent.change(screen.getByLabelText('评估条件'), { target: { value: '未提交的引导' } })
    fireEvent.click(screen.getByRole('tab', { name: '参与成员' }))
    fireEvent.change(screen.getByLabelText('参与范围'), { target: { value: 'whitelist' } })
    fireEvent.click(screen.getByText('保存成员设置'))
    const confirm = () => screen.findByRole('button', { name: '确认保存' })
    if (at !== 'impact') fireEvent.click(await confirm())
    fireEvent.click(await screen.findByRole('button', { name: '同步并重新预览' }))
    const retry = await confirm()
    const writes = () => apiPost.mock.calls.filter(([, r]) => r.action === 'growth.update_config')
    expect(writes()).toHaveLength(at === 'impact' ? 0 : 1)
    expect(screen.getByText('93.12%')).toBeTruthy()
    expect(screen.getByText(/有人改过这份档案/)).toBeTruthy()
    fireEvent.click(retry)
    await screen.findByText('养成设置已保存')
    expect(writes().at(-1)?.[1]).toMatchObject({
      version: 4,
      payload: {
        persona_id: 'p',
        content_revision: 3,
        progress_revision: 9,
        impact_id: 'new',
        access_mode: 'whitelist',
      },
    })
    expect(writes().at(-1)?.[1].payload).not.toHaveProperty('guide')
    fireEvent.click(screen.getByRole('tab', { name: /养成规则/ }))
    expect(screen.getByDisplayValue('未提交的引导')).toBeTruthy()
    expect(screen.getByDisplayValue('困难')).toBeTruthy()
    fireEvent.click(screen.getByText('养成记录'))
    expect(screen.getByText('放弃修改')).toBeTruthy()
  },
)

test('确认时进度越界可同步后调整范围，不能跳过校验重试写入', async () => {
  mock()
  const sync = vi.fn().mockResolvedValue(persona)
  const write = vi.fn().mockRejectedValue(
    Object.assign(new Error('范围须包含当前进度。'), {
      code: 'validation_error',
      field: 'min_degree',
    }),
  )
  render(
    <GrowthPage
      sync={sync}
      state={state}
      persona={persona}
      write={write}
      dirty={vi.fn()}
      open={vi.fn()}
    />,
  )
  fireEvent.change(screen.getByLabelText('反差上限 %'), { target: { value: '93' } })
  fireEvent.click(screen.getByText('保存养成规则'))
  fireEvent.click(await screen.findByRole('button', { name: '确认保存' }))
  fireEvent.click(await screen.findByRole('button', { name: '同步进度，重设范围' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(sync).toHaveBeenCalledWith('p')
  expect(write).toHaveBeenCalledOnce()
  expect(screen.getByDisplayValue('93')).toBeTruthy()
})

test('养成页同步时若服务端已改为独立人格仍拒绝覆盖并保留草稿', async () => {
  const initial = {
    ...state,
    version: 3,
    settings: { enabled: true },
    diagnostics: [],
    personas: [persona],
  }
  const standalone = {
    ...initial,
    version: 4,
    personas: [{ ...persona, base_persona_id: null, content_revision: 3 }],
  }
  let conflicted = false
  const apiPost = vi.fn(async (_, { action }) => {
    if (action === 'snapshot') return { ok: true, data: conflicted ? standalone : initial }
    if (action === 'impact') {
      conflicted = true
      return { ok: false, error: { code: 'version_conflict', field: 'version' } }
    }
    return { ok: true, data: { records: [] } }
  })
  vi.stubGlobal('AstrBotPluginView', { apiPost, ready: async () => {} })
  vi.stubGlobal('scrollTo', vi.fn())
  render(<App />)
  fireEvent.click(await screen.findByText('反差养成', { selector: 'button' }))
  fireEvent.change(screen.getByLabelText('评估条件'), { target: { value: '保留养成草稿' } })
  fireEvent.click(screen.getByText('保存养成规则'))
  fireEvent.click(await screen.findByRole('button', { name: '同步并重新预览' }))
  await screen.findByText('找不到档案或基础人格。草稿已保留，请检查后重试。')
  fireEvent.click(screen.getByText('取消'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByDisplayValue('保留养成草稿')).toBeTruthy()
})

test('聚合时间段与互动分开展示，百分比去尾零，图表保留原始精度', async () => {
  const api = mock()
  const entry = {
    timestamp: 120000,
    direction: 'up',
    strength: 0,
    delta: 0.004,
    after: { ...after, x: 92.004, h: 78.123456 },
    before: after,
    threshold: 80.10000001,
    source: '系统',
    target: '月',
  }
  api.mockResolvedValueOnce({
    ok: true,
    data: {
      records: [
        { ...entry, event_type: '时间演变', count: 2, start_timestamp: 60000 },
        { ...entry, event_type: '互动评估', delta: -0.123456, timestamp: 10000 },
      ],
      event_types: [],
      sources: [],
    },
  })
  render(<Records persona={persona} />)
  await screen.findByText('时间演变 · 2 次')
  expect(screen.getByText('互动评估')).toBeTruthy()
  expect(document.body.textContent).toContain(new Date(60000).toLocaleString())
  expect(document.body.textContent).toContain('习惯值 78% → 78.12%')
  expect(document.body.textContent).toContain('养成目标 80.1%')
  expect(screen.getByText('实际变化 0 个百分点')).toBeTruthy()
  expect(screen.getByText('实际变化 -0.12 个百分点')).toBeTruthy()
  expect(document.body.textContent).not.toContain('92.004')
  expect(Number(document.querySelector('circle')?.getAttribute('cy'))).toBeCloseTo(
    172 - 92.004 * 1.52,
    6,
  )
})

test('曲线及明细共用选择，建议下降仍可显示实际无变化', async () => {
  const api = mock()
  render(<Records persona={persona} />)
  await screen.findByText('保护已启用')
  expect(document.querySelectorAll('polyline')).toHaveLength(2)
  expect(screen.getByText(/实际变化 0/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('显示条数'), { target: { value: '50' } })
  await waitFor(() => expect(api.mock.calls.at(-1)?.[1].payload.limit).toBe(50))
})
