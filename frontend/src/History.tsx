import { useState } from 'react'
import { request, failure } from './lib/bridge'
import { Modal, count } from './ui'
import { Metrics } from './Records'
import type { Snapshot, Draft, Write, Progress } from './types'
export const sourceStatus = {
  not_installed: '尚未安装',
  api_unavailable: '无法连接',
  permission_denied: '未获授权',
  daily_only: '只能评估新对话',
  available: '可以读取',
}
type Suggestion = { suggestion_id: string; progress: Progress; completion_active: boolean }
export function HistoryInit({
  state,
  draft,
  write,
  saved,
  validate,
}: {
  state: Snapshot
  draft: Draft
  write: Write
  saved: (id: string) => void
  validate: () => boolean
}) {
  const [scope, setScope] = useState(''),
    [guide, setGuide] = useState(''),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(''),
    [result, setResult] = useState<Suggestion>()
  const source = state.host_meta.memory_sources.find((s) => s.id === state.settings.memory_source_id),
    range = source?.scopes?.find((s) => s.id === scope)
  const params = { draft, source_id: source?.id, scope_id: scope, guide }
  async function assess() {
    if (!validate()) return
    if (!range || count(guide) > 2000) return setError('选好允许读取的记忆范围，补充说明限 2,000 字。')
    setLoading(true)
    setError('')
    try {
      setResult(await request('memory.history_init_preview', params))
    } catch (e) {
      setError(failure(e))
    } finally {
      setLoading(false)
    }
  }
  const enabled =
    state.settings.memory_linkage_enabled && source?.status === 'available' && !!source.scopes?.length
  return (
    <fieldset disabled={loading} className="od-stack g16">
      <small>用获准的往事估算角色走到了哪一步。你确认后才会建档，之后绑定的对话共用这个起点。</small>
      {!enabled ? (
        <div className="notice alert">
          {source ? source.name + ' · ' + sourceStatus[source.status] : '还没有可读的记忆'}
          。可先取消勾选，照常建档。想参考往事，请到「全局设置」开启记忆并检查授权。
        </div>
      ) : (
        <>
          <b>记忆来自 · {source.name}</b>
          <label className="field">
            允许读取的记忆
            <select aria-label="允许读取的记忆" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="">选择这次能看的往事</option>
              {source.scopes!.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            哪些往事值得参考（选填）
            <textarea value={guide} onChange={(e) => setGuide(e.target.value)} />
          </label>
          {error && (
            <span role="alert" className="err">
              {error}
            </span>
          )}
          <button className="primary" onClick={assess}>
            先看看建议起点
          </button>
        </>
      )}
      {loading && (
        <Modal title="正在估算起点" close={() => {}}>
          正在检查读取权限，按获准的记忆估算进度…
        </Modal>
      )}
      {result && (
        <Modal
          title="从这里开始养成？"
          label="按这个起点建档"
          close={() => setResult(undefined)}
          confirm={async () => {
            const s = await write('memory.history_init_confirm', {
              ...params,
              suggestion_id: result.suggestion_id,
            })
            saved(s.selected_id!)
          }}
        >
          <b>
            {draft.name} · {source?.name} · {range?.name}
          </b>
          <Metrics value={result.progress} />
          <p>
            {result.completion_active && '这个起点的习惯值已经达标，建档后进入「调教完成」。'}建档会采用上面的数值。等你绑定对话后，角色才会用上这些设定。
          </p>
        </Modal>
      )}
    </fieldset>
  )
}
