import { useState } from 'react'
import { request, failure } from './lib/bridge'
import { Modal, count } from './ui'
import { Metrics } from './Records'
import type { Snapshot, Draft, Write, Progress } from './types'
export const sourceStatus = {
  not_installed: '未安装',
  api_unavailable: '接口不可用',
  permission_denied: '权限不足',
  daily_only: '仅支持日常评估',
  available: '可用',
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
    if (!range || count(guide) > 2000) return setError('请选择授权范围，引导限 2,000 字。')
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
      <small>根据你授权的记忆估算起始进度。确认后，所有使用这份人格的对话会共用该进度。</small>
      {!enabled ? (
        <div className="notice alert">
          {source ? source.name + ' · ' + sourceStatus[source.status] : '未选择可用来源'}
          。请先在「插件设置」开启记忆联动并检查授权，或取消勾选，直接创建人格。
        </div>
      ) : (
        <>
          <b>来源 · {source.name}</b>
          <label className="field">
            授权范围
            <select aria-label="授权范围" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="">请选择本次可读范围</option>
              {source.scopes!.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            评估引导（可选）
            <textarea value={guide} onChange={(e) => setGuide(e.target.value)} />
          </label>
          {error && (
            <span role="alert" className="err">
              {error}
            </span>
          )}
          <button className="primary" onClick={assess}>
            评估并预览
          </button>
        </>
      )}
      {loading && (
        <Modal title="正在评估" close={() => {}}>
          正在核对授权并评估历史…
        </Modal>
      )}
      {result && (
        <Modal
          title="确认历史建议"
          label="应用建议并创建"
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
            {result.completion_active && '初始习惯值已达到「调教完成」的目标。'}确认后按以上进度创建人格，绑定后才会用于聊天。
          </p>
        </Modal>
      )}
    </fieldset>
  )
}
