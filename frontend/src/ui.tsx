import { useRef, useLayoutEffect, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { failure } from './lib/bridge'
import type { Binding, Impact } from './types'
export function Modal({
  title,
  close,
  children,
  confirm,
  label = '确认',
  danger = false,
  drawer = false,
  disabled = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  confirm?: () => Promise<unknown>
  label?: string
  danger?: boolean
  drawer?: boolean
  disabled?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  useLayoutEffect(() => {
    const el = ref.current!,
      last = document.activeElement
    el.showModal()
    return () => {
      el.close()
      if (last instanceof HTMLElement) last.focus()
    }
  }, [])
  async function submit() {
    if (!confirm || busy || disabled) return
    setBusy(true)
    setError('')
    try {
      await confirm()
    } catch (e) {
      setError(failure(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <dialog
      id={drawer ? 'trialDrawer' : 'dlg'}
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="bar">
        <h2>{title}</h2>
        <button aria-label="关闭" className="ic end" disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      {drawer ? children : <div className="dialogbody">{children}</div>}
      {confirm && (
        <div className="dialogactions">
          {error && (
            <div className="err wide" role="alert">
              {error}
            </div>
          )}
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button className={danger ? 'btn danger' : 'primary'} disabled={busy || disabled} onClick={submit}>
            {busy ? '提交中…' : label}
          </button>
        </div>
      )}
    </dialog>
  )
}
export function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="minilabel">{label}</span>
      {children}
    </div>
  )
}
export const count = (s: string) => [...s].length
export const points = (value: number) => Number(value.toFixed(2))
export const percent = (value?: number | null) => (value == null ? '—' : points(value) + '%')
export const kindName = { private: '私聊', group: '群聊' }
export const scopeName = {
  target: '单独绑定',
  platform: '指定平台',
  all: '全平台',
  native: 'AstrBot 原生设置',
}
export function range(bindings: Binding[], id: string) {
  const rows = bindings.filter((b) => b.persona_id === id)
  const targets = rows.filter((b) => b.scope === 'target')
  const groups = targets.filter((b) => b.chat_type === 'group').length
  const chats = targets.length - groups
  const defaults = rows.length - targets.length
  return [chats && `${chats} 个私聊`, groups && `${groups} 个群`, defaults && `${defaults} 条默认规则`].filter(Boolean).join('、') || '未绑定'
}
export function ImpactList({
  impact,
  personas,
}: {
  impact: Impact
  personas: { id: string; name: string }[]
}) {
  const name = (id: string | null) =>
    id ? (personas.find((p) => p.id === id)?.name ?? '人格已变化，请刷新') : scopeName.native
  return (
    <>
      <b>{[impact.targets && `${impact.targets} 条单独绑定`, impact.rules && `${impact.rules} 条默认规则`].filter(Boolean).join('、') || '这份人格还没有绑定对话'}</b>
      {!!impact.bulk_rules?.length && (
        <div className="ruleList">
          {impact.bulk_rules.map((rule, i) => (
            <div key={i}>
              {rule.scope === 'all' ? scopeName.all : rule.platform} · {kindName[rule.chat_type]} →
              默认使用 {name(rule.after)}
            </div>
          ))}
        </div>
      )}
        {impact.rules > 0 && <small>这里列出已知的对话。今后的新对话也会按默认规则匹配。</small>}
      {impact.scenes.length > 0 && <div className="ruleList">
        {impact.scenes.map((s, i) => (
          <div key={i}>
            <small>{s.platform} / {s.platform_instance_id} · {kindName[s.chat_type]} {s.target_id}</small>
            <div>{s.changed ? `${name(s.before)} → ${name(s.after)}` : `继续使用${name(s.after)}`}</div>
          </div>
        ))}
      </div>}
    </>
  )
}
