import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { Preview } from '../src/Preview'

test('试聊拒绝空白、超长输入和输入法组词，不发送重复请求，清空后丢弃旧回复', async () => {
  const send = vi.fn().mockImplementation(() => new Promise(() => {}))
  render(<Preview draft={{ name: '春雨', body: '独立正文' }} onClose={vi.fn()} send={send} />)
  const input = screen.getByRole('textbox', { name: '试聊消息' })
  const click = () => fireEvent.click(screen.getByRole('button', { name: '发送试聊' }))
  click()
  expect(screen.getByRole('alert').textContent).toContain('输入')
  fireEvent.change(input, { target: { value: '花'.repeat(501) } })
  click()
  expect(screen.getByRole('alert').textContent).toContain('500')
  fireEvent.change(input, { target: { value: '还在吗？' } })
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
  expect(send).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter' })
  click()
  expect(send).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: '清空试聊' }))
  expect(screen.queryByText('还在吗？')).toBeNull()
})
