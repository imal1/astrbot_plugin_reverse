import { useState } from 'react'
import { stageOf, stages } from './Fusion'
import { Plus, Upload, Search } from 'lucide-react'
import { Cell, range, percent } from './ui'
import type { Snapshot } from './types'
import logo from '../../logo.png'

export const unhealthy = (p: Snapshot['personas'][number]) =>
  !!p.growth.paused_reason || !!p.fusion_cache.last_error || ['degraded', 'failed'].includes(p.fusion_cache.status)

export function growthStatus(p: Snapshot['personas'][number], enabled: boolean) {
  if (!p.growth.enabled) return '养成已关'
  return !enabled || p.growth.paused_reason ? '暂停中' : '正在养成'
}

export function Overview({ state, open, upload, bind }: {
  state: Snapshot
  open: (id: string) => void
  upload: () => void
  bind: (id: string) => void
}) {
  const [filter, setFilter] = useState('全部档案')
  const [query, setQuery] = useState('')
  const items = state.personas.filter((p) => {
    if (!p.name.toLowerCase().includes(query.trim().toLowerCase())) return false
    const bound = state.bindings.some((b) => b.persona_id === p.id)
    switch (filter) {
      case '已指定': return bound
      case '未指定': return !bound
      case '正在养成': return growthStatus(p, state.settings.enabled) === '正在养成'
      case '有异常': return unhealthy(p)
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
      <p>当着一桌人，她连程屿的顺风车都不肯搭。<br />今晚，她却把房卡压在请柬上，拍给男友看。</p>
      <p className="sub">在档案里写下角色的另一面。先试聊，等你选好对话才会生效。</p>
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
          <div className="filters" role="group" aria-label="按档案状态筛选">
            {['全部档案', '已指定', '未指定', '正在养成', '有异常'].map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>
            ))}
          </div>
          <label className="search"><Search /><input type="search" aria-label="搜索角色档案" placeholder="输入档案名查找" value={query} onChange={e => setQuery(e.target.value)} /></label>
        </div>
        <div className="rows">
          {!!items.length && <div className="dataGrid tableHead">
            {['档案名', '平日的模样', '当前反差', '自动养成', '谁能见到', '管理'].map((t) => <span key={t}>{t}</span>)}
          </div>}
          {items.map((p) => {
            const scope = range(state.bindings, p.id)
            return <div className="dataGrid" key={p.id}>
              <button className="nameBtn" onClick={() => open(p.id)}>
                <span className="avatar" aria-hidden="true">{Array.from(p.name)[0]}</span>
                <span>{p.name}{unhealthy(p) && <small className="err">有异常</small>}</span>
              </button>
              <Cell label="平日的模样">{p.base_persona_id ? state.host_meta.base_personas.find((b) => b.id === p.base_persona_id)?.name || '找不到原人格' : '不参考原人格'}</Cell>
              <Cell label="当前反差">{p.base_persona_id ? <>{percent(p.growth.x)} <small>{stages[stageOf(p.growth.x)][0]}</small></> : '—'}</Cell>
              <Cell label="自动养成">{growthStatus(p, state.settings.enabled)}</Cell>
              <Cell label="谁能见到"><button className="link" onClick={() => bind(p.id)}>{scope === '未指定' ? '选对话' : scope}</button></Cell>
              <button className="link editLink" onClick={() => open(p.id)}>修改</button>
            </div>
          })}
          {!items.length && <div className="empty">
            <h3>没有匹配的档案</h3>
            <button className="link" onClick={() => { setQuery(''); setFilter('全部档案') }}>查看全部档案</button>
          </div>}
        </div>
      </section>
    </div>
  )
}
