import { useRef, useState } from 'react'
import { Ellipsis } from 'lucide-react'
import type { Persona, Draft, Snapshot, Write, Impact, Growth } from './types'
import { Modal, ImpactList, count, percent } from './ui'
import { Metrics } from './Records'
import { stages } from './Fusion'
import { request, failure } from './lib/bridge'

type ImportPreview = { draft: Draft; growth: Partial<Growth>; warnings?: string[] }
type Props = { state: Snapshot; write: Write; close: () => void; saved: (id: string) => void }
export function ImportDialog({ state, write, close, saved }: Props) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [file, setFile] = useState<ImportPreview & { text: string }>(),
    [name, setName] = useState(''),
    [base, select] = useState('')
  const seq = useRef(0)
  async function inspect(f?: File) {
    const n = ++seq.current
    setFile(undefined)
    setError('')
    setBusy(false)
    select('')
    if (!f) return
    if (f.size > 100000) return setError('文件太大了。请选择不超过 100,000 字节（100 KB）的 JSON 档案。')
    setBusy(true)
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer())
      if (seq.current !== n) return
      const preview = await request<ImportPreview>('persona.import_preview', { text })
      if (seq.current === n) {
        setFile({ ...preview, text })
        setName(preview.draft.name)
      }
    } catch (e) {
      if (seq.current === n)
        setError(e instanceof TypeError ? '无法读取文件。请选择以 UTF-8 编码保存的 JSON 档案。' : failure(e))
    } finally {
      if (seq.current === n) setBusy(false)
    }
  }
  async function submit() {
    if (!file) return
    if (!name.trim()) throw new Error('先给这份档案起个名字。')
    if (count(name.trim()) > 24) throw new Error('档案名最多 24 字，请缩短一点。')
    const result = await write('persona.import', {
      text: file.text,
      name,
      base_persona_id: base || null,
    })
    saved(result.selected_id!)
  }
  return (
    <Modal title="从文件导入档案" close={close} label="导入为新档案" confirm={file ? submit : undefined}>
      <label className="field">
        选择 JSON 文件
        <input
          type="file"
          aria-label="选择 JSON 文件"
          accept="application/json,.json"
          onChange={(e) => inspect(e.target.files?.[0])}
        />
      </label>
      <small>仅支持 100 KB 以内的 JSON 文件。导入角色设定和养成规则，不带入聊天记录、权限和绑定。</small>
      {error && (
        <span role="alert" className="err">
          {error}
        </span>
      )}
      {busy && <span role="status">正在检查档案格式…</span>}
      {file && (
        <>
          <label className="field">
            新档案名
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            选择本机的基础人格
            <select value={base} onChange={(e) => select(e.target.value)}>
              <option value="">不使用基础人格</option>
              {state.host_meta.base_personas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <b>
            导入档位 · {stages[file.draft.stage ?? 'full'][0]} · {file.draft.examples.length} 组对话示例
          </b>
          {file.draft.example_mode === 'disabled' && (
            <p className="notice">对话示例已停用。导入后仍保留问答，可在「对话示例来源」中重新启用。</p>
          )}
          {file.growth.x != null && file.growth.h != null && (
            <p>
              起始反差值 {percent(file.growth.x)} · 起始习惯值 {percent(file.growth.h)}
            </p>
          )}
          {file.warnings?.map((warning, i) => (
            <p key={i} className="notice alert">
              {warning}
            </p>
          ))}
          <div className="raw">
            {file.draft.body}
            <p>固定设定　{file.draft.fixed_settings || '留空'}</p>
            {file.draft.examples.map((a, i) => (
              <p key={i}>
                对方　{a.user}
                <br />
                角色　{a.assistant}
              </p>
            ))}
            <p>评估条件　{file.growth.guide || '留空'}</p>
            <p>
              反差范围 {percent(file.growth.min_degree)} 到 {percent(file.growth.max_degree)}
            </p>
          </div>
        </>
      )}
    </Modal>
  )
}
export function More({
  state,
  write,
  persona: p,
  saved,
  removed,
  changed,
}: {
  state: Snapshot
  write: Write
  persona: Persona
  saved: Props['saved']
  removed: () => void
  changed: boolean
}) {
  const [panel, set] = useState(''),
    [error, setError] = useState(''),
    [name, setName] = useState(''),
    [text, setText] = useState(''),
    [impact, setImpact] = useState<Impact>()
  const close = () => {
    set('')
    setError('')
    setText('')
    setImpact(undefined)
  }
  const persona_id = p.id
  async function open(k: string) {
    setError('')
    if (k === 'copy') {
      setName([...p.name].slice(0, 20).join('') + ' 副本')
      set(k)
      return
    }
    set('busy')
    try {
      if (k === 'export')
        setText((await request<{ text: string }>('persona.export', { persona_id })).text)
      else setImpact(await request('persona.delete_preview', { persona_id }))
      set(k)
    } catch (e) {
      set('menu')
      setError(failure(e))
    }
  }
  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    a.download = 'reverse.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <>
      <button className="btn" aria-label="档案操作" onClick={() => set('menu')}>
        <Ellipsis />
      </button>
      {panel === 'menu' && (
        <Modal title="档案操作" close={close}>
          <b>{p.name} · 上次保存的版本</b>
          {changed && (
            <div className="notice">请先保存或放弃草稿，再复制或删除档案。导出只带走上次保存的内容。</div>
          )}
          <button className="btn" disabled={changed} onClick={() => open('copy')}>
            复制档案
          </button>
          <button className="btn" onClick={() => open('export')}>
            导出档案
          </button>
          <button className="btn danger" disabled={changed} onClick={() => open('delete')}>
            删除档案
          </button>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
        </Modal>
      )}
      {panel === 'busy' && (
        <Modal title="读取已保存的版本" close={close}>
          正在读取档案…
        </Modal>
      )}
      {panel === 'copy' && (
        <Modal
          title="复制档案"
          label="保存为副本"
          close={close}
          confirm={async () => {
            const s = await write('persona.duplicate', { persona_id, name })
            saved(s.selected_id!)
          }}
        >
          <label className="field">
            副本名称
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          副本保留原档位和上下限。绑定、名单、精确进度和养成记录不会复制。
        </Modal>
      )}
      {panel === 'export' && (
        <Modal title="导出档案" close={close}>
          <p>分享前请检查设定、对话示例和评估条件里是否含有私人信息。若无法下载，点击文本框全选后复制。</p>
          <textarea
            aria-label="档案内容（JSON）"
            value={text}
            rows={10}
            readOnly
            onFocus={(e) => e.target.select()}
          />
          <button className="primary" onClick={download}>
            下载 JSON 档案
          </button>
        </Modal>
      )}
      {panel === 'delete' && impact && (
        <Modal
          title={'永久删除「' + p.name + '」？'}
          close={close}
          danger
          label="永久删除这份档案"
          confirm={async () => {
            await write('persona.delete', { persona_id, impact_id: impact.impact_id })
            removed()
          }}
        >
          <p>删除后无法恢复。相关绑定、养成进度、{impact.records} 条养成记录和合成缓存也会一并删除。</p>
          <Metrics value={impact.progress ?? p.growth} />
          <ImpactList personas={state.personas} impact={impact} />
        </Modal>
      )}
    </>
  )
}
