import { useState } from 'react'
import { stageOf, stages } from './Fusion'
import { Plus, Upload, Search } from 'lucide-react'
import { Cell, range, percent } from './ui'
import type { Snapshot } from './types'
import logo from '../../logo.png'

export const unhealthy = (p: Snapshot['personas'][number]) =>
  !!p.growth.paused_reason || !!p.fusion_cache.last_error || ['degraded', 'failed'].includes(p.fusion_cache.status)

export function growthStatus(p: Snapshot['personas'][number], enabled: boolean) {
  if (!p.growth.enabled) return '未开启'
  return !enabled || p.growth.paused_reason ? '已暂停' : '养成中'
}

export function Overview({ state, open, upload, bind }: {
  state: Snapshot
  open: (id: string) => void
  upload: () => void
  bind: (id: string) => void
}) {
  const [filter, setFilter] = useState('全部')
  const [query, setQuery] = useState('')
  const items = state.personas.filter((p) => {
    if (!p.name.toLowerCase().includes(query.trim().toLowerCase())) return false
    const bound = state.bindings.some((b) => b.persona_id === p.id)
    switch (filter) {
      case '已绑定': return bound
      case '未绑定': return !bound
      case '养成中': return growthStatus(p, state.settings.enabled) === '养成中'
      case '运行异常': return unhealthy(p)
      default: return true
    }
  })
  const actions = (
    <div className="actions od-row">
      <button className="btn" onClick={upload}><Upload />导入人格</button>
      <button className="primary" onClick={() => open('')}><Plus />新建反差人格</button>
    </div>
  )
  if (!state.personas.length) return (
    <section className="welcome">
      <img src={logo} alt="" />
      <h1>她把星期五圈了起来</h1>
      <p>以前问她想不想去，她只说「我随便问问」。<br />这次，她买好了两张票。</p>
      <p className="sub">写下角色私下的另一面，先试聊。绑定后才会用在对话里。</p>
      {actions}
    </section>
  )
  return (
    <div className="adminStack">
      <header className="hero">
        <h1 className="grow">反差人格 <small>{state.personas.length} 份</small></h1>
        {actions}
      </header>
      <section className="card persons">
        <div className="bar subnav">
          <div className="filters" role="group" aria-label="筛选人格">
            {['全部', '已绑定', '未绑定', '养成中', '运行异常'].map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>
            ))}
          </div>
          <label className="search"><Search /><input type="search" aria-label="搜索人格" placeholder="搜索人格名称" value={query} onChange={e => setQuery(e.target.value)} /></label>
        </div>
        <div className="rows">
          {!!items.length && <div className="dataGrid tableHead">
            {['名称', '基础人格', '反差程度', '养成状态', '使用范围', '操作'].map((t) => <span key={t}>{t}</span>)}
          </div>}
          {items.map((p) => {
            const scope = range(state.bindings, p.id)
            return <div className="dataGrid" key={p.id}>
              <button className="nameBtn" onClick={() => open(p.id)}>
                <span className="avatar" aria-hidden="true">{Array.from(p.name)[0]}</span>
                <span>{p.name}{unhealthy(p) && <small className="err">运行异常</small>}</span>
              </button>
              <Cell label="基础人格">{p.base_persona_id ? state.host_meta.base_personas.find((b) => b.id === p.base_persona_id)?.name || '已失效' : '独立使用'}</Cell>
              <Cell label="反差程度">{p.base_persona_id ? <>{percent(p.growth.x)} <small>{stages[stageOf(p.growth.x)][0]}</small></> : '—'}</Cell>
              <Cell label="养成状态">{growthStatus(p, state.settings.enabled)}</Cell>
              <Cell label="使用范围"><button className="link" onClick={() => bind(p.id)}>{scope === '未绑定' ? '去绑定' : scope}</button></Cell>
              <button className="link editLink" onClick={() => open(p.id)}>编辑</button>
            </div>
          })}
          {!items.length && <div className="empty">
            <h3>没找到符合条件的人格</h3>
            <button className="link" onClick={() => { setQuery(''); setFilter('全部') }}>显示全部人格</button>
          </div>}
        </div>
      </section>
    </div>
  )
}
