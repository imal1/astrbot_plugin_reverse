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
}: {
  title: string
  close: () => void
  children: ReactNode
  confirm?: () => Promise<unknown>
  label?: string
  danger?: boolean
  drawer?: boolean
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
    if (!confirm || busy) return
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
          <button className={danger ? 'btn danger' : 'primary'} disabled={busy} onClick={submit}>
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
  target: '具体对象',
  platform: '指定平台',
  all: '全平台',
  native: 'AstrBot 原生设置',
}
export function range(bindings: Binding[], id: string) {
  const rows = bindings.filter((b) => b.persona_id === id)
  const n = rows.filter((b) => b.scope === 'target').length
  return rows.length ? n + ' 个对象 · ' + (rows.length - n) + ' 条规则' : '未绑定'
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
      <b>
        {impact.targets} 个具体绑定 · {impact.rules} 条批量规则
      </b>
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
      <small>已知场景 {impact.scenes.length} 个，不含未来新增对象。</small>
      <div className="ruleList">
        {impact.scenes.map((s, i) => (
          <div key={i}>
            {s.platform} / {s.platform_instance_id} · {kindName[s.chat_type]} {s.target_id}
            <br />
            {name(s.before)} → {name(s.after)} · {s.changed ? '切换' : '保留'}
          </div>
        ))}
      </div>
    </>
  )
}
