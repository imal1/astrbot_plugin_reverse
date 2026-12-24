import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { Editor } from '../src/Editor'
import type { Persona, Snapshot } from '../src/types'

test('新建独立人格时隐藏融合和养成，空白正文阻止保存并保留草稿', () => {
  render(<Editor />)
  expect(screen.queryByText('反差档位')).toBeNull()
  expect(screen.queryByText('启用自动养成')).toBeNull()
  const name = screen.getByLabelText(/档案名/)
  fireEvent.change(name, { target: { value: '小雨' } })
  fireEvent.change(screen.getByLabelText(/反差设定/), { target: { value: '   ' } })
  fireEvent.click(screen.getByRole('button', { name: '保存档案' }))
  expect(screen.getByRole('alert').textContent).toContain('反差设定')
  expect((name as HTMLInputElement).value).toBe('小雨')
})

test('档案名超长时说明限制，并定位到原输入框', () => {
  render(<Editor />)
  const name = screen.getByLabelText(/档案名/)
  fireEvent.change(name, { target: { value: '秋'.repeat(25) } })
  fireEvent.click(screen.getByRole('button', { name: '保存档案' }))
  expect(screen.getByRole('alert').textContent).toBe('档案名最多 24 字，请缩短一点。')
  expect(document.activeElement).toBe(name)
})

const state = {
  host_meta: {
    chat_models: [{ id: 'alpha', name: '聊天甲' }, { id: 'beta', name: '聊天乙' }],
    decision_models: [{ id: 'decision', name: '只供决策' }],
    base_personas: [],
  },
  settings: { enabled: true },
} as unknown as Snapshot

test('新档案默认走通用模型，选择专用模型后试聊和保存使用同一份草稿', async () => {
  const write = vi.fn().mockResolvedValue({ selected_id: 'p' })
  const apiPost = vi.fn().mockResolvedValue({ ok: true, data: { reply: '收到', examples: [], body: '冷静', source: 'reverse' } })
  vi.stubGlobal('AstrBotPluginView', { ready: async () => {}, apiPost })
  render(<Editor state={state} write={write} />)
  const model = screen.getByLabelText(/专用模型/) as HTMLSelectElement
  expect(model.value).toBe('')
  expect(model.selectedOptions[0].textContent).toContain('通用模型')
  expect(screen.queryByText('只供决策')).toBeNull()
  expect(screen.getByText(/反差人格推荐使用无审查机制的模型/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText(/档案名/), { target: { value: '小雨' } })
  fireEvent.change(screen.getByLabelText(/反差设定/), { target: { value: '冷静' } })
  fireEvent.change(model, { target: { value: 'alpha' } })
  fireEvent.click(screen.getByRole('button', { name: '试聊' }))
  fireEvent.change(screen.getByLabelText('试聊消息'), { target: { value: '在吗' } })
  fireEvent.click(screen.getByLabelText('发送消息'))
  await screen.findByText('收到')
  expect(apiPost.mock.calls.at(-1)?.[1].payload.draft.model_id).toBe('alpha')
  fireEvent.click(screen.getByRole('button', { name: /关闭/ }))
  fireEvent.click(screen.getByRole('button', { name: '保存档案' }))
  fireEvent.click(await screen.findByText('确认保存'))
  await vi.waitFor(() => expect(write).toHaveBeenCalledWith('persona.create', expect.objectContaining({ model_id: 'alpha' })))
})

test('编辑时保留已失效的模型，拒绝试聊并允许主动改回通用模型', async () => {
  const write = vi.fn().mockResolvedValue({ selected_id: 'p' })
  const persona = {
    id: 'p', name: '小雨', model_id: 'removed', body: '冷静', growth: { x: 100 },
    fusion_cache: { status: 'not_needed', source: 'reverse', last_error: null },
  } as Persona
  render(<Editor state={state} persona={persona} write={write} />)
  const model = screen.getByLabelText(/专用模型/) as HTMLSelectElement
  expect(model.value).toBe('removed')
  expect(model.selectedOptions[0].textContent).toContain('已失效')
  fireEvent.click(screen.getByRole('button', { name: '试聊' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(model)
  fireEvent.change(model, { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: '保存档案' }))
  fireEvent.click(await screen.findByText('确认保存'))
  await vi.waitFor(() => expect(write).toHaveBeenCalledWith('persona.update', expect.objectContaining({ model_id: null })))
})
