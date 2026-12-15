import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { GrowthPage } from '../src/Growth'
import { Records } from '../src/Records'
import type { Snapshot, Persona } from '../src/types'
const after = { x: 92, h: 78, c: 43, trend: 'flat' }
const persona = {
  id: 'p',
  name: '月',
  base_persona_id: 'b',
  content_revision: 2,
  growth: {
    ...after,
    max_degree: 100,
    min_degree: 1,
    access_mode: 'all',
    access_members: [],
    member_weights: [],
    default_weight: 1,
    guide: '',
    completion_threshold: 80,
    progress_revision: 7,
    enabled: false,
    protection_enabled: true,
    completion_active: false,
  },
} as unknown as Persona
const state = {
  bindings: [],
  personas: [persona],
  host_meta: { platforms: [], base_personas: [{ id: 'b' }] },
} as unknown as Snapshot
function mock() {
  const apiPost = vi
    .fn()
    .mockImplementation((_, { action }) =>
      Promise.resolve({
        ok: true,
        data:
          action === 'impact'
            ? { rules: 0, targets: 0, scenes: [], progress: after, completion_active: false }
            : {
                records: [
                  {
                    timestamp: 10000,
                    source: '群',
                    target: '月',
                    direction: 'down',
                    delta: 0,
                    reason: '保护已启用',
                    after,
                    before: after,
                  },
                ],
                sources: ['群'],
                event_types: [],
              },
      }),
    )
  vi.stubGlobal('AstrBotPluginView', { ready: async () => {}, apiPost })
  return apiPost
}
test('空白名单提示，权重默认收起，分区写入不提交其他草稿', async () => {
  mock()
  const write = vi.fn().mockResolvedValue(state)
  render(<GrowthPage state={state} persona={persona} write={write} dirty={vi.fn()} open={vi.fn()} />)
  expect(screen.getByText(/高级设置/).closest('details')?.open).toBe(false)
  fireEvent.change(screen.getByLabelText('养成引导'), { target: { value: '测试引导' } })
  fireEvent.change(screen.getByLabelText('影响资格'), { target: { value: 'whitelist' } })
  expect(screen.getByText(/无人可推动/)).toBeTruthy()
  fireEvent.click(screen.getByText('保存影响权'))
  fireEvent.click(await screen.findByRole('button', { name: '确认保存' }))
  await waitFor(() => expect(write).toHaveBeenCalledOnce())
  expect(write.mock.calls[0][1]).toMatchObject({
    access_mode: 'whitelist',
    progress_revision: 7,
    content_revision: 2,
  })
  expect(write.mock.calls[0][1]).not.toHaveProperty('guide')
  expect(screen.getByDisplayValue('测试引导')).toBeTruthy()
})
test('曲线及明细共用选择，建议下降仍可显示实际无变化', async () => {
  const api = mock()
  render(<Records persona={persona} />)
  await screen.findByText('保护已启用')
  expect(document.querySelectorAll('polyline')).toHaveLength(2)
  expect(screen.getByText(/实际 0/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('最近条数'), { target: { value: '50' } })
  await waitFor(() => expect(api.mock.calls.at(-1)?.[1].payload.limit).toBe(50))
})
