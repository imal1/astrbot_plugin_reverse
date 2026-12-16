import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { App } from '../src/App'
import { Preview } from '../src/Preview'
import { stageOf } from '../src/Fusion'
import { Editor } from '../src/Editor'
import type { Persona, PreviewResult } from '../src/types'
const p = {
  name: '秋天',
  id: 'p',
  body: '云',
  base_persona_id: 'b',
  growth: { x: 73.6, progress_revision: 3 },
  content_revision: 9,
  fusion_cache: { source: 'reverse', status: 'not_needed' },
} as Persona
const click = (text: string) => fireEvent.click(screen.getByRole('button', { name: text }))
test('六档跟随区间，精确进度下普通保存不传档位，示例缺少任意一方保留草稿', async () => {
  expect([1, 20, 40, 60, 79.9, 80, 100].map((n) => stageOf(n))).toEqual([
    'subtle',
    'emerging',
    'half_hidden',
    'revealing',
    'revealing',
    'unmasked',
    'full',
  ])
  const write = vi.fn().mockResolvedValue({})
  render(<Editor persona={p} write={write} />)
  expect(screen.getByText(/73.6%/)).toBeTruthy()
  click('添加问答')
  click('保存更改')
  expect(screen.getByRole('alert').textContent).toContain('问答')
  for (const field of ['用户 1', '助手 1'])
    fireEvent.change(screen.getByLabelText(field), { target: { value: field } })
  click('保存更改')
  click('确认保存')
  await act(async () => {})
  expect(write.mock.calls[0][0]).toBe('persona.update')
  expect(write.mock.calls[0][1]).not.toHaveProperty('stage')
  expect(write.mock.calls[0][1]).not.toHaveProperty('growth')
})
test.each(['impact', 'growth.set_stage'])(
  '编辑页选档在 %s 冲突后保留正文和档位，重新核对再保存',
  async (at) => {
    const changed = at === 'growth.set_stage'
    const current = {
      ...p,
      body: changed ? '其他管理员的正文' : p.body,
      content_revision: changed ? 10 : 9,
      growth: { ...p.growth, progress_revision: 4 },
    }
    let conflict = true,
      synced = false
    const apiPost = vi.fn(async (_, { action }) => {
      if (action === 'snapshot') {
        synced = !conflict
        return {
          ok: true,
          data: {
            version: synced && changed ? 2 : 1,
            settings: { enabled: true },
            diagnostics: [],
            bindings: [],
            personas: [synced ? current : p],
            host_meta: { base_personas: [{ id: 'b', examples: [] }] },
          },
        }
      }
      if (action === at && conflict) {
        conflict = false
        return { ok: false, error: { code: 'version_conflict', field: 'version' } }
      }
      if (action === 'impact')
        return {
          ok: true,
          data: { impact_id: synced ? 'new' : 'old', scenes: [], targets: 0, rules: 0 },
        }
      return { ok: false, error: { message: '测试已收到提交' } }
    })
    vi.stubGlobal('AstrBotPluginView', { apiPost, ready: async () => {} })
    vi.stubGlobal('scrollTo', vi.fn())
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }))
    fireEvent.change(screen.getByLabelText(/反差人格正文/), { target: { value: '本地正文' } })
    fireEvent.change(screen.getByLabelText('反差档位'), { target: { value: 'full' } })
    click('保存更改')
    const confirm = () => screen.findByRole('button', { name: '确认保存' })
    if (changed) fireEvent.click(await confirm())
    fireEvent.click(await screen.findByRole('button', { name: '同步最新数据并重新预览' }))
    const retry = await confirm()
    expect(screen.getByDisplayValue('本地正文')).toBeTruthy()
    expect((screen.getByLabelText('反差档位') as HTMLSelectElement).value).toBe('full')
    const writes = () => apiPost.mock.calls.filter(([, r]) => r.action === 'growth.set_stage')
    const preview = apiPost.mock.calls.filter(([, r]) => r.action === 'impact').at(-1)?.[1]
      .payload.payload
    expect(preview).toMatchObject({
      stage: 'full',
      progress_revision: 4,
      draft: { body: '本地正文', content_revision: current.content_revision },
    })
    if (changed) {
      expect(screen.getByText(/其他管理员的正文/)).toBeTruthy()
      fireEvent.click(retry)
      await screen.findByText('请先核对最新配置。')
      fireEvent.click(screen.getByRole('checkbox', { name: /已核对/ }))
    }
    expect(writes()).toHaveLength(changed ? 1 : 0)
    fireEvent.click(retry)
    await screen.findByText('测试已收到提交')
    expect(writes().at(-1)?.[1]).toMatchObject({
      version: changed ? 2 : 1,
      payload: { ...preview, impact_id: 'new' },
    })
  },
)
test.each([
  ['带基础人格', 'b'],
  ['独立人格', null],
] as const)(
  '编辑页普通保存（%s）遇冲突可同步并核对差异，取消与未勾选不覆盖，保存不改档位和进度',
  async (_, baseId) => {
    const initial = {
      ...p,
      base_persona_id: baseId,
      fixed_settings: '初始固定设定',
      growth: {
        ...p.growth,
        x: 73.6,
        h: 68.4,
        c: 25,
        trend: 'flat',
        progress_revision: 3,
        enabled: Boolean(baseId),
      },
    } as Persona
    const current = {
      ...initial,
      body: '其他管理员的正文',
      fixed_settings: '并发固定设定',
      content_revision: 10,
    } as Persona
    const newer = {
      ...current,
      body: '第三次并发的正文',
      content_revision: 11,
    } as Persona
    const saved = {
      ...newer,
      body: '本地正文',
      fixed_settings: '初始固定设定',
      content_revision: 12,
    } as Persona
    let serverVersion = 1
    let serverPersona = initial
    const snapshot = (version: number, persona: Persona) => ({
      ok: true,
      data: {
        version,
        selected_id: persona.id,
        settings: { enabled: true },
        diagnostics: [],
        bindings: [],
        personas: [persona],
        host_meta: {
          base_personas: baseId ? [{ id: 'b', name: '原生基础', body: '原', examples: [] }] : [],
        },
      },
    })
    const apiPost = vi.fn(async (_, req) => {
      if (req.action === 'snapshot') return snapshot(serverVersion, serverPersona)
      if (req.action === 'persona.update') {
        if (req.version === 1) {
          serverVersion = 2
          serverPersona = current
          return { ok: false, error: { code: 'version_conflict', field: 'version' } }
        }
        if (req.version === 2) {
          serverVersion = 3
          serverPersona = newer
          return { ok: false, error: { code: 'version_conflict', field: 'version' } }
        }
        if (req.version === 3 && req.payload.content_revision === 11) {
          serverVersion = 4
          serverPersona = saved
          return snapshot(4, saved)
        }
        return { ok: false, error: { code: 'version_conflict', field: 'version' } }
      }
      return { ok: false, error: { message: 'unexpected action ' + req.action } }
    })
    vi.stubGlobal('AstrBotPluginView', { apiPost, ready: async () => {} })
    vi.stubGlobal('scrollTo', vi.fn())
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '编辑' }))
    fireEvent.change(screen.getByLabelText(/反差人格正文/), { target: { value: '本地正文' } })
    click('保存更改')
    const confirm = () => screen.findByRole('button', { name: '确认保存' })
    fireEvent.click(await confirm())
    await screen.findByRole('button', { name: '同步最新数据并核对' })
    expect(screen.getByText(/已保留人格草稿。/)).toBeTruthy()
    click('取消')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByDisplayValue('本地正文')).toBeTruthy()
    const writes = () => apiPost.mock.calls.filter(([, r]) => r.action === 'persona.update')
    expect(writes()).toHaveLength(1)
    click('保存更改')
    fireEvent.click(await confirm())
    fireEvent.click(await screen.findByRole('button', { name: '同步最新数据并核对' }))
    const retry = await confirm()
    expect(writes()).toHaveLength(2)
    expect(apiPost.mock.calls.filter(([, r]) => r.action === 'snapshot')).toHaveLength(2)
    expect(apiPost.mock.calls.filter(([, r]) => r.action === 'impact')).toHaveLength(0)
    expect(apiPost.mock.calls.filter(([, r]) => r.action === 'growth.set_stage')).toHaveLength(0)
    expect(screen.getByDisplayValue('本地正文')).toBeTruthy()
    expect(screen.getByText(/其他管理员的正文/)).toBeTruthy()
    expect(screen.getByText(/并发固定设定/)).toBeTruthy()
    if (baseId) {
      expect((screen.getByLabelText('反差档位') as HTMLSelectElement).value).toBe('')
      expect(screen.getByText(/保留当前.*73\.6%/)).toBeTruthy()
    }
    fireEvent.click(retry)
    await screen.findByText('请先核对最新配置。')
    expect(writes()).toHaveLength(2)
    click('取消')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(writes()).toHaveLength(2)
    expect(screen.getByDisplayValue('本地正文')).toBeTruthy()
    click('保存更改')
    const retryAfterCancel = await confirm()
    expect(screen.getByText(/其他管理员的正文/)).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /已核对/ }))
    // 勾选后再次遭遇连续冲突，再次同步后必须重置勾选状态并展示最新差异
    fireEvent.click(retryAfterCancel)
    fireEvent.click(await screen.findByRole('button', { name: '同步最新数据并核对' }))
    const retrySecond = await confirm()
    expect(screen.getByText(/第三次并发的正文/)).toBeTruthy()
    expect((screen.getByRole('checkbox', { name: /已核对/ }) as HTMLInputElement).checked).toBe(
      false,
    )
    fireEvent.click(retrySecond)
    await screen.findByText('请先核对最新配置。')
    expect(writes()).toHaveLength(3)
    fireEvent.click(screen.getByRole('checkbox', { name: /已核对/ }))
    fireEvent.click(retrySecond)
    await screen.findByText('操作已成功保存')
    expect(writes()).toHaveLength(4)
    const finalWrite = writes().at(-1)?.[1]
    expect(finalWrite).toMatchObject({
      version: 3,
      action: 'persona.update',
      payload: {
        id: 'p',
        body: '本地正文',
        base_persona_id: baseId,
        content_revision: 11,
      },
    })
    expect(finalWrite.payload).not.toHaveProperty('stage')
    expect(finalWrite.payload).not.toHaveProperty('growth')
    expect(finalWrite.payload).not.toHaveProperty('progress_revision')
    expect(finalWrite.payload).not.toHaveProperty('impact_id')
    if (baseId) {
      expect((screen.getByLabelText('反差档位') as HTMLSelectElement).value).toBe('')
      expect(screen.getByText(/保留当前.*73\.6%/)).toBeTruthy()
    }
  },
  15_000,
)
test('草稿切独立与已有失效基础人格普通编辑可同步，切向失效基础人格或选档仍拒绝同步', async () => {
  const makeApi = (initialBase: string | null, latestBase: string | null) => {
    const initial = { ...p, base_persona_id: initialBase, content_revision: 9 } as Persona
    const latest = {
      ...initial,
      base_persona_id: latestBase,
      body: '其他管理员的正文',
      content_revision: 10,
    } as Persona
    let conflicted = false
    return vi.fn(async (_, req) => {
      if (req.action === 'snapshot') {
        return {
          ok: true,
          data: {
            version: conflicted ? 2 : 1,
            settings: { enabled: true },
            diagnostics: [],
            bindings: [],
            personas: [conflicted ? latest : initial],
            host_meta: {
              base_personas: conflicted
                ? []
                : [{ id: 'b', name: '原生基础', body: '原', examples: [] }],
            },
          },
        }
      }
      if (req.action === 'persona.update' && req.version !== 2) {
        conflicted = true
        return { ok: false, error: { code: 'version_conflict', field: 'version' } }
      }
      if (req.action === 'impact') {
        conflicted = true
        return { ok: false, error: { code: 'version_conflict', field: 'version' } }
      }
      return {
        ok: true,
        data: {
          version: 3,
          selected_id: 'p',
          settings: { enabled: true },
          diagnostics: [],
          bindings: [],
          personas: [{ ...latest, ...req.payload, content_revision: 11 }],
          host_meta: { base_personas: [] },
        },
      }
    })
  }
  vi.stubGlobal('scrollTo', vi.fn())

  // 1. 原引用基础人格 b 已失效，但草稿已切为独立人格，允许同步并展示差异
  const apiStandalone = makeApi('b', 'b')
  vi.stubGlobal('AstrBotPluginView', { apiPost: apiStandalone, ready: async () => {} })
  const first = render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: '编辑' }))
  fireEvent.change(screen.getByLabelText(/基础人格/), { target: { value: '' } })
  fireEvent.change(screen.getByLabelText(/反差人格正文/), { target: { value: '独立草稿' } })
  click('保存更改')
  fireEvent.click(await screen.findByRole('button', { name: '确认保存' }))
  fireEvent.click(await screen.findByRole('button', { name: '同步最新数据并核对' }))
  const retry = await screen.findByRole('button', { name: '确认保存' })
  expect(screen.getByText(/其他管理员的正文/)).toBeTruthy()
  expect(screen.getByText(/本地草稿\s+独立使用/)).toBeTruthy()
  fireEvent.click(screen.getByRole('checkbox', { name: /已核对/ }))
  fireEvent.click(retry)
  await screen.findByText('操作已成功保存')
  const writes = apiStandalone.mock.calls.filter(([, r]) => r.action === 'persona.update')
  expect(writes.at(-1)?.[1]).toMatchObject({
    version: 2,
    payload: { id: 'p', body: '独立草稿', base_persona_id: null, content_revision: 10 },
  })
  first.unmount()

  // 2. 已有基础人格 b 失效，普通编辑未改动引用（对齐 validation.py:67），仍可同步核对并保存
  const apiKeepBroken = makeApi('b', 'b')
  vi.stubGlobal('AstrBotPluginView', { apiPost: apiKeepBroken, ready: async () => {} })
  const second = render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: '编辑' }))
  fireEvent.change(screen.getByLabelText(/反差人格正文/), { target: { value: '未改引用正文' } })
  click('保存更改')
  fireEvent.click(await screen.findByRole('button', { name: '确认保存' }))
  fireEvent.click(await screen.findByRole('button', { name: '同步最新数据并核对' }))
  const retryBroken = await screen.findByRole('button', { name: '确认保存' })
  expect(screen.getByText(/其他管理员的正文/)).toBeTruthy()
  fireEvent.click(screen.getByRole('checkbox', { name: /已核对/ }))
  fireEvent.click(retryBroken)
  await screen.findByText('操作已成功保存')
  second.unmount()

  // 3. 草稿切换引用到已失效的基础人格 b，拒绝同步并保留草稿
  const apiSwitchBroken = makeApi(null, null)
  vi.stubGlobal('AstrBotPluginView', { apiPost: apiSwitchBroken, ready: async () => {} })
  const third = render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: '编辑' }))
  fireEvent.change(screen.getByLabelText(/基础人格/), { target: { value: 'b' } })
  fireEvent.change(screen.getByLabelText(/反差人格正文/), { target: { value: '切换失效引用' } })
  click('保存更改')
  fireEvent.click(await screen.findByRole('button', { name: '确认保存' }))
  fireEvent.click(await screen.findByRole('button', { name: '同步最新数据并核对' }))
  await screen.findByText('人格或基础人格已不可用。草稿已保留，请核对后再试。')
  click('取消')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByDisplayValue('切换失效引用')).toBeTruthy()
  third.unmount()

  // 4. 选档保存（需要有效基础人格）遇基础人格失效，拒绝同步并保留草稿
  const apiStageBroken = makeApi('b', 'b')
  vi.stubGlobal('AstrBotPluginView', { apiPost: apiStageBroken, ready: async () => {} })
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: '编辑' }))
  fireEvent.change(screen.getByLabelText(/反差人格正文/), { target: { value: '选档失效正文' } })
  fireEvent.change(screen.getByLabelText('反差档位'), { target: { value: 'full' } })
  click('保存更改')
  fireEvent.click(await screen.findByRole('button', { name: '同步最新数据并重新预览' }))
  await screen.findByText('人格或基础人格已不可用。草稿已保留，请核对后再试。')
  click('取消')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByDisplayValue('选档失效正文')).toBeTruthy()
}, 15_000)
test('反差人格独立使用时禁用对话示例，仍可核对并重新启用已有问答', async () => {
  const write = vi.fn().mockResolvedValue({})
  const examples = [{ user: '提问', assistant: '回答' }]
  render(
    <Editor
      persona={{ ...p, base_persona_id: null, example_mode: 'disabled', examples }}
      write={write}
    />,
  )
  expect(screen.getByText(/已禁用对话示例/)).toBeTruthy()
  expect(screen.getByDisplayValue('提问')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('示例来源'), { target: { value: 'follow_persona' } })
  click('保存更改')
  click('确认保存')
  await act(async () => {})
  expect(write.mock.calls[0][1]).toMatchObject({ example_mode: 'follow_persona', examples })
})
test('切档时丢弃上一档迟到结果，仅传预览值，原文不渲染为 HTML', async () => {
  let late!: (r: Partial<PreviewResult>) => void
  const inspect = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          late = r
        }),
    )
    .mockResolvedValue({
      source: 'reverse',
      body: '新的正文',
      examples: [],
      reverse_count: 0,
      base_count: 0,
    })
  render(
    <Preview
      draft={{ body: '<img src="a">', base_persona_id: 'b' }}
      value={73.654321}
      onClose={vi.fn()}
      inspect={inspect}
    />,
  )
  click('融合结果')
  expect(screen.getByText(/73.65%/)).toBeTruthy()
  expect(inspect.mock.calls[0][0].value).toBe(73.654321)
  fireEvent.change(screen.getByLabelText('预览档位'), { target: { value: 'full' } })
  expect(await screen.findByText('新的正文')).toBeTruthy()
  expect(inspect.mock.calls[1][0].preview_stage).toBe('full')
  await act(async () => late({ body: '旧结果', examples: [] }))
  expect(screen.queryByText('旧结果')).toBeNull()
  click('原文对照')
  expect(screen.getByText('<img src="a">')).toBeTruthy()
  expect(document.querySelector('img')).toBeNull()
})
