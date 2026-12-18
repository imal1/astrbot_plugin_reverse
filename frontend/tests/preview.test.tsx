import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { Preview } from '../src/Preview'

test('六档用同一个角色的对白呈现反差，台词不进入试聊请求', async () => {
  const send = vi.fn().mockResolvedValue({ reply: '好。', examples: [], body: '自己的设定', source: 'reverse' })
  render(<Preview draft={{name:'其他角色',body:'自己的设定',base_persona_id:'b'}} value={10} onClose={vi.fn()} send={send} />)
  expect(screen.getByRole('option', {name:/10%.*想过而已/})).toBeTruthy()
  fireEvent.change(screen.getByLabelText('试试哪一档'), {target:{value:'full'}})
  expect(screen.getByRole('option', {name:/100%.*这回我约/})).toBeTruthy()
  fireEvent.change(screen.getByLabelText('试聊消息'), {target:{value:'你好'}})
  fireEvent.click(screen.getByLabelText('发送消息'))
  await screen.findByText('好。')
  expect(send).toHaveBeenCalledWith({draft:{name:'其他角色',body:'自己的设定',base_persona_id:'b'},preview_stage:'full',messages:[],user_message:'你好'})
})

test('切换档位保留尚未发送的问题，方便用同一句话比较', () => {
  render(<Preview draft={{ name: '春雨', base_persona_id: 'b', body: '正文' }} onClose={vi.fn()} />)
  const input = screen.getByRole('textbox', { name: '试聊消息' })
  fireEvent.change(input, { target: { value: '周末有空吗？' } })
  fireEvent.change(screen.getByLabelText('试试哪一档'), { target: { value: 'subtle' } })
  expect(screen.getByDisplayValue('周末有空吗？')).toBe(input)
  expect(screen.getByRole('button', { name: '清空试聊' }).hasAttribute('disabled')).toBe(true)
})

test('试聊拒绝空白、超长输入和输入法组词，不发送重复请求，清空后丢弃旧回复', async () => {
  const send = vi.fn().mockImplementation(() => new Promise(() => {}))
  render(<Preview draft={{ name: '春雨', body: '独立正文' }} onClose={vi.fn()} send={send} />)
  const input = screen.getByRole('textbox', { name: '试聊消息' })
  const click = () => fireEvent.click(screen.getByRole('button', { name: '发送消息' }))
  click()
  expect(screen.getByRole('alert').textContent).toBe('先写一句想问的话。')
  fireEvent.change(input, { target: { value: '花'.repeat(501) } })
  click()
  expect(screen.getByRole('alert').textContent).toBe('每条最多 500 字，还需删掉 1 字。')
  fireEvent.change(input, { target: { value: '还在吗？' } })
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
  expect(send).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter' })
  click()
  expect(send).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: '清空试聊' }))
  expect(screen.queryByText('还在吗？')).toBeNull()
})
