import { useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowUpRight, Plus, Trash2 } from 'lucide-react'
import { request, failure } from './lib/bridge'
import { Metrics } from './Records'
import { growthStatus } from './Overview'
import { stages, stageOf } from './Fusion'
import { Modal, ImpactList, count, percent, points } from './ui'
import type { Persona, Stage, Growth, Management, Platform, Member, Impact } from './types'

export function Toggle({
  on,
  set,
  children,
  hint,
}: {
  on: boolean
  set: (v: boolean) => void
  children: ReactNode
  hint?: ReactNode
}) {
  return (
    <button type="button" role="switch" aria-label={String(children)} className="setting" aria-checked={on} onClick={() => set(!on)}>
      <span><b>{children}</b>{hint && <small>{hint}</small>}</span>
      <span className="switch" aria-hidden="true" />
    </button>
  )
}

type Weighted = Member & { weight?: number | null }

function Users({
  items,
  platforms,
  weights = false,
  change,
}: {
  items: Weighted[]
  platforms: Platform[]
  weights?: boolean
  change: (v: Weighted[]) => void
}) {
  const [idx, select] = useState(0)
  const [user, setUser] = useState('')
  const [error, setError] = useState('')

  function add() {
    const user_id = user.trim()
    const p = platforms[idx]
    if (!p || !user_id || count(user_id) > 64)
      return setError('请选择平台实例并填写 1 至 64 字的用户标识。')
    const i = items.findIndex(
      (m) =>
        m.user_id === user_id &&
        m.platform === p.platform &&
        m.platform_instance_id === p.platform_instance_id,
    )
    if (i !== -1) return setError('与第 ' + (i + 1) + ' 位成员重复，请检查。')
    change([...items, { ...p, user_id, ...(weights ? { weight: null } : {}) }])
    setError('')
    setUser('')
  }

  return (
    <div className="od-stack g8">
      <div className="adminLine endline">
        <label className="field">
          平台实例
          <select value={idx} onChange={(e) => select(+e.target.value)}>
            {!platforms.length && <option>暂无平台实例</option>}
            {platforms.map((p, i) => (
              <option key={i} value={i}>
                {p.platform} / {p.platform_instance_id}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          用户标识
          <input value={user} onChange={(e) => setUser(e.target.value)} />
        </label>
        <button type="button" className="btn" onClick={add}>
          <Plus />
          {weights ? '添加个人权重' : '添加成员'}
        </button>
      </div>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <div className="pool">
        {items.map((m, i) => (
          <div className="member" key={i}>
            <span>
              {i + 1}. {m.platform} / {m.platform_instance_id} · {m.user_id}
            </span>
            {weights && (
              <input
                aria-label={m.user_id + ' 个人权重'}
                type="number"
                min="0"
                step="any"
                placeholder="继承"
                value={m.weight ?? ''}
                onChange={(e) =>
                  change(
                    items.map((a, j) =>
                      j === i
                        ? { ...a, weight: e.target.value === '' ? null : Number(e.target.value) }
                        : a,
                    ),
                  )
                }
              />
            )}
            <button
              type="button"
              className="ic"
              aria-label={'移除 ' + m.user_id}
              onClick={() => change(items.filter((_, j) => i !== j))}
            >
              <Trash2 />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

const titles = {
  evolution: '养成规则',
  access: 'NTR 名单',
  manual: '手动调整',
} as const

type Part = keyof typeof titles
const sections = Object.keys(titles) as Part[]
type Pending = Partial<Record<Part, Partial<Growth>>>

const trendText = { up: '上升', flat: '平稳', down: '下降' } as const

export function GrowthPage({
  state,
  persona: p,
  write,
  dirty,
  open,
  sync,
  viewRecords,
}: Management & {
  persona: Persona
  open: (id: string) => void
  sync: (id: string) => Promise<Persona>
  viewRecords?: () => void
}) {
  const [activeTab, setActiveTab] = useState<Part>('evolution')
  const [parts, patch] = useState<Pending>({})
  const [stage, select] = useState<Stage>()
  const [conflict, setConflict] = useState<{ action: string; part: Part; boundsError?: string }>()
  const [changedParts, setChangedParts] = useState<Part[]>([])
  const [pending, setPending] = useState<{
    action: string
    payload: object
    part: Part
    impact: Impact
  }>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const g = p.growth
  const d = { ...g, ...parts.evolution, ...parts.access }
  const target = d.completion_threshold ?? d.max_degree
  const platforms = state.host_meta.platforms

  function change(part: Part, delta: Partial<Growth>) {
    patch({ ...parts, [part]: { ...parts[part], ...delta } })
    dirty(true)
    setError('')
  }

  const evolution = (v: Partial<Growth>) => change('evolution', v)
  const access = (v: Partial<Growth>) => change('access', v)

  function recover(err: unknown, part: Part, action: string) {
    const detail = err as { code?: string; field?: string } | null
    if (detail?.code === 'version_conflict') setConflict({ part, action })
    else if (
      part === 'evolution' &&
      detail?.code === 'validation_error' &&
      (detail.field === 'min_degree' ||
        detail.field === 'max_degree' ||
        detail.field === 'completion_threshold')
    )
      setConflict({ part, action, boundsError: failure(err) })
    else return false
    return true
  }

  async function review(part: Part, action = 'growth.update_config', current = p) {
    const config = parts[part] ?? {}
    if (
      part === 'access' &&
      [d.default_weight, ...d.member_weights.map((m) => m.weight)].some(
        (w) => w !== null && (!Number.isFinite(w) || w < 0),
      )
    )
      return setError('权重必须是非负有限数值。')
    if (part === 'evolution' && count(d.guide) > 2000) return setError('养成引导不得超过 2,000 字。')
    const payload = {
      persona_id: p.id,
      progress_revision: current.growth.progress_revision,
      ...(action === 'growth.set_stage'
        ? { stage }
        : action === 'growth.update_config'
          ? { content_revision: current.content_revision, ...config }
          : {}),
    }
    setError('')
    setLoading(true)
    try {
      const impact = await request<Impact>('impact', { action, payload })
      setPending({ part, action, payload, impact })
    } catch (e) {
      if (!recover(e, part, action)) setError(failure(e))
    } finally {
      setLoading(false)
    }
  }

  async function submit() {
    if (!pending) return
    try {
      await write(pending.action, { ...pending.payload, impact_id: pending.impact.impact_id })
    } catch (e) {
      if (!recover(e, pending.part, pending.action)) throw e
      setPending(undefined)
      return
    }
    setChangedParts(changedParts.filter((part) => part !== pending.part))
    const next = { ...parts }
    delete next[pending.part]
    patch(next)
    if (pending.part === 'manual') select(undefined)
    dirty(Object.keys(next).length > 0)
    setPending(undefined)
  }

  if (!p.base_persona_id || !state.host_meta.base_personas.some((b) => b.id === p.base_persona_id))
    return (
      <section className="card pad od-stack g16">
        <h2>先选择基础人格</h2>
        <p>独立人格或失效的引用无法自动养成。已保存的共同进度会继续保留。</p>
        <button type="button" className="primary" onClick={() => open(p.id)}>
          选择基础人格
        </button>
      </section>
    )

  return (
    <>
      <section className="card growthSummary" aria-label="当前养成状态摘要">
        <div className="growthSummaryBar">
          <div className="growthSummaryMain">
            <div className="od-row wrap">
              <b>{stages[stageOf(g.x)][0]}</b>
              <span className="tag">{g.enabled ? growthStatus(p, state.settings.enabled) : '自动养成已关'}</span>
              {g.completion_active && <span className="tag amber">调教完成</span>}
            </div>
            <div className="growthKpis">
              <span>
                反差程度 <b>{percent(g.x)}</b>
              </span>
              <span>
                习惯值 <b>{percent(g.h)}</b>
              </span>
              <span>
                习惯牢固度 <b>{percent(g.c)}</b>
              </span>
              <span>
                近期变化 <b>{trendText[g.trend]}</b>
              </span>
            </div>
          </div>
          {viewRecords && (
            <button type="button" className="btn compactBtn" onClick={viewRecords}>
              查看运行记录
              <ArrowUpRight />
            </button>
          )}
        </div>
        {g.paused_reason && (
          <div className="growthSummaryAlert">
            <div className="notice alert">{g.paused_reason}</div>
          </div>
        )}
      </section>

      <div className="segTabs" role="tablist" aria-label="养成配置分区">
        {sections.map((part) => {
          const isDirty = part === 'manual' ? Boolean(stage) : Boolean(parts[part])
          return (
            <button
              key={part}
              type="button"
              role="tab"
              aria-selected={activeTab === part}
              className={activeTab === part ? 'active' : ''}
              onClick={() => setActiveTab(part)}
            >
              {titles[part]}
              {isDirty && <i className="dot amber" aria-label="有未保存更改" />}
            </button>
          )
        })}
      </div>

      <fieldset disabled={loading} className="growthPane">
        {activeTab === 'evolution' && (
          <section className="card" role="tabpanel" aria-label={titles.evolution}>
            <div className="bar">
              <h2>{titles.evolution}</h2>
              {parts.evolution && <span className="tag amber">未保存</span>}
            </div>
            <div className="pad od-stack g16">
              <Toggle on={d.enabled} set={(enabled) => evolution({ enabled })} hint="让角色随聊天和时间慢慢变化。关闭后保留进度，暂停期间不补算。">
                自动养成
              </Toggle>
              <div className="adminLine growthFields">
                <label className="field">
                  养成难度
                  <select
                    value={d.difficulty}
                    onChange={(e) =>
                      evolution({ difficulty: e.target.value as Growth['difficulty'] })
                    }
                  >
                    {Object.entries({
                      very_easy: '极易',
                      easy: '容易',
                      normal: '普通',
                      hard: '困难',
                      very_hard: '极难',
                    }).map(([k, v]) => (
                      <option value={k} key={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  演变方向
                  <select
                    value={d.direction}
                    onChange={(e) =>
                      evolution({ direction: e.target.value as Growth['direction'] })
                    }
                  >
                    <option value="both">双向</option>
                    <option value="increase_only">只能增加</option>
                    <option value="decrease_only">只能减少</option>
                  </select>
                </label>
                {(['min_degree', 'max_degree'] as const).map((k, i) => (
                  <label key={k} className="field">
                    {i ? '上限' : '下限'} %
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={d[k] || ''}
                      onChange={(e) => evolution({ [k]: +e.target.value })}
                    />
                  </label>
                ))}
              </div>

              <div className="field">
                <label htmlFor="growth-guide">养成引导 <small>仅评估模型可见</small><span className="counter">{count(d.guide)}/2000</span></label>
                <textarea id="growth-guide" aria-label="养成引导" value={d.guide} onChange={e => evolution({guide:e.target.value})} placeholder="例如，知秋主动提起赴约算一次松口。隔了几天，她自己买票，才算习惯加深。" />
              </div>
              <div className="growthDivider" />
              <Toggle on={d.protection_enabled} set={protection_enabled => evolution({ protection_enabled })} hint="看习惯值，不看一时的反差。达标后，反差程度和习惯值只升不降，仍可手动调档。">调教完成后锁住进度</Toggle>
              {(d.protection_enabled || d.completion_threshold !== null) && <div className="adminLine">
                <label className="field">目标习惯值 %
                  <input type="number" step="any" placeholder={`跟随上限 ${percent(d.max_degree)}`} min={1} max={d.max_degree}
                    value={d.completion_threshold ?? ''} onChange={e => evolution({completion_threshold:e.target.value === '' ? null : +e.target.value})} />
                </label>
                <small className="grow">{!d.protection_enabled ? '保护已关闭，目标值会保留。' : g.completion_active ? `保护已生效。反差程度不低于 ${percent(g.protected_x_floor)}，习惯值不低于 ${percent(g.protected_h_floor)}。` : g.h >= target ? '已达到目标，保存后开始保护。' : `习惯值还差 ${points(target - g.h)} 个百分点达标。`}</small>
              </div>}

              <div className="configFoot">
                <small>作用于这份人格的全部绑定场景</small>
                <button
                  type="button"
                  className="primary"
                  disabled={!parts.evolution}
                  onClick={() => review('evolution')}
                >
                  保存养成规则
                </button>
              </div>
            </div>
          </section>
        )}

        <div hidden={activeTab !== 'access'}>
          <section className="card" role="tabpanel" aria-label={titles.access}>
            <div className="bar">
              <h2>{titles.access}</h2>
              {parts.access && <span className="tag amber">未保存</span>}
            </div>
            <div className="pad od-stack g16">
              <label className="field">
                谁的聊天计入养成
                <select
                  aria-label="谁的聊天计入养成"
                  value={d.access_mode}
                  onChange={(e) =>
                    access({ access_mode: e.target.value as Growth['access_mode'] })
                  }
                >
                  <option value="all">所有人</option>
                  <option value="whitelist">只算名单里的人</option>
                  <option value="blacklist">排除名单里的人</option>
                </select>
              </label>
              <small>没被选中的人照样能见到这一面，只是他们说的话不影响养成。聊天记忆仍按原来的权限隔开。</small>
              {d.access_mode === 'whitelist' && !d.access_members.length && (
                <p className="notice alert">名单还是空的。现在保存，所有人的聊天都不计入养成。</p>
              )}
              {d.access_mode !== 'all' && (
                <Users
                  platforms={platforms}
                  items={d.access_members}
                  change={(access_members) => access({ access_members })}
                />
              )}
              <details>
                <summary>高级设置 · 影响权重</summary>
                <div className="od-stack g16">
                  <small>留空继承默认，0 不贡献，数值不可为负。</small>
                  <label className="field">
                    默认权重
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={Number.isFinite(d.default_weight) ? d.default_weight : ''}
                      onChange={(e) => access({ default_weight: e.target.valueAsNumber })}
                    />
                  </label>
                  <Users
                    weights
                    platforms={platforms}
                    items={d.member_weights}
                    change={(items) =>
                      access({
                        member_weights: items.map((m) => ({ ...m, weight: m.weight ?? null })),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => access({ default_weight: 1, member_weights: [] })}
                  >
                    恢复默认权重
                  </button>
                </div>
              </details>
              <div className="configFoot">
                <small>作用于这份人格的全部绑定场景</small>
                <button
                  type="button"
                  className="primary"
                  disabled={!parts.access}
                  onClick={() => review('access')}
                >
                  保存成员设置
                </button>
              </div>
            </div>
          </section>
        </div>

        {activeTab === 'manual' && (
          <section className="card" role="tabpanel" aria-label={titles.manual}>
            <div className="bar">
              <h2>{titles.manual}</h2>
              {stage && <span className="tag amber">未保存</span>}
            </div>
            <div className="pad od-stack g16">
              <div className="levels">
                {(Object.keys(stages) as Stage[]).map((k) => (
                  <button
                    type="button"
                    key={k}
                    title={stages[k][2]}
                    disabled={stages[k][1] < g.min_degree || stages[k][1] > g.max_degree}
                    aria-pressed={stage === k}
                    className={'step ' + (stage === k ? 'here' : '')}
                    onClick={() => {
                      select(k)
                      change('manual', {})
                    }}
                  >
                    {stages[k][0]}
                    <small>{stages[k][1]}%</small>
                    {stageOf(g.x) === k && <span className="currentStage">当前</span>}
                  </button>
                ))}
              </div>
              <div className="stageLine" aria-live="polite">
                <small>知秋的周五 · 档位示例</small>
                <p>“{stages[stage ?? stageOf(g.x)][3]}”</p>
              </div>
              <small>
                {stage ? `保存后，反差程度和习惯值都会变成 ${stages[stage][1]}%。近期变化归零，习惯牢固度不变。` : `当前反差程度 ${percent(g.x)}，可选范围 ${percent(g.min_degree)} 至 ${percent(g.max_degree)}。选档只预览，保存后才生效。`}
              </small>
              <div className="configFoot">
                <button
                  type="button"
                  className="btn red"
                  onClick={() => review('manual', 'growth.reset')}
                >
                  重置养成
                </button>
                {stage && <button className="quiet end" onClick={() => {
                  const next = {...parts}
                  delete next.manual
                  patch(next)
                  select(undefined)
                  dirty(Object.keys(next).length > 0)
                }}>撤销选档</button>}
                <button
                  type="button"
                  className="primary"
                  disabled={!stage || stages[stage][1] < g.min_degree || stages[stage][1] > g.max_degree}
                  onClick={() => review('manual', 'growth.set_stage')}
                >
                  保存档位
                </button>
              </div>
            </div>
          </section>
        )}
      </fieldset>

      {(error || loading) && (
        <Modal title="检查影响范围" close={() => setError('')}>
          {error ? (
            <span role="alert" className="err">
              {error}
            </span>
          ) : (
            '正在核对…'
          )}
        </Modal>
      )}
      {conflict && (
        <Modal
          title={conflict.boundsError ? '请核对养成范围' : '配置或进度已更新'}
          label={conflict.boundsError ? '同步进度并调整范围' : '同步最新数据并重新预览'}
          close={() => setConflict(undefined)}
          confirm={async () => {
            const current = await sync(p.id)
            if (current.content_revision !== p.content_revision)
              setChangedParts(sections.filter((part) => part !== 'manual' && parts[part]))
            setConflict(undefined)
            if (!conflict.boundsError) await review(conflict.part, conflict.action, current)
          }}
        >
          <p role="alert">
            {conflict.boundsError || '同步后请核对最新进度和影响范围，再确认保存。'}草稿已保留。
          </p>
        </Modal>
      )}
      {pending && (
        <Modal
          title={pending.action === 'growth.reset' ? '确认重置养成？' : titles[pending.part]}
          danger={pending.action === 'growth.reset'}
          label={pending.action === 'growth.reset' ? '确认重置' : '确认保存'}
          close={() => setPending(undefined)}
          confirm={submit}
        >
          <b>
            {p.name} · {titles[pending.part]}
          </b>
          {changedParts.includes(pending.part) && (
            <p className="notice alert">人格配置已变更。确认后将用本分区草稿覆盖你编辑过的字段。</p>
          )}
          {pending.impact.progress && <Metrics value={pending.impact.progress} />}
          {pending.action === 'growth.reset' && <p>进度将回到创建时的数值，仍受当前上下限约束。绑定和历史记录会保留。</p>}
          {pending.impact.completion_active != null && pending.impact.completion_active !== g.completion_active && <p>{pending.impact.completion_active ? '调教完成，自动养成不会再回落。' : '调教完成状态将解除。'}</p>}
          {Object.keys(parts).some(k => k !== pending.part) && <small>其他页签的修改仍是草稿。</small>}
          <ImpactList personas={state.personas} impact={pending.impact} />
        </Modal>
      )}
    </>
  )
}
