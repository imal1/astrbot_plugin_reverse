import { useState } from 'react'
import { request, failure } from './lib/bridge'
import { Modal, count } from './ui'
import { Metrics } from './Records'
import type { Snapshot, Draft, Write, Progress } from './types'
export const sourceStatus = {
  not_installed: '未安装',
  api_unavailable: '连接失败',
  permission_denied: '尚未授权',
  daily_only: '仅支持日常评估',
  available: '读取权限已开通',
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
    if (!range || count(guide) > 2000) return setError('请选择获准读取的范围。补充说明最多 2,000 字。')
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
      <small>系统将根据你授权的历史记忆估算初始进度。确认后才会建档，使用这份档案的对话将共享进度。</small>
      {!enabled ? (
        <div className="notice alert">
          {source ? source.name + ' · ' + sourceStatus[source.status] : '没有可用的历史记忆'}
          。可取消勾选，直接建档。若要使用历史记忆，请到「全局设置」开启「评估时参考记忆」并检查授权。
        </div>
      ) : (
        <>
          <b>记忆来源 · {source.name}</b>
          <label className="field">
            本次读取范围
            <select aria-label="本次读取范围" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="">选择可读取的记忆范围</option>
              {source.scopes!.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            补充评估条件（选填）
            <textarea value={guide} onChange={(e) => setGuide(e.target.value)} />
          </label>
          {error && (
            <span role="alert" className="err">
              {error}
            </span>
          )}
          <button className="primary" onClick={assess}>
            预览初始进度
          </button>
        </>
      )}
      {loading && (
        <Modal title="正在估算初始进度" close={() => {}}>
          正在检查权限并根据已授权的记忆估算进度…
        </Modal>
      )}
      {result && (
        <Modal
          title="确认初始进度"
          label="按此进度创建档案"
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
            {result.completion_active && '习惯值已达标，建档后将启用达标保护。'}确认后按以上数值建档。绑定对话后，角色才会使用这些设定。
          </p>
        </Modal>
      )}
    </fieldset>
  )
}
