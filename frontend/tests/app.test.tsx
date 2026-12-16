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
