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
      <small>只读评估本次授权的历史，确认后同一人格未来的绑定场景共享建议进度。</small>
      {!enabled ? (
        <div className="notice alert">
          {source ? source.name + ' · ' + sourceStatus[source.status] : '未选择可用来源'}
          。请在设置中开启记忆联动并检查历史授权范围，或取消勾选后普通创建。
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
            完成保护{result.completion_active ? '将生效' : '未达成'}
            。按建议的四项数值创建，不同步手动档位。初始不绑定，未来所有绑定共享该进度。
          </p>
        </Modal>
      )}
    </fieldset>
  )
}
