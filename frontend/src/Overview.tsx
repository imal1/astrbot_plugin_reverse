import { useState } from 'react'
import { stageOf, stages } from './Fusion'
import { Plus, Upload, Search } from 'lucide-react'
import { Cell, range, percent } from './ui'
import type { Snapshot } from './types'
import logo from '../../logo.png'

export const unhealthy = (p: Snapshot['personas'][number]) =>
  !!p.growth.paused_reason || !!p.fusion_cache.last_error || ['degraded', 'failed'].includes(p.fusion_cache.status)

export function growthStatus(p: Snapshot['personas'][number], enabled: boolean) {
  if (!p.growth.enabled) return '养成未开'
  return !enabled || p.growth.paused_reason ? '已暂停' : '养成中'
}

export function Overview({ state, open, upload, bind }: {
  state: Snapshot
  open: (id: string) => void
  upload: () => void
  bind: (id: string) => void
}) {
  const [filter, setFilter] = useState('返回档案列表')
  const [query, setQuery] = useState('')
  const items = state.personas.filter((p) => {
    if (!p.name.toLowerCase().includes(query.trim().toLowerCase())) return false
    const bound = state.bindings.some((b) => b.persona_id === p.id)
    switch (filter) {
      case '已绑定': return bound
      case '未绑定': return !bound
      case '养成中': return growthStatus(p, state.settings.enabled) === '养成中'
      case '需处理': return unhealthy(p)
      default: return true
    }
  })
  const actions = (
    <div className="actions od-row">
      <button className="btn" onClick={upload}><Upload />导入档案</button>
      <button className="primary" onClick={() => open('')}><Plus />新建角色档案</button>
    </div>
  )
  if (!state.personas.length) return (
    <section className="welcome">
      <img src={logo} alt="" />
      <h1>星期五，她没有回家</h1>
      <p>席上，她说搭他的车不合适。地铁开了十三站，她在心里跟他走了十三站。<br />到了年末，还是那家酒店。这回她没问谁顺路。</p>
      <p className="sub">写下角色的另一面。可以先试聊，绑定对话后才会影响日常聊天。</p>
      {actions}
    </section>
  )
  return (
    <div className="adminStack">
      <header className="hero">
        <h1 className="grow">角色档案 <small>{state.personas.length} 份</small></h1>
        {actions}
      </header>
      <section className="card persons">
        <div className="bar subnav">
          <div className="filters" role="group" aria-label="按状态筛选">
            {['返回档案列表', '已绑定', '未绑定', '养成中', '需处理'].map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>
            ))}
          </div>
          <label className="search"><Search /><input type="search" aria-label="搜索档案" placeholder="按档案名查找" value={query} onChange={e => setQuery(e.target.value)} /></label>
        </div>
        <div className="rows">
          {!!items.length && <div className="dataGrid tableHead">
            {['档案名', '平日模样', '当前反差值', '自动养成', '用在哪些对话', '管理'].map((t) => <span key={t}>{t}</span>)}
          </div>}
          {items.map((p) => {
            const scope = range(state.bindings, p.id)
            return <div className="dataGrid" key={p.id}>
              <button className="nameBtn" onClick={() => open(p.id)}>
                <span className="avatar" aria-hidden="true">{Array.from(p.name)[0]}</span>
                <span>{p.name}{unhealthy(p) && <small className="err">需处理</small>}</span>
              </button>
              <Cell label="平日模样">{p.base_persona_id ? state.host_meta.base_personas.find((b) => b.id === p.base_persona_id)?.name || '原人格失效' : '只用另一面'}</Cell>
              <Cell label="当前反差值">{p.base_persona_id ? <>{percent(p.growth.x)} <small>{stages[stageOf(p.growth.x)][0]}</small></> : '—'}</Cell>
              <Cell label="自动养成">{growthStatus(p, state.settings.enabled)}</Cell>
              <Cell label="用在哪些对话"><button className="link" onClick={() => bind(p.id)}>{scope === '未绑定' ? '绑定对话' : scope}</button></Cell>
              <button className="link editLink" onClick={() => open(p.id)}>修改</button>
            </div>
          })}
          {!items.length && <div className="empty">
            <h3>没找到相符的档案</h3>
            <button className="link" onClick={() => { setQuery(''); setFilter('返回档案列表') }}>显示全部档案</button>
          </div>}
        </div>
      </section>
    </div>
  )
}
