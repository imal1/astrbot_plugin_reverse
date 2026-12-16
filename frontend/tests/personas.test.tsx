import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Editor } from '../src/Editor'

test('新建独立人格时隐藏融合和养成，空白正文阻止保存并保留草稿', () => {
  render(<Editor />)
  expect(screen.queryByText('反差档位')).toBeNull()
  expect(screen.queryByText('开启反差养成')).toBeNull()
  const name = screen.getByLabelText(/人格名称/)
  fireEvent.change(name, { target: { value: '小雨' } })
  fireEvent.change(screen.getByLabelText(/反差人格正文/), { target: { value: '   ' } })
  fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
  expect(screen.getByRole('alert').textContent).toContain('正文')
  expect((name as HTMLInputElement).value).toBe('小雨')
})
