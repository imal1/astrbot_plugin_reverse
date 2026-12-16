import { useState } from 'react'
import { sources, stageOf, stages } from './Fusion'
import { Plus, Upload } from 'lucide-react'
import { Cell, range, percent } from './ui'
import type { Snapshot } from './types'
export const unhealthy = (p: Snapshot['personas'][number]) =>
  !!p.growth.paused_reason ||
  !!p.fusion_cache.last_error ||
  ['degraded', 'failed'].includes(p.fusion_cache.status)
export function Overview({
  state,
  open,
  upload,
}: {
  state: Snapshot
  open: (id: string) => void
  upload?: () => void
}) {
  const [filter, setFilter] = useState('全部')
  const items = state.personas.filter((p) => {
    const bound = state.bindings.some((b) => b.persona_id === p.id)
    return (
      filter === '全部' ||
      (filter === '已绑定'
        ? bound
        : filter === '未绑定'
          ? !bound
          : filter === '养成中'
            ? p.growth.enabled
            : unhealthy(p))
    )
  })
  return (
    <div className="adminStack">
      <header className="hero">
        <div className="grow">
          <h1>反差人格</h1>
          <p className="sub">独立维护角色的另一面，绑定场景后生效。</p>
        </div>
        <div className="actions od-row">
          {upload && (
            <button className="btn" onClick={upload}>
              <Upload />
              导入 JSON
            </button>
          )}
          <button className="primary" onClick={() => open('')}>
            <Plus />
            新建反差人格
          </button>
        </div>
      </header>
      <section className="card persons">
        <div className="bar subnav">
          {['全部', '已绑定', '未绑定', '养成中', '运行异常'].map((f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              className={filter === f ? 'active' : ''}
              onClick={() => setFilter(f)}
            >
              {f}
            </button>
          ))}
        </div>
        <div className="rows">
          <div className="dataGrid tableHead">
            {['反差人格', '基础人格', '档位', '影响范围', '反差养成', '运行状态', '操作'].map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
          {items.map((p) => (
            <div className="dataGrid" key={p.id}>
              <button className="nameBtn" onClick={() => open(p.id)}>
                <span className="avatar">{Array.from(p.name)[0]}</span>
                <span>{p.name}</span>
              </button>
              <Cell label="基础人格">
                {p.base_persona_id
                  ? state.host_meta.base_personas.find((b) => b.id === p.base_persona_id)?.name ||
                    '不可用'
                  : '独立人格'}
              </Cell>
              <Cell label="档位">
                {p.base_persona_id
                  ? stages[stageOf(p.growth.x)][0] + ' ' + percent(p.growth.x)
                  : '独立使用'}
              </Cell>
              <Cell label="影响范围">{range(state.bindings, p.id)}</Cell>
              <Cell label="反差养成">{p.growth.enabled ? '养成中' : '未开启'}</Cell>
              <Cell label="运行状态">
                <span className={'tag ' + (unhealthy(p) ? 'amber' : 'ok')}>
                  {!state.settings.enabled ? '已停用' : unhealthy(p) ? '运行异常' : '正常'}
                </span>
                <small>{sources[p.fusion_cache.source]}</small>
              </Cell>
              <button className="link" onClick={() => open(p.id)}>
                编辑
              </button>
            </div>
          ))}
          {!items.length && (
            <div className="empty">
              <h3>{!state.personas.length ? '还没有反差人格' : '没有符合筛选条件的人格'}</h3>
              {!state.personas.length ? '新建一份人格，即可先用草稿试聊。' : '请切换筛选条件。'}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
