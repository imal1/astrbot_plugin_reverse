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

export function Users({
  items,
  platforms,
  admins = false,
  weights = false,
  change,
}: {
  items: Weighted[]
  platforms: Platform[]
  admins?: boolean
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
      return setError('请选择机器人，再填写对方的账号 ID（1 至 64 个字符）。')
    if (admins && /[:\x00-\x1f\x7f]/.test(user_id)) return setError('请填写账号 ID，不要填写完整的会话标识。')
    const i = items.findIndex(
      (m) =>
        m.user_id === user_id &&
        m.platform === p.platform &&
        m.platform_instance_id === p.platform_instance_id,
    )
    if (i !== -1) return setError('这个账号已列在第 ' + (i + 1) + ' 行，无须重复添加。')
    change([...items, { ...p, user_id, ...(weights ? { weight: null } : {}) }])
    setError('')
    setUser('')
  }

  return (
    <div className="od-stack g8">
      <div className="adminLine endline">
        <label className="field">
          {admins ? '管理的机器人' : '收消息的机器人'}
          <select value={idx} onChange={(e) => select(+e.target.value)}>
            {!platforms.length && <option>暂无可用机器人</option>}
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
          {admins ? '添加管理员' : weights ? '设置个人权重' : '加入名单'}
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
                aria-label={m.user_id + ' 的权重'}
                type="number"
                min="0"
                step="any"
                placeholder="沿用默认值"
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
  evolution: '养成规则',
  access: '参与成员',
  manual: '手动换档',
} as const

type Part = keyof typeof titles
const sections = Object.keys(titles) as Part[]
type Pending = Partial<Record<Part, Partial<Growth>>>

const trendText = { up: '上升', flat: '持平', down: '下降' } as const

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
      return setError('权重不能为负数。填 0 表示该成员的互动不计入养成。')
    if (part === 'evolution' && count(d.guide) > 2000) return setError('「评估条件」最多 2,000 字。')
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
        <h2>请先选择基础人格</h2>
        <p>自动养成需要一份可用的 AstrBot 基础人格。重新选择不会丢失已有进度。</p>
        <button type="button" className="primary" onClick={() => open(p.id)}>
          选择基础人格
        </button>
      </section>
    )

  return (
    <>
      <section className="card growthSummary" aria-label="当前养成进度">
        <div className="growthSummaryBar">
          <div className="growthSummaryMain">
            <div className="od-row wrap">
              <b>{stages[stageOf(g.x)][0]}</b>
              <span className="tag">{g.enabled ? growthStatus(p, state.settings.enabled) : '自动养成未开启'}</span>
              {g.completion_active && <span className="tag amber">达标保护中</span>}
            </div>
            <div className="growthKpis">
              <span>
                反差值 <b>{percent(g.x)}</b>
              </span>
              <span>
                习惯值 <b>{percent(g.h)}</b>
              </span>
              <span>
                习惯稳定度 <b>{percent(g.c)}</b>
              </span>
              <span>
                近期趋势 <b>{trendText[g.trend]}</b>
              </span>
            </div>
          </div>
          {viewRecords && (
            <button type="button" className="btn compactBtn" onClick={viewRecords}>
              查看记录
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

      <div className="segTabs" role="tablist" aria-label="养成设置">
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
              {isDirty && <i className="dot amber" aria-label="本页尚未保存" />}
            </button>
          )
        })}
      </div>

      <fieldset disabled={loading} className="growthPane">
        {activeTab === 'evolution' && (
          <section className="card" role="tabpanel" aria-label={titles.evolution}>
            <div className="bar">
              <h2>自动养成设置</h2>
              {parts.evolution && <span className="tag amber">未保存</span>}
            </div>
            <div className="pad od-stack g16">
              <Toggle on={d.enabled} set={(enabled) => evolution({ enabled })} hint="根据聊天内容和时间变化更新进度。关闭后进度暂停，重新开启时不会补算。">
                启用自动养成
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
                  变化方向
                  <select
                    value={d.direction}
                    onChange={(e) =>
                      evolution({ direction: e.target.value as Growth['direction'] })
                    }
                  >
                    <option value="both">可升可降</option>
                    <option value="increase_only">只增不减</option>
                    <option value="decrease_only">只减不增</option>
                  </select>
                </label>
                {(['min_degree', 'max_degree'] as const).map((k, i) => (
                  <label key={k} className="field">
                    {i ? '反差上限' : '反差下限'} %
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
                <label htmlFor="growth-guide">评估条件 <small>仅供评估模型参考</small><span className="counter">{count(d.guide)}/2000</span></label>
                <textarea id="growth-guide" aria-label="评估条件" value={d.guide} onChange={e => evolution({guide:e.target.value})} placeholder="写明哪些互动会增强或减弱反差，哪些情况不影响进度。例如，主动解释原因时增强，只回复问候时不变。" />
              </div>
              <div className="growthDivider" />
              <Toggle on={d.protection_enabled} set={protection_enabled => evolution({ protection_enabled })} hint="习惯值一达标，反差值和习惯值就各自只升不降。仍可手动换档。">达标后防止回落</Toggle>
              {(d.protection_enabled || d.completion_threshold !== null) && <div className="adminLine">
                <label className="field">习惯值目标（%）
                  <input type="number" step="any" placeholder={`留空则使用反差上限 ${percent(d.max_degree)}`} min={1} max={d.max_degree}
                    value={d.completion_threshold ?? ''} onChange={e => evolution({completion_threshold:e.target.value === '' ? null : +e.target.value})} />
                </label>
                <small className="grow">{!d.protection_enabled ? '达标保护已关闭，目标值仍保留。' : g.completion_active ? `已开启达标保护。反差值不低于 ${percent(g.protected_x_floor)}，习惯值不低于 ${percent(g.protected_h_floor)}。` : g.h >= target ? '习惯值已经达标。保存后，反差值和习惯值将只升不降。' : `习惯值距目标还差 ${points(target - g.h)} 个百分点。`}</small>
              </div>}

              <div className="configFoot">
                <small>所有共用这份档案的对话都会受影响</small>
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
              <h2>哪些人的互动会影响进度？</h2>
              {parts.access && <span className="tag amber">未保存</span>}
            </div>
            <div className="pad od-stack g16">
              <label className="field">
                参与范围
                <select
                  aria-label="参与范围"
                  value={d.access_mode}
                  onChange={(e) =>
                    access({ access_mode: e.target.value as Growth['access_mode'] })
                  }
                >
                  <option value="all">所有成员</option>
                  <option value="whitelist">仅限名单内成员</option>
                  <option value="blacklist">排除名单内成员</option>
                </select>
              </label>
              <small>名单只决定谁的互动计入养成，不限制聊天权限。共用档案的对话共享进度，记忆权限不变。</small>
              {d.access_mode === 'whitelist' && !d.access_members.length && (
                <p className="notice alert">名单为空。保存后，所有人的互动都不计入养成，进度仍会随时间变化。</p>
              )}
              {d.access_mode !== 'all' && (
                <Users
                  platforms={platforms}
                  items={d.access_members}
                  change={(access_members) => access({ access_members })}
                />
              )}
              <details>
                <summary>成员影响权重</summary>
                <div className="od-stack g16">
                  <small>权重越高，同样的互动对进度影响越大。留空沿用默认权重，填 0 则不计入养成。</small>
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
                    清除个人权重并将默认权重恢复为 1
                  </button>
                </div>
              </details>
              <div className="configFoot">
                <small>所有共用这份档案的对话都会受影响</small>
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
              <h2>选择反差档位</h2>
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
                <small>档位说明</small>
                <p>{stages[stage ?? stageOf(g.x)][3]}</p>
              </div>
              <small>
                {stage ? `确认后，反差值和习惯值将一同变为 ${stages[stage][1]}%。近期趋势归零，习惯稳定度不变。` : `当前反差值 ${percent(g.x)}。可选范围为 ${percent(g.min_degree)} 到 ${percent(g.max_degree)}。选中档位查看说明，确认后生效。`}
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
                }}>撤销选档</button>}
                <button
                  type="button"
                  className="primary"
                  disabled={!stage || stages[stage][1] < g.min_degree || stages[stage][1] > g.max_degree}
                  onClick={() => review('manual', 'growth.set_stage')}
                >
                  应用所选档位
                </button>
              </div>
            </div>
          </section>
        )}
      </fieldset>

      {(error || loading) && (
        <Modal title="核对进度变化" close={() => setError('')}>
          {error ? (
            <span role="alert" className="err">
              {error}
            </span>
          ) : (
            '正在计算新的进度…'
          )}
        </Modal>
      )}
      {conflict && (
        <Modal
          title={conflict.boundsError ? '当前进度不在新范围内' : '档案有了新版本'}
          label={conflict.boundsError ? '同步进度，重设范围' : '同步并重新预览'}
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
            {conflict.boundsError || '请先同步进度，再核对受影响的对话。'}未保存的内容还在。
          </p>
        </Modal>
      )}
      {pending && (
        <Modal
          title={pending.action === 'growth.reset' ? '恢复建档时的进度？' : titles[pending.part]}
          danger={pending.action === 'growth.reset'}
          label={pending.action === 'growth.reset' ? '恢复建档进度' : '确认保存'}
          close={() => setPending(undefined)}
          confirm={submit}
        >
          <b>
            {p.name} · {titles[pending.part]}
          </b>
          {changedParts.includes(pending.part) && (
            <p className="notice alert">有人改过这份档案。保存时，你改过的字段会以本页为准。请再核对一次。</p>
          )}
          {pending.impact.progress && <Metrics value={pending.impact.progress} />}
          {pending.action === 'growth.reset' && <p>恢复建档时的进度。超出当前范围的数值会调至上限或下限，绑定和养成记录保留。</p>}
          {pending.impact.completion_active != null && pending.impact.completion_active !== g.completion_active && <p>{pending.impact.completion_active ? '保存后将启用达标保护，反差值和习惯值只升不降。' : '保存后将解除达标保护。'}</p>}
          {Object.keys(parts).some(k => k !== pending.part) && <small>只保存这一页。其他页签上的草稿会保留。</small>}
          <ImpactList personas={state.personas} impact={pending.impact} />
        </Modal>
      )}
    </>
  )
}
