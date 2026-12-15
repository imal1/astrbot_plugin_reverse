import { useState } from 'react'
import { ChevronLeft, MessageSquare, Save } from 'lucide-react'
import { Modal, count } from './ui'
import { HistoryInit } from './History'
import { More } from './Sharing'
import { Preview } from './Preview'
import { Fusion, pairCount, stages } from './Fusion'
import { request, failure } from './lib/bridge'
import { ImpactList } from './ui'
import type { Draft, Persona, Snapshot, Write, Stage, Impact } from './types'

type Props = {
  growth?: () => void
  removed?: () => void
  persona?: Persona
  state?: Snapshot
  scope?: string
  write?: Write
  dirty?: (v: boolean) => void
  back?: () => void
  saved?: (id: string) => void
}
function config(p?: Persona): Draft {
  return {
    name: p?.name ?? '',
    body: p?.body ?? '',
    fixed_settings: p?.fixed_settings ?? '',
    base_persona_id: p?.base_persona_id ?? null,
    examples: p?.examples ?? [],
    example_stage: p?.example_stage ?? 'full',
    example_mode: p?.example_mode ?? 'follow_persona',
  }
}
export function Editor({
  persona: p,
  state,
  scope = '未绑定',
  write,
  dirty,
  back,
  saved,
  removed,
  growth,
}: Props) {
  const [history, init] = useState(false)
  const [draft, setDraft] = useState(() => config(p)),
    [changed, setChanged] = useState(false),
    [preview, setPreview] = useState(false),
    [confirm, setConfirm] = useState(false),
    [error, setError] = useState('')
  const [stage, selectStage] = useState<Stage>(),
    [impact, setImpact] = useState<Impact>(),
    [loading, setLoading] = useState(false)
  const value = stage ? stages[stage][1] : (p?.growth.x ?? 100)
  const bases = state?.host_meta.base_personas ?? []
  const action = !p ? 'persona.create' : stage ? 'growth.set_stage' : 'persona.update'
  const data = p ? { ...draft, id: p.id, content_revision: p.content_revision } : draft
  const payload =
    p && stage
      ? { persona_id: p.id, progress_revision: p.growth.progress_revision, stage, draft: data }
      : stage
        ? { ...data, stage }
        : data
  function change(next: Partial<Draft>) {
    if (next.base_persona_id === null) init(false)
    setDraft({ ...draft, ...next })
    setChanged(true)
    dirty?.(true)
    setError('')
  }
  function invalid(field: string, message: string) {
    setError(message)
    document.getElementById(field)?.focus()
    return false
  }
  function validate(trial = false) {
    if ((!trial && !draft.name.trim()) || count(draft.name.trim()) > 24)
      return invalid('name', '人格名称必填，最多 24 字。')
    if (!draft.body.trim() || count(draft.body.trim()) > 2000)
      return invalid('body', '反差人格正文必填，最多 2,000 字。')
    if (count(draft.fixed_settings) > 2000) return invalid('fixed', '固定设定最多 2,000 字。')
    for (const [i, pair] of draft.examples.entries())
      for (const k of ['user', 'assistant'] as const)
        if (!pair[k].trim()) return invalid(k + i, '请补全第 ' + (i + 1) + ' 对问答。')
    if (pairCount(draft) > 2000) return invalid('user0', '问答内容合计最多 2,000 字。')
    setError('')
    return true
  }
  async function review() {
    if (!validate()) return
    if (stage && p) {
      setLoading(true)
      try {
        setImpact(await request('impact', { action, payload }))
      } catch (e) {
        setError(failure(e))
        return
      } finally {
        setLoading(false)
      }
    }
    setConfirm(true)
  }
  async function submit() {
    if (!write) return
    const result = await write(
      action,
      stage && p ? { ...payload, impact_id: impact?.impact_id } : payload,
    )
    setConfirm(false)
    setChanged(false)
    dirty?.(false)
    saved?.(result.selected_id || p?.id || '')
  }
  return (
    <>
      <div className="backlist">
        <button className="link" onClick={back}>
          <ChevronLeft />
          反差人格
        </button>
      </div>
      <header className="hero">
        <div className="grow">
          <h1>{draft.name || '新建反差人格'}</h1>
          <div className="info">
            <span className={changed || !p ? 'tag amber' : 'tag ok'}>
              {changed || !p ? '草稿未保存' : '已保存'}
            </span>
            <span>{scope}</span>
            {p && growth && (
              <button className="link" onClick={growth}>
                反差养成 · {p.growth.enabled ? '已开启' : '未开启'}
              </button>
            )}
          </div>
        </div>
        <div className="actions od-row">
          {p && state && write && saved && removed && (
            <More
              state={state}
              write={write}
              persona={p}
              saved={saved}
              removed={removed}
              changed={changed}
            />
          )}
          <button className="btn previewButton" onClick={() => validate(true) && setPreview(true)}>
            <MessageSquare />
            预览
          </button>
          {!history && (
            <button className="primary" disabled={loading} onClick={review}>
              <Save />
              {loading ? '核对中…' : '保存更改'}
            </button>
          )}
        </div>
      </header>
      {error && (
        <div className="notice alert mb" role="alert">
          {error}
        </div>
      )}
      <fieldset
        disabled={loading}
        className={'config editor panes ' + (!draft.base_persona_id ? 'standalone' : '')}
      >
        <section className="card">
          <div className="bar">
            <h2>人格设定</h2>
          </div>
          <div className="editorbody">
            <div className="field">
              <label htmlFor="name">
                人格名称 <span className="req">*</span>
                <span className="counter">{count(draft.name)}/24</span>
              </label>
              <input
                id="name"
                value={draft.name}
                placeholder="给这份反差人格起个名字"
                onChange={(e) => change({ name: e.target.value })}
              />
            </div>
            <div className="field textbody">
              <label htmlFor="body">
                反差人格正文 <span className="req">*</span>
                <span className="counter">{count(draft.body)}/2000</span>
              </label>
              <textarea
                id="body"
                placeholder="描述角色的另一面、说话方式与行为习惯…"
                value={draft.body}
                onChange={(e) => change({ body: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="fixed">
                固定设定 <small>可选</small>
                <span className="counter">{count(draft.fixed_settings)}/2000</span>
              </label>
              <textarea
                id="fixed"
                placeholder="各档位都要保留的身份、称呼与边界"
                value={draft.fixed_settings}
                onChange={(e) => change({ fixed_settings: e.target.value })}
              />
            </div>
            {!p && draft.base_persona_id && state && write && saved && (
              <>
                <label className="od-row wrap">
                  <input
                    type="checkbox"
                    checked={history}
                    onChange={(e) => {
                      init(e.target.checked)
                      selectStage(undefined)
                      change({})
                    }}
                  />
                  根据已有记忆评估
                </label>
                {history && (
                  <HistoryInit
                    state={state}
                    draft={draft}
                    write={write}
                    saved={saved}
                    validate={validate}
                  />
                )}
              </>
            )}
          </div>
        </section>
        <Fusion
          history={history}
          draft={draft}
          change={change}
          bases={bases}
          persona={p}
          stage={stage}
          setStage={(v) => {
            selectStage(v)
            change({})
          }}
          write={write}
        />
      </fieldset>
      {preview && (
        <Preview
          draft={draft}
          value={value}
          base={bases.find((b) => b.id === draft.base_persona_id)}
          onClose={() => setPreview(false)}
        />
      )}
      {confirm && (
        <Modal title="确认保存" label="确认保存" close={() => setConfirm(false)} confirm={submit}>
          <b>{draft.name}</b>
          {stage && (
            <p>
              同步当前反差程度和习惯值到 {value}%，清除趋势，保留固化程度。
              {p && impact
                ? '完成保护从' +
                  (p.growth.completion_active ? '已达成' : '未达成') +
                  '变为' +
                  (impact.completion_active ? '已达成' : '未达成') +
                  '。'
                : ''}
            </p>
          )}
          {stage && impact && <ImpactList impact={impact} personas={state?.personas ?? []} />}
          <p>
            {scope}。
            {scope === '未绑定' ? '保存不会改变现有对话。' : '已绑定场景从下一条消息使用新配置。'}
          </p>
        </Modal>
      )}
    </>
  )
}
