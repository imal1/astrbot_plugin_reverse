import { useEffect, useState } from 'react'
import { failure, request } from './lib/bridge'
import { Cache, stageOf, stages } from './Fusion'
import { growthStatus, unhealthy } from './Overview'
import type { Logs, LogEntry, Progress, Persona, Snapshot, Write } from './types'
import { Cell, Modal, percent, points, range } from './ui'
export type RecordsTab = 'progress' | 'diagnostics'
const trends = { up: '上升', flat: '平稳', down: '下降' }
export function Metrics({ value: g }: { value: Progress }) {
  const values = [percent(g.x), percent(g.h), percent(g.c), trends[g.trend]]
  return (
    <div className="stats">
      {['反差程度', '习惯值', '习惯牢固度', '近期变化'].map((title, i) => (
        <div className="od-stat infoBox" key={title}>
          <small>{title}</small>
          <b>{values[i]}</b>
        </div>
      ))}
    </div>
  )
}
function Chart({ records }: { records: LogEntry[] }) {
  const rows = [...records].reverse(),
    x = (i: number) => (rows.length === 1 ? 315 : 54 + (i * 516) / (rows.length - 1)),
    y = (v: number) => 172 - v * 1.52
  return (
    <>
      <div className="legend od-row wrap">
        <span>
          <i className="key" />
          反差程度 {percent(records[0].after.x)}
        </span>
        <span>
          <i className="key habit" />
          习惯值 {percent(records[0].after.h)}
        </span>
      </div>
      <svg
        className="plot graph"
        viewBox="0 0 600 208"
        role="img"
        aria-label="按记录先后排列的反差程度和习惯值"
      >
        <title>蓝实线表示反差程度，绿虚线表示习惯值</title>
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <text x="0" y={y(v) + 5}>
              {v}%
            </text>
            <line x1="54" x2="570" y1={y(v)} y2={y(v)} stroke="var(--line)" />
          </g>
        ))}
        {(['x', 'h'] as const).map((k) => (
          <g key={k} stroke={k === 'x' ? 'var(--blue)' : 'var(--green)'}>
            <polyline
              points={rows.map((r, i) => `${x(i)},${y(r.after[k])}`).join(' ')}
              strokeWidth="3"
              strokeDasharray={k === 'h' ? '7 5' : undefined}
              fill="none"
            />
            {rows.map((r, i) => (
              <circle
                key={i}
                cx={x(i)}
                cy={y(r.after[k])}
                r={k === 'h' ? 3 : 4.5}
                fill="white"
                strokeWidth="2"
              >
                <title>
                  {new Date(r.timestamp).toLocaleString()} · 反差 {percent(r.after.x)} · 习惯{' '}
                  {percent(r.after.h)}
                  {r.count && ' · 时间演变 ' + r.count + ' 次'}
                </title>
              </circle>
            ))}
          </g>
        ))}
        {rows.length > 1 && <text x="54" y="202">{new Date(rows[0].timestamp).toLocaleString('zh-CN', {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</text>}
        <text x={x(rows.length - 1)} y="202" textAnchor={rows.length === 1 ? 'middle' : 'end'}>
          {new Date(records[0].timestamp).toLocaleString('zh-CN', {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}
        </text>
      </svg>
    </>
  )
}
const initial = { source: '', event_type: '', direction: '', limit: 14 }
export function Records({ persona, compact = false }: { persona: Persona; compact?: boolean }) {
  const [filters, setFilters] = useState(initial),
    [data, setData] = useState<Logs>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(true)
  useEffect(() => {
    let current = true
    setError('')
    setBusy(true)
    request<Logs>('growth.logs', { persona_id: persona.id, ...filters })
      .then((v) => {
        if (current) setData(v)
      })
      .catch((e) => {
        if (current) setError(failure(e))
      })
      .finally(() => {
        if (current) setBusy(false)
      })
    return () => {
      current = false
    }
  }, [persona.id, persona.growth.progress_revision, filters])
  return (
    <>
      <section className="card">
        <div className="bar">
          <h2>{compact ? '最近 14 条变化' : '共同进度曲线'}</h2>
          {!!data?.records.length && !busy && !error && <small>按时间从早到晚</small>}
        </div>
        <div className="pad od-stack g16">
          {!compact && (
            <div className="adminLine">
              {(['source', 'event_type', 'direction', 'limit'] as const).map((k, i) => (
                <label className="field" key={k}>
                  {['来源场景', '事件类型', '变化方向', '最近条数'][i]}
                  <select
                    aria-label={['来源场景', '事件类型', '变化方向', '最近条数'][i]}
                    value={filters[k]}
                    onChange={(e) =>
                      setFilters({
                        ...filters,
                        [k]: k === 'limit' ? Number(e.target.value) : e.target.value,
                      })
                    }
                  >
                    {k !== 'limit' && <option value="">全部</option>}
                    {(k === 'source'
                      ? data?.sources
                      : k === 'event_type'
                        ? data?.event_types
                        : k === 'limit'
                          ? [7, 14, 30, 50]
                          : Object.keys(trends)
                    )?.map((v) => (
                      <option key={v} value={v}>
                        {k === 'direction'
                          ? trends[v as Progress['trend']]
                          : k === 'limit'
                            ? '最近 ' + v + ' 条'
                            : v}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <button className="quiet" onClick={() => setFilters({ ...initial })}>
                清空筛选
              </button>
            </div>
          )}
          {busy ? (
            <p role="status">正在加载记录…</p>
          ) : error ? (
            <div role="alert">
              {error}
              <button className="link" onClick={() => setFilters({ ...filters })}>
                重试
              </button>
            </div>
          ) : data?.records.length ? (
            <Chart records={data.records} />
          ) : (
            <div className="empty">{filters.direction || filters.event_type || filters.source ? '没有符合条件的记录，试试清空筛选。' : '还没有养成记录。互动评估或手动调整后，变化会显示在这里。'}</div>
          )}
        </div>
      </section>
      {!compact && !busy && !error && !!data?.records.length && (
        <section className="card assessments">
          <div className="bar">
            <h2>变化明细</h2>
            <small>最新在前 · {data.records.length} 条</small>
          </div>
          <div className="rows">
            <div className="dataGrid tableHead">
              <span>时间与来源</span>
              <span>事件与对象</span>
              <span>方向与强度</span>
              <span>实际变化</span>
              <span>原因与保护</span>
            </div>
            {data.records.map((r, i) => (
              <div key={i} className="dataGrid">
                <Cell label="时间与来源">
                  {r.start_timestamp != null && new Date(r.start_timestamp).toLocaleString() + ' 至 '}
                  {new Date(r.timestamp).toLocaleString()}
                  <br />
                  {r.source}
                </Cell>
                <Cell label="事件与对象">
                  <span>
                    {r.event_type}
                    {r.count && ' · ' + r.count + ' 次'}
                  </span>
                  <br />
                  {r.target}
                </Cell>
                <Cell label="方向与强度">
                  {trends[r.direction as Progress['trend']]}{r.event_type === '互动评估' && ` · 强度 ${r.strength}`}
                  <br />
                  <span>
                    实际 {points(r.delta) > 0 ? '+' : ''}
                    {points(r.delta)} 个百分点
                  </span>
                </Cell>
                <Cell label="实际变化">
                  反差 {percent(r.before.x)} → {percent(r.after.x)}
                  <br />
                  习惯 {percent(r.before.h)} → {percent(r.after.h)}
                </Cell>
                <Cell label="原因与保护">
                  <p>{r.reason}</p>
                  <small>
                    阈值 {percent(r.threshold)} · {r.completion_active ? '保护中' : '未保护'}
                  </small>
                </Cell>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  )
}

function missingModel(state: Snapshot) {
  const s = state.settings
  return !!(s.fusion_model_id && !state.host_meta.chat_models?.some(m => m.id === s.fusion_model_id)) ||
    !!(s.eval_model_id && !(s.eval_model_mode === 'decision' ? state.host_meta.decision_models : state.host_meta.chat_models)?.some(m => m.id === s.eval_model_id)) ||
    (s.eval_model_mode === 'custom_llm' && !s.eval_model_id)
}
export function serviceStatusOf(state: Snapshot) {
  if (!state.settings.enabled) return '插件已停用' as const
  if (state.diagnostics.some((d) => d.status === 'error') || state.personas.some(unhealthy))
    return '运行异常' as const
  if (!(state.host_meta.chat_models?.length) || missingModel(state)) return '待配置' as const
  return '服务正常' as const
}

export function RecordsPage({
  state,
  persona,
  tab,
  setTab,
  selectPersona,
  open,
  write,
}: {
  state: Snapshot
  persona?: Persona
  tab: RecordsTab
  setTab: (next: RecordsTab) => void
  selectPersona: (id: string) => void
  open: (id: string) => void
  write: Write
}) {
  const [op, select] = useState<'fusion.rebuild' | 'fusion.clear' | ''>('')
  const models = state.host_meta.chat_models ?? []
  const decisionModels = state.host_meta.decision_models ?? []
  const hasIssue =
    state.diagnostics.some((d) => d.status === 'error') || state.personas.some(unhealthy)
  const serviceStatus = serviceStatusOf(state)
  const paused = state.personas.filter((p) => p.growth.paused_reason)
  const healthy = !state.diagnostics.length && models.length > 0 && !paused.length && !hasIssue && !missingModel(state)
  const titles = {
    'fusion.clear': '清除全部融合缓存？',
    'fusion.rebuild': '重新融合全部人格？',
  }
  return (
    <div className="adminStack">
      <header className="hero">
        <div className="grow">
          <h1>运行记录</h1>
          {tab === 'progress' && persona && <p className="sub">{range(state.bindings, persona.id)}</p>}
        </div>
        {tab === 'progress' && persona && (
          <label className="field">
            反差人格
            <select value={persona.id} onChange={(e) => selectPersona(e.target.value)}>
              {state.personas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      <div className="segTabs" role="tablist" aria-label="运行记录视图">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'progress'}
          className={tab === 'progress' ? 'active' : ''}
          onClick={() => setTab('progress')}
        >
          养成记录
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'diagnostics'}
          className={tab === 'diagnostics' ? 'active' : ''}
          onClick={() => setTab('diagnostics')}
        >
          运行诊断
          {hasIssue ? (
            <i className="dot red" aria-hidden="true" />
          ) : serviceStatus === '待配置' ? (
            <i className="dot amber" aria-hidden="true" />
          ) : null}
        </button>
      </div>
      {tab === 'progress' ? (
        <div className="adminStack" role="tabpanel" aria-label="养成记录">
          {!persona ? (
            <section className="card empty">
              <h3>还没有反差人格</h3>
              <p className="sub">新建反差人格后即可在此查看养成进度、曲线与变化明细。</p>
              <button className="primary" onClick={() => open('')}>
                新建反差人格
              </button>
            </section>
          ) : (
            <>
              <section className="card">
                <div className="bar">
                  <h2>
                    共同进度 ·{' '}
                    {persona.base_persona_id ? stages[stageOf(persona.growth.x)][0] : '独立人格'}
                  </h2>
                  <span className="tag">{growthStatus(persona, state.settings.enabled)}</span>
                  {persona.base_persona_id && persona.growth.completion_active && <span className="tag">调教完成</span>}
                </div>
                <div className="pad od-stack g16">
                  <Metrics value={persona.growth} />
                  <small>
                    一时心动能改变反差程度。等这股劲过去，表现会慢慢靠近习惯值。习惯越牢，越难改回来。
                  </small>
                  {persona.growth.paused_reason && (
                    <div className="notice alert">{persona.growth.paused_reason}</div>
                  )}
                </div>
              </section>
              <Records key={persona.id} persona={persona} />
            </>
          )}
        </div>
      ) : (
        <div className="adminStack" role="tabpanel" aria-label="运行诊断">
          <section className="card">
            <div className="bar">
              <h2>运行诊断</h2>
              <span className={'tag ' + (serviceStatus === '服务正常' ? 'ok' : 'amber')}>
                {serviceStatus}
              </span>
            </div>
            <div className="pad od-stack g16">
              <p>
                {state.settings.enabled ? '反差已启用' : '反差已停用'} ·{' '}
                {state.host_meta.platforms?.length ?? 0} 个平台实例 · {models.length} 个聊天模型 ·{' '}
                {decisionModels.length} 个决策模型
              </p>
              {state.diagnostics.map((d, i) => (
                <div className={d.status === 'error' ? 'notice alert' : 'infoBox'} key={i}>
                  {d.message}
                </div>
              ))}
              {missingModel(state) && <p className="notice alert">所选模型已不可用，请到「插件设置」重新选择。</p>}
              {!models.length && (
                <p className="notice alert">未检测到聊天模型，请在 AstrBot 配置后刷新。</p>
              )}
              {paused.map((p) => (
                <p key={p.id} className="notice alert">
                  {p.name} · {p.growth.paused_reason}
                </p>
              ))}
              {healthy && state.settings.enabled && <small>没有需要处理的问题。</small>}
            </div>
          </section>
          <section className="card">
            <div className="bar">
              <h2>融合缓存</h2>
              <button className="btn" disabled={!state.personas.some(p => p.base_persona_id)} onClick={() => select('fusion.rebuild')}>
                全部重新融合
              </button>
              <button className="btn" disabled={!state.personas.length} onClick={() => select('fusion.clear')}>
                清除全部缓存
              </button>
            </div>
            <div className="rows">
              {state.personas.map((p) => (
                <div key={p.id} className="miniRow">
                  <b>{p.name}</b>
                  <Cache persona={p} write={write} />
                </div>
              ))}
              {!state.personas.length && <div className="empty">暂无反差人格</div>}
            </div>
          </section>
        </div>
      )}
      {op && (
        <Modal
          title={titles[op]}
          label="确认"
          close={() => select('')}
          confirm={async () => {
            await write(op, {})
            select('')
          }}
        >
          <p>处理全部 {state.personas.length} 份已保存人格，不改变场景绑定或养成进度。</p>
        </Modal>
      )}
    </div>
  )
}
