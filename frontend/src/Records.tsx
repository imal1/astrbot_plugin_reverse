import { useEffect, useState } from 'react'
import { failure, request } from './lib/bridge'
import type { Logs, LogEntry, Progress, Persona } from './types'
import { Cell, percent, points } from './ui'
const trends = { up: '上升', flat: '平稳', down: '下降' }
export function Metrics({ value: g }: { value: Progress }) {
  const values = [percent(g.x), percent(g.h), percent(g.c), trends[g.trend]]
  return (
    <div className="stats">
      {['反差程度', '习惯值', '固化程度', '变化趋势'].map((title, i) => (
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
        aria-label="从早到晚的反差程度和习惯值"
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
        <text x="54" y="202">
          较早
        </text>
        <text x="570" y="202" textAnchor="end">
          最新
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
          <small>蓝实线 · 绿虚线</small>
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
            <div className="empty">暂无符合条件的变化记录</div>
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
                  {trends[r.direction as Progress['trend']]} · {r.strength}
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
