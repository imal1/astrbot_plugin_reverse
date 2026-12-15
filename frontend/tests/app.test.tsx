import { fireEvent, render, screen } from '@testing-library/react'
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
