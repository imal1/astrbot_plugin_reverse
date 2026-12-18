import { useEffect, useState } from 'react'
import { failure, request } from './lib/bridge'
import { Cache, stageOf, stages } from './Fusion'
import { growthStatus, unhealthy } from './Overview'
import type { Logs, LogEntry, Progress, Persona, Snapshot, Write } from './types'
import { Cell, Modal, percent, points, range } from './ui'
export type RecordsTab = 'progress' | 'diagnostics'
const trends = { up: '渐强', flat: '持平', down: '回落' }
export function Metrics({ value: g }: { value: Progress }) {
  const values = [percent(g.x), percent(g.h), percent(g.c), trends[g.trend]]
  return (
    <div className="stats">
      {['反差值', '习惯值', '习惯有多牢', '近期走势'].map((title, i) => (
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
          反差值 {percent(records[0].after.x)}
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
        aria-label="反差和习惯值随记录变化的曲线"
      >
        <title>蓝色实线看反差，绿色虚线看习惯</title>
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
                  {new Date(r.timestamp).toLocaleString()} · 当时的反差 {percent(r.after.x)} · 当时的习惯值{' '}
                  {percent(r.after.h)}
                  {r.count && ' · 自然变化 ' + r.count + ' 次'}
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
          <h2>{compact ? '最近 14 次变化' : '反差与习惯'}</h2>
          {!!data?.records.length && !busy && !error && <small>最新一笔在最右边</small>}
        </div>
        <div className="pad od-stack g16">
          {!compact && (
            <div className="adminLine">
              {(['source', 'event_type', 'direction', 'limit'] as const).map((k, i) => (
                <label className="field" key={k}>
                  {['来自哪里', '发生了什么', '反差走向', '显示条数'][i]}
                  <select
                    aria-label={['来自哪里', '发生了什么', '反差走向', '显示条数'][i]}
                    value={filters[k]}
                    onChange={(e) =>
                      setFilters({
                        ...filters,
                        [k]: k === 'limit' ? Number(e.target.value) : e.target.value,
                      })
                    }
                  >
                    {k !== 'limit' && <option value="">不限</option>}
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
                            ? '最新 ' + v + ' 条'
                            : v}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <button className="quiet" onClick={() => setFilters({ ...initial })}>
                重置筛选
              </button>
            </div>
          )}
          {busy ? (
            <p role="status">正在读取养成日记…</p>
          ) : error ? (
            <div role="alert">
              {error}
              <button className="link" onClick={() => setFilters({ ...filters })}>
                再试一次
              </button>
            </div>
          ) : data?.records.length ? (
            <Chart records={data.records} />
          ) : (
            <div className="empty">{filters.direction || filters.event_type || filters.source ? '没有匹配的日记。点「重置筛选」看看其他变化。' : '还没记下第一笔。等一次聊天评估结束，或手动保存一个档位，再来看看。'}</div>
          )}
        </div>
      </section>
      {!compact && !busy && !error && !!data?.records.length && (
        <section className="card assessments">
          <div className="bar">
            <h2>每一笔变化</h2>
            <small>从最近一次看起 · {data.records.length} 条</small>
          </div>
          <div className="rows">
            <div className="dataGrid tableHead">
              <span>何时何地</span>
              <span>事件与当事人</span>
              <span>走向与幅度</span>
              <span>前后对照</span>
              <span>变化缘由</span>
            </div>
            {data.records.map((r, i) => (
              <div key={i} className="dataGrid">
                <Cell label="何时何地">
                  {r.start_timestamp != null && new Date(r.start_timestamp).toLocaleString() + ' 到 '}
                  {new Date(r.timestamp).toLocaleString()}
                  <br />
                  {r.source}
                </Cell>
                <Cell label="事件与当事人">
                  <span>
                    {r.event_type}
                    {r.count && ' · ' + r.count + ' 次'}
                  </span>
                  <br />
                  {r.target}
                </Cell>
                <Cell label="走向与幅度">
                  {trends[r.direction as Progress['trend']]}{r.event_type === '互动评估' && ` · 影响强度 ${r.strength}`}
                  <br />
                  <span>
                    实际变动 {points(r.delta) > 0 ? '+' : ''}
                    {points(r.delta)} 个百分点
                  </span>
                </Cell>
                <Cell label="前后对照">
                  反差值 {percent(r.before.x)} → {percent(r.after.x)}
                  <br />
                  习惯值 {percent(r.before.h)} → {percent(r.after.h)}
                </Cell>
                <Cell label="变化缘由">
                  <p>{r.reason}</p>
                  <small>
                    调教目标 {percent(r.threshold)} · {r.completion_active ? '不再回落' : '未锁定'}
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
  if (!state.settings.enabled) return '已暂停反差' as const
  if (state.diagnostics.some((d) => d.status === 'error') || state.personas.some(unhealthy))
    return '有异常' as const
  if (!(state.host_meta.chat_models?.length) || missingModel(state)) return '需配置模型' as const
  return '运行正常' as const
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
    'fusion.clear': '删除所有合成缓存？',
    'fusion.rebuild': '为全部档案重新合成？',
  }
  return (
    <div className="adminStack">
      <header className="hero">
        <div className="grow">
          <h1>养成日记</h1>
          {tab === 'progress' && persona && <p className="sub">{range(state.bindings, persona.id)}</p>}
        </div>
        {tab === 'progress' && persona && (
          <label className="field">
            选择档案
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
      <div className="segTabs" role="tablist" aria-label="日记和运行状态">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'progress'}
          className={tab === 'progress' ? 'active' : ''}
          onClick={() => setTab('progress')}
        >
          每次变化
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'diagnostics'}
          className={tab === 'diagnostics' ? 'active' : ''}
          onClick={() => setTab('diagnostics')}
        >
          运行检查
          {hasIssue ? (
            <i className="dot red" aria-hidden="true" />
          ) : serviceStatus === '需配置模型' ? (
            <i className="dot amber" aria-hidden="true" />
          ) : null}
        </button>
      </div>
      {tab === 'progress' ? (
        <div className="adminStack" role="tabpanel" aria-label="每次变化">
          {!persona ? (
            <section className="card empty">
              <h3>还没有能写进日记的角色</h3>
              <p className="sub">先建一份档案。等角色有了变化，再来看看是哪次聊天起了作用。</p>
              <button className="primary" onClick={() => open('')}>
                新建角色档案
              </button>
            </section>
          ) : (
            <>
              <section className="card">
                <div className="bar">
                  <h2>
                    现在走到了 ·{' '}
                    {persona.base_persona_id ? stages[stageOf(persona.growth.x)][0] : '只用私下设定'}
                  </h2>
                  <span className="tag">{growthStatus(persona, state.settings.enabled)}</span>
                  {persona.base_persona_id && persona.growth.completion_active && <span className="tag">调教完成</span>}
                </div>
                <div className="pad od-stack g16">
                  <Metrics value={persona.growth} />
                  <small>
                    她今天敢说“别来接我”，下周还敢吗？实线是当下的反差，虚线是慢慢养成的习惯。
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
        <div className="adminStack" role="tabpanel" aria-label="运行检查">
          <section className="card">
            <div className="bar">
              <h2>运行检查</h2>
              <span className={'tag ' + (serviceStatus === '运行正常' ? 'ok' : 'amber')}>
                {serviceStatus}
              </span>
            </div>
            <div className="pad od-stack g16">
              <p>
                {state.settings.enabled ? '反差已开启' : '反差暂停中'} ·{' '}
                {state.host_meta.platforms?.length ?? 0} 个机器人 · {models.length} 个聊天模型可选 ·{' '}
                {decisionModels.length} 个决策模型可选
              </p>
              {state.diagnostics.map((d, i) => (
                <div className={d.status === 'error' ? 'notice alert' : 'infoBox'} key={i}>
                  {d.message}
                </div>
              ))}
              {missingModel(state) && <p className="notice alert">有模型找不到了。请在「全局设置」换一个可用的模型。</p>}
              {!models.length && (
                <p className="notice alert">还没有聊天模型。请在 AstrBot 添加，再点顶部的「重新载入」。</p>
              )}
              {paused.map((p) => (
                <p key={p.id} className="notice alert">
                  {p.name} · {p.growth.paused_reason}
                </p>
              ))}
              {healthy && state.settings.enabled && <small>最近没有异常记录。</small>}
            </div>
          </section>
          <section className="card">
            <div className="bar">
              <h2>已合成的设定</h2>
              <button className="btn" disabled={!state.personas.some(p => p.base_persona_id)} onClick={() => select('fusion.rebuild')}>
                重新合成全部
              </button>
              <button className="btn" disabled={!state.personas.length} onClick={() => select('fusion.clear')}>
                清空合成缓存
              </button>
            </div>
            <div className="rows">
              {state.personas.map((p) => (
                <div key={p.id} className="miniRow">
                  <b>{p.name}</b>
                  <Cache persona={p} write={write} />
                </div>
              ))}
              {!state.personas.length && <div className="empty">还没有建档</div>}
            </div>
          </section>
        </div>
      )}
      {op && (
        <Modal
          title={titles[op]}
          label={op === 'fusion.clear' ? '清空合成缓存' : '重新合成全部'}
          close={() => select('')}
          confirm={async () => {
            await write(op, {})
            select('')
          }}
        >
          <p>这次会处理全部 {state.personas.length} 份档案的合成缓存。对话绑定和养成进度不变。</p>
        </Modal>
      )}
    </div>
  )
}
