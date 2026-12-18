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
      档案名: d.name,
      私下的模样: d.body,
      始终不变的事: d.fixed_settings,
      平日的模样: d.base_persona_id ?? '不参考原人格',
      台词怎么选: modes[d.example_mode],
      台词档位: stages[d.example_stage][0],
      对话样本: d.examples.map((pair) => '对方　' + pair.user + '\n角色　' + pair.assistant).join('\n'),
    }
  }
  const latest = fields(current),
    local = fields(draft)
  return (Object.keys(latest) as (keyof typeof latest)[]).map((key) =>
    latest[key] === local[key] ? null : (
      <div key={key} className="raw">
        <b>{key}</b>
        <br />
        已保存的版本　{latest[key] || '留空'}
        <br />
        你的草稿　{local[key] || '留空'}
      </div>
    ),
  )
}
export function Editor({
  persona: p,
  state,
  scope = '未指定',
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
    if (!trial && !draft.name.trim()) return invalid('name', '给这份档案起个名字。')
    if (count(draft.name.trim()) > 24) return invalid('name', '档案名最多 24 字，请缩短一点。')
    if (!draft.body.trim()) return invalid('body', '在「私下的模样」写几句角色私下会说的话。')
    if (count(draft.body.trim()) > 2000) return invalid('body', '「私下的模样」最多写 2,000 字。')
    if (count(draft.fixed_settings) > 2000) return invalid('fixed', '「始终不变的事」最多写 2,000 字。')
    for (const [i, pair] of draft.examples.entries())
      for (const k of ['user', 'assistant'] as const)
        if (!pair[k].trim()) return invalid(k + i, '还差第 ' + (i + 1) + ' 组问答中的一句。')
    if (pairCount(draft) > 2000) return invalid('user0', '所有问答合在一起不能超过 2,000 字。')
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
    if (updated && !checked) throw new Error('请先勾选下方的核对选项，再保存草稿。')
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
          <h1>{p?.name || '新建角色档案'}</h1>
          <div className="info">
            {changed && <span className="pending">草稿待保存</span>}
            {p && bind && <button className="link" onClick={bind}>{scope === '未指定' ? '选人或群绑定' : scope}</button>}
            {p && growth && <button className="link" onClick={growth}>去养成</button>}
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
            试聊看看
          </button>
          {!history && (
            <button className="primary" disabled={loading || (!!p && !changed)} onClick={() => review()}>
              <Save />
              {loading ? '正在比对…' : '保存档案'}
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
            <h2>私下的另一面</h2>
          </div>
          <div className="editorbody">
            <div className="field">
              <label htmlFor="name">
                档案名 <span className="req">*</span>
                <span className="counter">{count(draft.name)}/24</span>
              </label>
              <input
                id="name"
                aria-invalid={invalidField === 'name'}
                aria-describedby={invalidField === 'name' ? 'editorError' : undefined}
                value={draft.name}
                aria-required="true"
                placeholder="例如，许知秋 · 周五不回家"
                onChange={(e) => change({ name: e.target.value })}
              />
            </div>
            <div className="field textbody">
              <label htmlFor="body">
                私下的模样 <span className="req">*</span>
                <span className="counter">{count(draft.body)}/2000</span>
              </label>
              <textarea
                id="body"
                aria-invalid={invalidField === 'body'}
                aria-describedby={invalidField === 'body' ? 'editorError' : undefined}
                aria-required="true"
                placeholder="知秋把房卡压在请柬上，拍给男友周远看。“今晚别来接我。明早你煎蛋，我慢慢讲。”"
                value={draft.body}
                onChange={(e) => change({ body: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="fixed">
                始终不变的事 <small>选填</small>
                <span className="counter">{count(draft.fixed_settings)}/2000</span>
              </label>
              <textarea
                id="fixed"
                aria-invalid={invalidField === 'fixed'}
                aria-describedby={invalidField === 'fixed' ? 'editorError' : undefined}
                placeholder="例如，周远是知秋交往四年的男友。三个人说好了，谁说“收工”都可以停。"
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
                  用过去的记忆估算起点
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
          title="有更新，先对照一下"
          label={stage ? '取回更新并重新预览' : '对照最新版本'}
          close={() => setConflict(false)}
          confirm={async () => {
            const current = await sync(p.id, draft.base_persona_id, Boolean(stage))
            setConflict(false)
            await review(current)
          }}
        >
          <p role="alert">
            {stage ? '正文和选好的档位都还在。' : '你写的内容还在。'}
            请对照最新版本，再决定要不要覆盖。
          </p>
        </Modal>
      )}
      {confirm && (
        <Modal title="保存这份档案？" label="保存这次修改" close={() => setConfirm(false)} confirm={submit}>
          <b>{draft.name}</b>
          {updated && (
            <div className="notice alert">
              另一位管理员改过这份档案。请逐项对照，取消后还能接着改。
              {differences(config(p), draft)}
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                />
                我已核对，按整份草稿覆盖
              </label>
            </div>
          )}
          {stage && (
            <p>
              保存后，反差和习惯值都会调到 {value}%。{p && '近期走势归零，习惯的牢固程度不变。'}
              {p && impact && p.growth.completion_active !== impact.completion_active && (impact.completion_active ? '这次会达到调教目标，之后进度只升不降。' : '这次会解除调教完成状态。')}
            </p>
          )}
          {stage && impact && <ImpactList impact={impact} personas={state?.personas ?? []} />}
          <p>
            {scope === '未指定' ? '这份档案暂时只供试聊。到「对话绑定」选好对象后，才会影响日常聊天。' : `${scope}会${state?.settings.enabled === false ? '在反差重新开启时' : '从下条消息开始'}用上这份档案。`}
          </p>
        </Modal>
      )}
    </>
  )
}
