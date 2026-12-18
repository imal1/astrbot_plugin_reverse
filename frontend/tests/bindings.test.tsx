import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { Bindings } from '../src/Bindings'
import type { Binding, Scene } from '../src/types'

test('双区平铺、群聊区自动锁定且单平台实例自动选中，批量校验去重后取消不提交', async () => {
  const preview = vi.fn().mockResolvedValue({ impact_id: 'imp1', targets: 2, rules: 0, scenes: [], records: 0 })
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

  expect(screen.getByRole('region', { name: '私聊对象' })).toBeTruthy()
  expect(screen.getByRole('region', { name: '群聊对象' })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: '给群聊选角色' }))
  expect(screen.queryByLabelText('对话类型')).toBeNull()
  expect(screen.getByText('aiocqhttp / example')).toBeTruthy()
  expect(screen.queryByLabelText(/选机器人/)).toBeNull()

  const ids = screen.getByLabelText(/群聊 ID/)
  fireEvent.change(ids, { target: { value: '100\n' + '1'.repeat(65) } })
  const submit = () => fireEvent.click(screen.getByRole('button', { name: '查看变更' }))
  submit()
  expect(screen.getByRole('alert').textContent).toContain('64')
  expect(preview).not.toHaveBeenCalled()

  fireEvent.change(ids, { target: { value: ' 100\n200\n100 ' } })
  submit()
  await screen.findByText('应用绑定')
  expect(preview).toHaveBeenCalledOnce()
  expect(preview.mock.calls[0][0]).toMatchObject({
    action: 'binding.upsert',
    payload: {
      chat_type: 'group',
      scope: 'target',
      platform: 'aiocqhttp',
      platform_instance_id: 'example',
      persona_id: 'a',
      target_ids: ['100', '200'],
    },
  })

  fireEvent.click(screen.getByRole('button', { name: '取消' }))
  expect(save).not.toHaveBeenCalled()
})

test('支持从近期活跃对象快选并与手动输入混合去重提交', async () => {
  const preview = vi.fn().mockResolvedValue({ impact_id: 'imp2', targets: 2, rules: 0, scenes: [], records: 0 })
  const save = vi.fn().mockResolvedValue({})
  const knownScenes: Scene[] = [
    { platform: 'aiocqhttp', platform_instance_id: 'bot1', chat_type: 'private', target_id: 'u_alice' },
    { platform: 'aiocqhttp', platform_instance_id: 'bot1', chat_type: 'private', target_id: 'u_bob' },
    { platform: 'aiocqhttp', platform_instance_id: 'bot1', chat_type: 'group', target_id: 'g_999' },
  ]
  const bindings: Binding[] = [
    {
      id: 'b1',
      persona_id: 'a',
      chat_type: 'private',
      scope: 'target',
      platform: 'aiocqhttp',
      platform_instance_id: 'bot1',
      target_id: 'u_alice',
      overrides: '默认设置',
      unbind_fallback: 'AstrBot 的人格',
    },
  ]

  render(
    <Bindings
      platforms={[{ platform: 'aiocqhttp', platform_instance_id: 'bot1' }]}
      personas={[{ id: 'a', name: '春雨' }]}
      bindings={bindings}
      knownScenes={knownScenes}
      preview={preview}
      save={save}
    />,
  )

  fireEvent.click(screen.getByRole('button', { name: '给私聊选角色' }))
  const chipGroup = screen.getByRole('group', { name: '最近聊过的对象' })
  expect(within(chipGroup).getByText('u_alice')).toBeTruthy()
  expect(within(chipGroup).getByText('已选「春雨」')).toBeTruthy()
  expect(within(chipGroup).getByRole('button', { name: /u_alice/ }).hasAttribute('disabled')).toBe(true)
  const ids = screen.getByLabelText(/对方的用户 ID/)
  fireEvent.change(ids, { target: { value: 'u_alice\nu_bob\nu_bob' } })
  expect(screen.getByText(/选中 2 位/)).toBeTruthy()
  fireEvent.click(screen.getByText('查看变更'))
  expect(preview).not.toHaveBeenCalled()
  expect(screen.getByRole('alert').textContent).toContain('u_alice')
  fireEvent.change(ids, { target: { value: '' } })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(within(chipGroup).queryByText('g_999')).toBeNull()

  // 快选 u_bob 后再手动追加 u_charlie
  fireEvent.click(within(chipGroup).getByRole('button', { name: /u_bob/ }))
  const textarea = screen.getByLabelText(/对方的用户 ID/) as HTMLTextAreaElement
  expect(textarea.value).toBe('u_bob')
  fireEvent.change(textarea, { target: { value: 'u_bob\nu_charlie' } })

  fireEvent.click(screen.getByRole('button', { name: '查看变更' }))
  fireEvent.click(await screen.findByRole('button', { name: '应用绑定' }))
  await waitFor(() => expect(save).toHaveBeenCalledOnce())
  expect(save).toHaveBeenCalledWith(
    'binding.upsert',
    expect.objectContaining({
      chat_type: 'private',
      scope: 'target',
      target_ids: ['u_bob', 'u_charlie'],
      impact_id: 'imp2',
    }),
  )
})

