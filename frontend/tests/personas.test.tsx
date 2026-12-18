import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Editor } from '../src/Editor'

test('新建独立人格时隐藏融合和养成，空白正文阻止保存并保留草稿', () => {
  render(<Editor />)
  expect(screen.queryByText('反差到哪一步')).toBeNull()
  expect(screen.queryByText('让聊天改变角色')).toBeNull()
  const name = screen.getByLabelText(/档案名/)
  fireEvent.change(name, { target: { value: '小雨' } })
  fireEvent.change(screen.getByLabelText(/私下的模样/), { target: { value: '   ' } })
  fireEvent.click(screen.getByRole('button', { name: '保存档案' }))
  expect(screen.getByRole('alert').textContent).toContain('私下的模样')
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
