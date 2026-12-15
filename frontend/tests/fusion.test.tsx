import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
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
      value={73.6}
      onClose={vi.fn()}
      inspect={inspect}
    />,
  )
  click('融合结果')
  expect(inspect.mock.calls[0][0].value).toBe(73.6)
  fireEvent.change(screen.getByLabelText('预览档位'), { target: { value: 'full' } })
  expect(await screen.findByText('新的正文')).toBeTruthy()
  expect(inspect.mock.calls[1][0].preview_stage).toBe('full')
  await act(async () => late({ body: '旧结果', examples: [] }))
  expect(screen.queryByText('旧结果')).toBeNull()
  click('原文对照')
  expect(screen.getByText('<img src="a">')).toBeTruthy()
  expect(document.querySelector('img')).toBeNull()
})
