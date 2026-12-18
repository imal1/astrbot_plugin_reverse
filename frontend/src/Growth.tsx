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
      return setError('先选机器人，再填对方的账号 ID，长度为 1 到 64 个字符。')
    const i = items.findIndex(
      (m) =>
        m.user_id === user_id &&
        m.platform === p.platform &&
        m.platform_instance_id === p.platform_instance_id,
    )
    if (i !== -1) return setError('这个账号已在第 ' + (i + 1) + ' 行，不用再加一次。')
    change([...items, { ...p, user_id, ...(weights ? { weight: null } : {}) }])
    setError('')
    setUser('')
  }

  return (
    <div className="od-stack g8">
      <div className="adminLine endline">
        <label className="field">
          接收消息的机器人
          <select value={idx} onChange={(e) => select(+e.target.value)}>
            {!platforms.length && <option>没有接入机器人</option>}
            {platforms.map((p, i) => (
              <option key={i} value={i}>
                {p.platform} / {p.platform_instance_id}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          账号 ID
          <input value={user} onChange={(e) => setUser(e.target.value)} />
        </label>
        <button type="button" className="btn" onClick={add}>
          <Plus />
          {weights ? '单独设影响力' : '加入名单'}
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
                aria-label={m.user_id + ' 的影响力'}
                type="number"
                min="0"
                step="any"
                placeholder="同默认值"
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
              aria-label={'移除账号 ' + m.user_id}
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
  evolution: '怎样养成',
  access: 'NTR 影响名单',
  manual: '手动选档',
} as const

type Part = keyof typeof titles
const sections = Object.keys(titles) as Part[]
type Pending = Partial<Record<Part, Partial<Growth>>>

const trendText = { up: '渐强', flat: '持平', down: '回落' } as const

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
      return setError('影响力请填 0 或更大的数字。')
    if (part === 'evolution' && count(d.guide) > 2000) return setError('「什么算动了心」最多写 2,000 字。')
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
        <h2>先写好平日的样子</h2>
        <p>自动养成需要一份可用的 AstrBot 原人格。选好后再回来，之前的进度还在。</p>
        <button type="button" className="primary" onClick={() => open(p.id)}>
          回档案选原人格
        </button>
      </section>
    )

  return (
    <>
      <section className="card growthSummary" aria-label="这份档案的养成进度">
        <div className="growthSummaryBar">
          <div className="growthSummaryMain">
            <div className="od-row wrap">
              <b>{stages[stageOf(g.x)][0]}</b>
              <span className="tag">{g.enabled ? growthStatus(p, state.settings.enabled) : '自动养成未开启'}</span>
              {g.completion_active && <span className="tag amber">调教完成</span>}
            </div>
            <div className="growthKpis">
              <span>
                反差值 <b>{percent(g.x)}</b>
              </span>
              <span>
                习惯值 <b>{percent(g.h)}</b>
              </span>
              <span>
                习惯有多牢 <b>{percent(g.c)}</b>
              </span>
              <span>
                近期走势 <b>{trendText[g.trend]}</b>
              </span>
            </div>
          </div>
          {viewRecords && (
            <button type="button" className="btn compactBtn" onClick={viewRecords}>
              翻看日记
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

      <div className="segTabs" role="tablist" aria-label="养成选项">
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
              {isDirty && <i className="dot amber" aria-label="这页有草稿" />}
            </button>
          )
        })}
      </div>

      <fieldset disabled={loading} className="growthPane">
        {activeTab === 'evolution' && (
          <section className="card" role="tabpanel" aria-label={titles.evolution}>
            <div className="bar">
              <h2>聊天会留下什么变化？</h2>
              {parts.evolution && <span className="tag amber">草稿</span>}
            </div>
            <div className="pad od-stack g16">
              <Toggle on={d.enabled} set={(enabled) => evolution({ enabled })} hint="每次聊天都可能留下影响。关掉就停在这里，再开启也不会补算中间这段时间。">
                让聊天改变角色
              </Toggle>
              <div className="adminLine growthFields">
                <label className="field">
                  改变有多难
                  <select
                    value={d.difficulty}
                    onChange={(e) =>
                      evolution({ difficulty: e.target.value as Growth['difficulty'] })
                    }
                  >
                    {Object.entries({
                      very_easy: '一点就通',
                      easy: '容易松口',
                      normal: '循序渐进',
                      hard: '慢热',
                      very_hard: '很难动摇',
                    }).map(([k, v]) => (
                      <option value={k} key={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  反差往哪走
                  <select
                    value={d.direction}
                    onChange={(e) =>
                      evolution({ direction: e.target.value as Growth['direction'] })
                    }
                  >
                    <option value="both">可进可退</option>
                    <option value="increase_only">只许加深</option>
                    <option value="decrease_only">只许回落</option>
                  </select>
                </label>
                {(['min_degree', 'max_degree'] as const).map((k, i) => (
                  <label key={k} className="field">
                    {i ? '最高反差' : '最低反差'} %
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
                <label htmlFor="growth-guide">什么算动了心 <small>只给评估模型看</small><span className="counter">{count(d.guide)}/2000</span></label>
                <textarea id="growth-guide" aria-label="什么算动了心" value={d.guide} onChange={e => evolution({guide:e.target.value})} placeholder="她跟着起哄，不算。她先让男友回家等，把“今晚别来接我”说出口，才算主动。她说“收工”时停下，不扣进度。" />
              </div>
              <div className="growthDivider" />
              <Toggle on={d.protection_enabled} set={protection_enabled => evolution({ protection_enabled })} hint="习惯值达到目标后，反差和习惯值都只升不降。你仍能手动换档。">调教完成后不再回落</Toggle>
              {(d.protection_enabled || d.completion_threshold !== null) && <div className="adminLine">
                <label className="field">完成调教所需的习惯值 %
                  <input type="number" step="any" placeholder={`留空沿用上限 ${percent(d.max_degree)}`} min={1} max={d.max_degree}
                    value={d.completion_threshold ?? ''} onChange={e => evolution({completion_threshold:e.target.value === '' ? null : +e.target.value})} />
                </label>
                <small className="grow">{!d.protection_enabled ? '保护已关闭，原来的目标会保留。' : g.completion_active ? `调教完成。反差至少保留 ${percent(g.protected_x_floor)}，习惯值至少保留 ${percent(g.protected_h_floor)}。` : g.h >= target ? '习惯值已达标。保存后，反差和习惯值只升不降。' : `距离调教完成还差 ${points(target - g.h)} 个百分点。`}</small>
              </div>}

              <div className="configFoot">
                <small>同一份档案下的私聊和群聊都会跟着变</small>
                <button
                  type="button"
                  className="primary"
                  disabled={!parts.evolution}
                  onClick={() => review('evolution')}
                >
                  保存养成方式
                </button>
              </div>
            </div>
          </section>
        )}

        <div hidden={activeTab !== 'access'}>
          <section className="card" role="tabpanel" aria-label={titles.access}>
            <div className="bar">
              <h2>哪些人能影响进度？</h2>
              {parts.access && <span className="tag amber">草稿</span>}
            </div>
            <div className="pad od-stack g16">
              <label className="field">
                谁的话算数
                <select
                  aria-label="谁的话算数"
                  value={d.access_mode}
                  onChange={(e) =>
                    access({ access_mode: e.target.value as Growth['access_mode'] })
                  }
                >
                  <option value="all">每个人都算</option>
                  <option value="whitelist">只听名单里的人</option>
                  <option value="blacklist">忽略名单里的人</option>
                </select>
              </label>
              <small>名单只决定谁能影响进度。共用这份档案的对话都能看到变化，记忆权限保持不变。</small>
              {d.access_mode === 'whitelist' && !d.access_members.length && (
                <p className="notice alert">名单是空的。现在保存，谁的话都不算，进度只会随时间变化。</p>
              )}
              {d.access_mode !== 'all' && (
                <Users
                  platforms={platforms}
                  items={d.access_members}
                  change={(access_members) => access({ access_members })}
                />
              )}
              <details>
                <summary>谁的分量更重</summary>
                <div className="od-stack g16">
                  <small>个人影响力留空就跟随默认值。填 0 表示这个人的互动不计入养成。</small>
                  <label className="field">
                    默认影响力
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
                    清掉个人设置，默认值恢复为 1
                  </button>
                </div>
              </details>
              <div className="configFoot">
                <small>同一份档案下的私聊和群聊都会跟着变</small>
                <button
                  type="button"
                  className="primary"
                  disabled={!parts.access}
                  onClick={() => review('access')}
                >
                  保存影响名单
                </button>
              </div>
            </div>
          </section>
        </div>

        {activeTab === 'manual' && (
          <section className="card" role="tabpanel" aria-label={titles.manual}>
            <div className="bar">
              <h2>听听每一档的语气</h2>
              {stage && <span className="tag amber">草稿</span>}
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
                    {stageOf(g.x) === k && <span className="currentStage">现在</span>}
                  </button>
                ))}
              </div>
              <div className="stageLine" aria-live="polite">
                <small>《星期五，她没有回家》里的知秋</small>
                <p>“{stages[stage ?? stageOf(g.x)][3]}”</p>
              </div>
              <small>
                {stage ? `确认后，反差和习惯值都会调到 ${stages[stage][1]}%。近期走势回到持平，习惯的牢固程度不变。` : `当前反差 ${percent(g.x)}。只能选 ${percent(g.min_degree)} 到 ${percent(g.max_degree)} 之间的档位。选档先看台词，确认后才生效。`}
              </small>
              <div className="configFoot">
                <button
                  type="button"
                  className="btn red"
                  onClick={() => review('manual', 'growth.reset')}
                >
                  重置进度
                </button>
                {stage && <button className="quiet end" onClick={() => {
                  const next = {...parts}
                  delete next.manual
                  patch(next)
                  select(undefined)
                  dirty(Object.keys(next).length > 0)
                }}>取消选档</button>}
                <button
                  type="button"
                  className="primary"
                  disabled={!stage || stages[stage][1] < g.min_degree || stages[stage][1] > g.max_degree}
                  onClick={() => review('manual', 'growth.set_stage')}
                >
                  用这一档
                </button>
              </div>
            </div>
          </section>
        )}
      </fieldset>

      {(error || loading) && (
        <Modal title="核对变化" close={() => setError('')}>
          {error ? (
            <span role="alert" className="err">
              {error}
            </span>
          ) : (
            '正在算出新进度…'
          )}
        </Modal>
      )}
      {conflict && (
        <Modal
          title={conflict.boundsError ? '当前进度超出新范围' : '有更新，先对照一下'}
          label={conflict.boundsError ? '取回进度，重设范围' : '取回更新并重新预览'}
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
            {conflict.boundsError || '先取回最新进度，再看这次会影响哪些对话。'}你的草稿还在。
          </p>
        </Modal>
      )}
      {pending && (
        <Modal
          title={pending.action === 'growth.reset' ? '回到建档时的进度？' : titles[pending.part]}
          danger={pending.action === 'growth.reset'}
          label={pending.action === 'growth.reset' ? '重置到起点' : '保存这次修改'}
          close={() => setPending(undefined)}
          confirm={submit}
        >
          <b>
            {p.name} · {titles[pending.part]}
          </b>
          {changedParts.includes(pending.part) && (
            <p className="notice alert">别人也改过这份档案。保存会覆盖你这次改动的字段，请再检查一遍。</p>
          )}
          {pending.impact.progress && <Metrics value={pending.impact.progress} />}
          {pending.action === 'growth.reset' && <p>将恢复建档时的进度。超出当前范围的数值会调回上下限，绑定和日记会留下。</p>}
          {pending.impact.completion_active != null && pending.impact.completion_active !== g.completion_active && <p>{pending.impact.completion_active ? '这次会达到调教目标，之后进度只升不降。' : '这次会解除调教完成状态。'}</p>}
          {Object.keys(parts).some(k => k !== pending.part) && <small>只保存这一页，其他页的草稿会保留。</small>}
          <ImpactList personas={state.personas} impact={pending.impact} />
        </Modal>
      )}
    </>
  )
}