test('切换实例或平台后，旧快选对象不能进入新场景的影响预览', async () => {
  const platforms = [
    { platform: 'aiocqhttp', platform_instance_id: 'bot1' },
    { platform: 'aiocqhttp', platform_instance_id: 'bot2' },
    { platform: 'telegram', platform_instance_id: 'bot2' },
  ]
  const preview = vi.fn().mockResolvedValue({ impact_id: 'imp4', targets: 1, rules: 0, scenes: [], records: 0 })
  render(
    <Bindings
      platforms={platforms}
      personas={[{ id: 'a', name: '春雨' }]}
      bindings={[]}
      knownScenes={platforms.map((p, i) => ({ ...p, chat_type: 'group', target_id: 'group' + i }))}
      preview={preview}
      save={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: '给群聊选角色' }))
  const ids = screen.getByLabelText(/群聊 ID/) as HTMLTextAreaElement
  const submit = screen.getByRole('button', { name: '查看变更' })
  fireEvent.click(screen.getByRole('button', { name: 'group0' }))
  expect(ids.value).toBe('group0')
  fireEvent.change(screen.getByLabelText(/选机器人/), { target: { value: 'bot2' } })
  expect(ids.value).toBe('')
  fireEvent.click(submit)
  expect(preview).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'group1' }))
  fireEvent.change(screen.getByLabelText(/选消息平台/), { target: { value: 'telegram' } })
  expect(ids.value).toBe('')
  fireEvent.click(screen.getByRole('button', { name: 'group2' }))
  fireEvent.click(submit)
  await screen.findByText('应用绑定')
  expect(preview.mock.calls[0][0].payload).toMatchObject({ ...platforms[2], target_ids: ['group2'] })
})

test('私聊/群聊顶部兜底规则与顶栏查询生效人格正常可用', async () => {
  const preview = vi.fn().mockResolvedValue({ impact_id: 'imp3', targets: 0, rules: 1, scenes: [], records: 0 })
  const save = vi.fn().mockResolvedValue({})
  const apiPost = vi.fn().mockResolvedValue({
    ok: true,
    data: {
      persona_id: 'a',
      layers: [
        { scope: 'target', persona_id: null, binding_id: null },
        { scope: 'platform', persona_id: null, binding_id: null },
        { scope: 'all', persona_id: 'a', binding_id: 'all_p' },
        { scope: 'native', persona_id: null, binding_id: null },
      ],
    },
  })
  vi.stubGlobal('AstrBotPluginView', { apiPost, ready: async () => {} })

  render(
    <Bindings
      platforms={[{ platform: 'aiocqhttp', platform_instance_id: 'bot1' }]}
      personas={[{ id: 'a', name: '春雨' }]}
      bindings={[]}
      preview={preview}
      save={save}
    />,
  )

  const privateSection = screen.getByRole('region', { name: '私聊对象' })
  fireEvent.click(within(privateSection).getByText('默认角色'))
  fireEvent.click(within(privateSection).getByRole('button', { name: '设置默认角色' }))
  fireEvent.click(screen.getByRole('button', { name: '查看变更' }))
  fireEvent.click(await screen.findByRole('button', { name: '应用绑定' }))
  await waitFor(() => expect(save).toHaveBeenCalledOnce())
  expect(save).toHaveBeenCalledWith(
    'binding.upsert',
    expect.objectContaining({
      chat_type: 'private',
      scope: 'all',
      persona_id: 'a',
      impact_id: 'imp3',
    }),
  )

  fireEvent.click(screen.getByRole('button', { name: '查当前角色' }))
  fireEvent.change(screen.getByLabelText(/对方的用户 ID/), { target: { value: 'u_1' } })
  fireEvent.click(screen.getByRole('button', { name: '查一下' }))
  expect(await screen.findByText(/这段对话使用 · 春雨/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText(/对话类型/), { target: { value: 'group' } })
  expect((screen.getByLabelText(/群聊 ID/) as HTMLInputElement).value).toBe('')
  expect(screen.queryByText(/这段对话使用 · 春雨/)).toBeNull()
})
