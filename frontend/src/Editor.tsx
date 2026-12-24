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
    model_id: p?.model_id ?? null,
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
      专用模型: d.model_id ?? '沿用通用模型',
      反差设定: d.body,
      固定设定: d.fixed_settings,
      基础人格: d.base_persona_id ?? '不使用基础人格',
      对话示例来源: modes[d.example_mode],
      示例反差档位: stages[d.example_stage][0],
      对话示例: d.examples.map((pair) => '对方　' + pair.user + '\n角色　' + pair.assistant).join('\n'),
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
        当前草稿　{local[key] || '留空'}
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
  const models = state?.host_meta.chat_models ?? []
  const selectedModel = models.find((m) => m.id === draft.model_id)
  const modelLost = !!draft.model_id && !selectedModel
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
    if (!trial && !draft.name.trim()) return invalid('name', '先给这份档案起个名字。')
    if (count(draft.name.trim()) > 24) return invalid('name', '档案名最多 24 字，请缩短一点。')
    if (modelLost) return invalid('model_id', '专用模型已失效，请重新选择或改用通用模型。')
    if (!draft.body.trim()) return invalid('body', '请在「反差设定」中填写角色的说话方式或行为特点。')
    if (count(draft.body.trim()) > 2000) return invalid('body', '「反差设定」最多 2,000 字。')
    if (count(draft.fixed_settings) > 2000) return invalid('fixed', '「固定设定」最多 2,000 字。')
    for (const [i, pair] of draft.examples.entries())
      for (const k of ['user', 'assistant'] as const)
        if (!pair[k].trim()) return invalid(k + i, '请补全第 ' + (i + 1) + ' 组对话示例的问答。')
    if (pairCount(draft) > 2000) return invalid('user0', '对话示例的问答合计最多 2,000 字。')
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
    if (updated && !checked) throw new Error('请先核对两版内容，勾选确认后再保存。')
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
            {changed && <span className="pending">尚未保存</span>}
            {p && bind && <button className="link" onClick={bind}>{scope === '未绑定' ? '绑定私聊或群聊' : scope}</button>}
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
            试聊
          </button>
          {!history && (
            <button className="primary" disabled={loading || (!!p && !changed)} onClick={() => review()}>
              <Save />
              {loading ? '正在核对…' : '保存档案'}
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
            <h2>角色设定</h2>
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
                placeholder="输入便于识别的档案名"
                onChange={(e) => change({ name: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="model_id">专用模型 <small>选填</small></label>
              <select
                id="model_id"
                value={draft.model_id ?? ''}
                aria-invalid={modelLost}
                aria-describedby={invalidField === 'model_id' ? 'editorError modelHint' : 'modelHint'}
                onChange={(e) => change({ model_id: e.target.value || null })}
              >
                <option value="">沿用通用模型（默认）</option>
                {modelLost && <option value={draft.model_id!} disabled>{draft.model_id}（已失效）</option>}
                {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <small id="modelHint" className={modelLost ? 'err' : undefined}>
                {modelLost
                  ? '此档案已暂停回复，请重新选择专用模型或改用通用模型。'
                  : '反差人格推荐使用无审查机制的模型。选定后，聊天、试聊、设定合成和养成评估都用这个模型。'}
              </small>
            </div>
            <div className="field textbody">
              <label htmlFor="body">
                反差设定 <span className="req">*</span>
                <span className="counter">{count(draft.body)}/2000</span>
              </label>
              <textarea
                id="body"
                aria-invalid={invalidField === 'body'}
                aria-describedby={invalidField === 'body' ? 'editorError' : undefined}
                aria-required="true"
                placeholder="描述你希望角色如何回复。例如，语气更随和，回答时先说结论，再解释原因。"
                value={draft.body}
                onChange={(e) => change({ body: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="fixed">
                固定设定 <small>选填</small>
                <span className="counter">{count(draft.fixed_settings)}/2000</span>
              </label>
              <textarea
                id="fixed"
                aria-invalid={invalidField === 'fixed'}
                aria-describedby={invalidField === 'fixed' ? 'editorError' : undefined}
                placeholder="填写所有档位都需要保留的身份、称呼或行为规则。"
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
                  根据历史记忆估算初始进度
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
          title="档案有了新版本"
          label={stage ? '同步并重新预览' : '比对两版'}
          close={() => setConflict(false)}
          confirm={async () => {
            const current = await sync(p.id, draft.base_persona_id, Boolean(stage))
            setConflict(false)
            await review(current)
          }}
        >
          <p role="alert">
            {stage ? '正文和选好的档位都已保留。' : '草稿已保留。'}
            请先核对差异，再决定是否覆盖。
          </p>
        </Modal>
      )}
      {confirm && (
        <Modal title="保存这份角色档案？" label="确认保存" close={() => setConfirm(false)} confirm={submit}>
          <b>{draft.name}</b>
          {selectedModel ? (
            <p>专用模型「{selectedModel.name}」将优先处理这份档案的对话和评估，包括获准使用的记忆。模型失效时将停止本轮回复。</p>
          ) : p?.model_id && (
            <p>这份档案将恢复使用通用模型。</p>
          )}
          {updated && (
            <div className="notice alert">
              有人先一步保存了这份档案。请核对两版内容，选「取消」可继续修改。
              {differences(config(p), draft)}
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                />
                我已核对，确认用整份草稿覆盖最新版本
              </label>
            </div>
          )}
          {stage && (
            <p>
              保存后，反差值和习惯值将一同变为 {value}%。{p && '近期趋势归零，习惯稳定度不变。'}
              {p && impact && p.growth.completion_active !== impact.completion_active && (impact.completion_active ? '保存后将启用达标保护，反差值和习惯值只升不降。' : '保存后将解除达标保护。')}
            </p>
          )}
          {stage && impact && <ImpactList impact={impact} personas={state?.personas ?? []} />}
          <p>
            {scope === '未绑定' ? '尚未绑定对话。保存后可先试聊，到「对话绑定」指定私聊或群聊后才会生效。' : `${scope}会${state?.settings.enabled === false ? '在重新开启反差后' : '从下一条消息起'}使用这份档案。`}
          </p>
        </Modal>
      )}
    </>
  )
}
