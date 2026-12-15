import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { Bindings } from '../src/Bindings'

test('群标识整批校验后去重，预览去向，取消不提交', async () => {
  const preview = vi.fn().mockResolvedValue({ targets: 2, rules: 0, scenes: [], records: 0 })
  const save = vi.fn()
  render(
    <Bindings
      platforms={[{ platform: 'aiocqhttp', platform_instance_id: 'example' }]}
      personas={[{ id: 'a', name: '春雨' }]}
      bindings={[]}
      preview={preview}
      save={save}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: '绑定场景' }))
  fireEvent.change(screen.getByLabelText('绑定消息类型'), { target: { value: 'group' } })
  const ids = screen.getByLabelText(/对象标识/)
  fireEvent.change(ids, { target: { value: '100\n' + '1'.repeat(65) } })
  const submit = () => fireEvent.click(screen.getByRole('button', { name: '预览影响' }))
  submit()
  expect(screen.getByRole('alert').textContent).toContain('64')
  expect(preview).not.toHaveBeenCalled()
  fireEvent.change(ids, { target: { value: ' 100\n200\n100 ' } })
  submit()
  await screen.findByText('确认绑定')
  expect(preview).toHaveBeenCalledOnce()
  expect(JSON.stringify(preview.mock.calls)).toContain('["100","200"]')
  fireEvent.click(screen.getByRole('button', { name: '取消' }))
  expect(save).not.toHaveBeenCalled()
})
