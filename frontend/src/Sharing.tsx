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
    if (f.size > 100000) return setError('文件大小不能超过 100,000 字节。')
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
        setError(e instanceof TypeError ? '请使用 UTF-8 编码的 JSON 文件。' : failure(e))
    } finally {
      if (seq.current === n) setBusy(false)
    }
  }
  async function submit() {
    if (!file) return
    if (!name.trim() || count(name.trim()) > 24) throw new Error('人格名称必填，最多 24 字。')
    const result = await write('persona.import', {
      text: file.text,
      name,
      base_persona_id: base || null,
    })
    saved(result.selected_id!)
  }
  return (
    <Modal title="导入反差人格" close={close} label="确认导入" confirm={file ? submit : undefined}>
      <label className="field">
        选择 JSON 文件
        <input
          type="file"
          aria-label="选择 JSON 文件"
          accept="application/json,.json"
          onChange={(e) => inspect(e.target.files?.[0])}
        />
      </label>
      <small>限 100 KB。导入会新建一份人格，不带入聊天记录、授权和绑定。</small>
      {error && (
        <span role="alert" className="err">
          {error}
        </span>
      )}
      {busy && <span role="status">正在校验文件…</span>}
      {file && (
        <>
          <label className="field">
            新名称
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            重新选择基础人格
            <select value={base} onChange={(e) => select(e.target.value)}>
              <option value="">独立使用</option>
              {state.host_meta.base_personas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <b>
            导入预览 · {stages[file.draft.stage ?? 'full'][0]} · {file.draft.examples.length} 对示例
          </b>
          {file.draft.example_mode === 'disabled' && (
            <p className="notice">已禁用对话示例。导入时保留问答，预览和正式对话均不使用。</p>
          )}
          {file.growth.x != null && file.growth.h != null && (
            <p>
              初始反差程度 {percent(file.growth.x)} · 习惯值 {percent(file.growth.h)}
            </p>
          )}
          {file.warnings?.map((warning, i) => (
            <p key={i} className="notice alert">
              {warning}
            </p>
          ))}
          <div className="raw">
            {file.draft.body}
            <p>固定设定　{file.draft.fixed_settings || '未填写'}</p>
            {file.draft.examples.map((a, i) => (
              <p key={i}>
                用户　{a.user}
                <br />
                助手　{a.assistant}
              </p>
            ))}
            <p>养成引导　{file.growth.guide || '未填写'}</p>
            <p>
              范围 {percent(file.growth.min_degree)} 至 {percent(file.growth.max_degree)}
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
      <button className="btn" aria-label="更多操作" onClick={() => set('menu')}>
        <Ellipsis />
      </button>
      {panel === 'menu' && (
        <Modal title="更多操作" close={close}>
          <b>{p.name} · 已保存的版本</b>
          {changed && (
            <div className="notice">复制和删除前请先保存或放弃当前草稿。导出只包含已保存的设定。</div>
          )}
          <button className="btn" disabled={changed} onClick={() => open('copy')}>
            复制人格
          </button>
          <button className="btn" onClick={() => open('export')}>
            导出 JSON
          </button>
          <button className="btn danger" disabled={changed} onClick={() => open('delete')}>
            删除人格
          </button>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
        </Modal>
      )}
      {panel === 'busy' && (
        <Modal title="读取已保存的配置" close={close}>
          正在读取…
        </Modal>
      )}
      {panel === 'copy' && (
        <Modal
          title="复制人格"
          label="确认复制"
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
          副本不继承绑定、名单、精确进度或历史。
        </Modal>
      )}
      {panel === 'export' && (
        <Modal title="导出 JSON" close={close}>
          <p>文件里有你写的正文、示例和养成引导，分享前请检查隐私。无法下载时，点一下文本框即可全选复制。</p>
          <textarea
            aria-label="导出内容"
            value={text}
            rows={10}
            readOnly
            onFocus={(e) => e.target.select()}
          />
          <button className="primary" onClick={download}>
            下载 JSON
          </button>
        </Modal>
      )}
      {panel === 'delete' && impact && (
        <Modal
          title={'删除「' + p.name + '」？'}
          close={close}
          danger
          label="确认删除"
          confirm={async () => {
            await write('persona.delete', { persona_id, impact_id: impact.impact_id })
            removed()
          }}
        >
          <p>删除后无法恢复。此人格的绑定、养成进度、{impact.records} 条记录和缓存也会一起删除。</p>
          <Metrics value={impact.progress ?? p.growth} />
          <ImpactList personas={state.personas} impact={impact} />
        </Modal>
      )}
    </>
  )
}
