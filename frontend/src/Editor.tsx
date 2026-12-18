import { useState } from 'react'
import { MessageSquare, Save } from 'lucide-react'
import { Modal, count } from './ui'
import { HistoryInit } from './History'
import { More } from './Sharing'
import { Preview } from './Preview'
import { Fusion, modes, pairCount, stages } from './Fusion'
import { request, failure } from './lib/bridge'
import { ImpactList } from './ui'
import type { Draft, Persona, Snapshot, Write, Stage, Impact } from './types'

type Props = {
  growth?: () => void
  bind?: () => void
  sync?: (id: string, baseId: string | null, requireBase?: boolean) => Promise<Persona>
  removed?: () => void
  persona?: Persona
  state?: Snapshot
  scope?: string
  write?: Write
  dirty?: (v: boolean) => void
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
function differences(current: Draft, draft: Draft) {
  function fields(d: Draft) {
    return {
      人格名称: d.name,
      反差人格正文: d.body,
      固定设定: d.fixed_settings,
      基础人格: d.base_persona_id ?? '独立使用',
      示例来源: modes[d.example_mode],
      示例档位: stages[d.example_stage][0],
      对话示例: d.examples.map((pair) => '用户　' + pair.user + '\n助手　' + pair.assistant).join('\n'),
    }
  }
  const latest = fields(current),
    local = fields(draft)
  return (Object.keys(latest) as (keyof typeof latest)[]).map((key) =>
    latest[key] === local[key] ? null : (
      <div key={key} className="raw">
        <b>{key}</b>
        <br />
        最新配置　{latest[key] || '未填写'}
        <br />
        本地草稿　{local[key] || '未填写'}
      </div>
    ),
  )
}
export function Editor({
  persona: p,
  state,
  scope = '未绑定',
  write,
  dirty,
  bind,
  saved,
  removed,
  growth,
  sync,
}: Props) {
  const [history, init] = useState(false)
  const [originalRevision] = useState(p?.content_revision)
  const [conflict, setConflict] = useState(false)
  const [checked, setChecked] = useState(false)
  const updated = p && originalRevision !== p.content_revision
  const [draft, setDraft] = useState(() => config(p)),
    [changed, setChanged] = useState(false),
    [preview, setPreview] = useState(false),
    [confirm, setConfirm] = useState(false),
    [error, setError] = useState(''),
    [invalidField, setInvalidField] = useState('')
  const [stage, selectStage] = useState<Stage>(),
    [impact, setImpact] = useState<Impact>(),
    [loading, setLoading] = useState(false)
  const value = stage ? stages[stage][1] : (p?.growth.x ?? 100)
  const bases = state?.host_meta.base_personas ?? []
  const action = !p ? 'persona.create' : stage ? 'growth.set_stage' : 'persona.update'
  function payload(current = p) {
    const data = current
      ? { ...draft, id: current.id, content_revision: current.content_revision }
      : draft
    if (current && stage)
      return {
        persona_id: current.id,
        progress_revision: current.growth.progress_revision,
        stage,
        draft: data,
      }
    return stage ? { ...data, stage } : data
  }
  function recover(error: unknown) {
    if (!sync || !p || (error as { code?: string } | null)?.code !== 'version_conflict')
      return false
    setConfirm(false)
    setConflict(true)
    return true
  }
  function change(next: Partial<Draft>) {
    if (next.base_persona_id === null) init(false)
    setDraft({ ...draft, ...next })
    setChanged(true)
    dirty?.(true)
    setError('')
    setInvalidField('')
  }
  function invalid(field: string, message: string) {
    setInvalidField(field)
    setError(message)
    const input = document.getElementById(field)
    input?.focus()
    input?.scrollIntoView({block: 'center'})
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
  async function review(current = p) {
    if (!validate()) return
    setChecked(false)
    if (stage && p) {
      setLoading(true)
      try {
        setImpact(await request('impact', { action, payload: payload(current) }))
      } catch (e) {
        if (!recover(e)) setError(failure(e))
        return
      } finally {
        setLoading(false)
      }
    }
    setConfirm(true)
  }
  async function submit() {
    if (!write) return
    if (updated && !checked) throw new Error('请先核对最新配置。')
    let result: Snapshot
    try {
      result = await write(
        action,
        stage && p ? { ...payload(), impact_id: impact?.impact_id } : payload(),
      )
    } catch (e) {
      if (!recover(e)) throw e
      return
    }
    setConfirm(false)
    setChanged(false)
    dirty?.(false)
    saved?.(result.selected_id || p?.id || '')
  }
  return (
    <>
      <header className="hero editorHead">
        <div className="grow">
          <h1>{p?.name || '新建反差人格'}</h1>
          <div className="info">
            {changed && <span className="pending">有未保存的修改</span>}
            {p && bind && <button className="link" onClick={bind}>{scope === '未绑定' ? '去绑定私聊或群聊' : scope}</button>}
            {p && growth && <button className="link" onClick={growth}>设置养成</button>}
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
            <button className="primary" disabled={loading || (!!p && !changed)} onClick={() => review()}>
              <Save />
              {loading ? '核对中…' : '保存更改'}
            </button>
          )}
        </div>
      </header>
      {error && (
        <div className="notice alert mb editorError" role="alert" id="editorError" data-field={invalidField}>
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
                aria-invalid={invalidField === 'name'}
                aria-describedby={invalidField === 'name' ? 'editorError' : undefined}
                value={draft.name}
                aria-required="true"
                placeholder="例如，许知秋 · 周五的晚场"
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
                aria-invalid={invalidField === 'body'}
                aria-describedby={invalidField === 'body' ? 'editorError' : undefined}
                aria-required="true"
                placeholder="写她最放得开的样子。比如，知秋平常连一句喜欢都难开口，私下却会先买好两张电影票，再问男友想不想听她和别人约会的细节。"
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
                aria-invalid={invalidField === 'fixed'}
                aria-describedby={invalidField === 'fixed' ? 'editorError' : undefined}
                placeholder="例如，周远是知秋相恋四年的男友。谁说「收工」，游戏就结束。"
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
      {conflict && p && sync && (
        <Modal
          title="配置或进度已更新"
          label={stage ? '同步最新数据并重新预览' : '同步最新数据并核对'}
          close={() => setConflict(false)}
          confirm={async () => {
            const current = await sync(p.id, draft.base_persona_id, Boolean(stage))
            setConflict(false)
            await review(current)
          }}
        >
          <p role="alert">
            {stage ? '已保留人格草稿和所选档位。' : '已保留人格草稿。'}
            同步后请核对最新状态，再确认保存。
          </p>
        </Modal>
      )}
      {confirm && (
        <Modal title="确认保存" label="确认保存" close={() => setConfirm(false)} confirm={submit}>
          <b>{draft.name}</b>
          {updated && (
            <div className="notice alert">
              其他管理员已更新人格配置。请核对差异，或取消并修改草稿。
              {differences(config(p), draft)}
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                />
                已核对最新配置，使用整份草稿保存
              </label>
            </div>
          )}
          {stage && (
            <p>
              反差程度和习惯值都将设为 {value}%。{p && '近期变化归零，习惯牢固度不变。'}
              {p && impact && p.growth.completion_active !== impact.completion_active && (impact.completion_active ? '调教完成，自动养成不会再回落。' : '调教完成状态将解除。')}
            </p>
          )}
          {stage && impact && <ImpactList impact={impact} personas={state?.personas ?? []} />}
          <p>
            {scope === '未绑定' ? '保存后可以去绑定私聊或群聊。现有对话不受影响。' : `${scope}将${state?.settings.enabled === false ? '在重新启用反差后' : '从下一条消息起'}使用新设定。`}
          </p>
        </Modal>
      )}
    </>
  )
}
