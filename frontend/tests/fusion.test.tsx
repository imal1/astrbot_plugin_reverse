import { act, fireEvent, render, screen } from '@testing-library/react'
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
