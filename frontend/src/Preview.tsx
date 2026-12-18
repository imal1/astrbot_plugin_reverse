import { useRef, useState } from 'react'
import { Send, Trash2 } from 'lucide-react'
import { Conversation, ConversationContent } from './components/ai-elements/conversation'
import { Message, MessageContent } from './components/ai-elements/message'
import { PromptInput, PromptInputTextarea } from './components/ai-elements/prompt-input'
import { failure, request } from './lib/bridge'
import { count, Modal, percent } from './ui'
import { sources, StageOptions, stageOf, stages } from './Fusion'
import type { Draft, Example, PreviewResult, Base, Stage } from './types'

type Props = {
  draft: Partial<Draft>
  onClose: () => void
  base?: Base
  value?: number
  inspect?: (body: object) => Promise<PreviewResult>
  send?: (body: object) => Promise<PreviewResult>
}
export function Preview({
  draft,
  onClose,
  value = 100,
  base,
  inspect = (body) => request('preview.inspect', body),
  send = (body) => request('preview.chat', body),
}: Props) {
  const [messages, setMessages] = useState<Example[]>([]),
    [text, setText] = useState(''),
    [pending, setPending] = useState(''),
    [error, setError] = useState('')
  const [tab, setTab] = useState('试聊预览'),
    [stage, select] = useState<Stage | ''>(''),
    [result, setResult] = useState<PreviewResult>(),
    [busy, setBusy] = useState(false)
  const sequence = useRef(0)
  function data(k = stage) {
    return k ? { draft, preview_stage: k } : { draft, value }
  }
  async function load(k = stage) {
    const id = ++sequence.current
    setError('')
    setBusy(true)
    setResult(undefined)
    try {
      const r = await inspect(data(k))
      if (sequence.current === id) setResult(r)
    } catch (e) {
      if (sequence.current === id) setError(failure(e))
    } finally {
      if (sequence.current === id) setBusy(false)
    }
  }
  function switchStage(k: Stage | '') {
    clear(text)
    select(k)
    setResult(undefined)
    if (tab === '融合结果') void load(k)
  }
  function clear(unsent = '') {
    sequence.current++
    setText(unsent)
    setBusy(false)
    setMessages([])
    setPending('')
    setError('')
  }
  async function submit() {
    const question = text.trim()
    if (pending || busy) return
    if (!question || count(question) > 500) {
      setError('请输入 1 至 500 字的消息。')
      return
    }
    const current = ++sequence.current
    setPending(question)
    setText('')
    setError('')
    try {
      const result = await send({ ...data(), messages, user_message: question })
      if (current !== sequence.current) return
      if (!result.reply) throw new Error(result.error || '模型没有回复，请重试。')
      setMessages([...messages, { user: question, assistant: result.reply }])
      setResult(result)
    } catch (e) {
      if (current === sequence.current) {
        setText(question)
        setError(failure(e))
      }
    } finally {
      if (current === sequence.current) setPending('')
    }
  }
  return (
    <Modal drawer title={'预览 · ' + (draft.name || '未命名人格')} close={onClose}>
      <div className="preview" id="preview">
        <div className="bar">
          <div className="tabs od-row">
            {['试聊预览', '融合结果', '原文对照'].map((t) => (
              <button
                key={t}
                aria-pressed={t === tab}
                className={t === tab ? 'sel' : ''}
                onClick={() => {
                  setTab(t)
                  if (t === '融合结果' && !result && !pending && !busy) void load()
                }}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="trial od-row">
          {draft.base_persona_id ? (
            <select
              className="grow"
              aria-label="预览档位"
              value={stage}
              onChange={(e) => switchStage(e.target.value as Stage | '')}
            >
              <option value="">
                当前 · {stages[stageOf(value)][0]} {percent(value)}
              </option>
              <StageOptions />
            </select>
          ) : (
            <span>独立使用反差人格</span>
          )}
          {tab === '试聊预览' && (
            <button className="quiet end" disabled={!pending && !messages.length} onClick={() => clear()}>
              <Trash2 />
              清空试聊
            </button>
          )}
          {tab === '融合结果' && (
            <button disabled={!!pending || busy} className="quiet end" onClick={() => void load()}>
              {draft.base_persona_id ? '重新融合' : '刷新预览'}
            </button>
          )}
        </div>
        {result?.error && (
          <div role="alert" className="notice alert">
            {result.error} 临时使用{sources[result.source]}。
          </div>
        )}
        {busy && (
          <div className="notice" role="status">
            正在生成预览…
          </div>
        )}
        {tab === '原文对照' ? (
          <div className="pad compare">
            {draft.base_persona_id && <>
              <h3>基础人格 · {base?.name ?? '不可用'}</h3>
              {base && <p className="raw">{base.body}</p>}
            </>}
            <h3>反差人格</h3>
            <p className="raw">{draft.body}</p>
            <h3>固定设定</h3>
            <p className="raw">{draft.fixed_settings || '未填写'}</p>
          </div>
        ) : tab === '融合结果' ? (
          <div className="pad compare">
            {pending && '正在等待模型回复…'}
            {error && (
              <p className="err" role="alert">
                {error}
              </p>
            )}
            {result && (
              <>
                <h3>本次使用 · {sources[result.source]}</h3>
                <p className="raw">{result.body}</p>
                <h3>
                  对话示例 · 基础 {result.base_count} 对 / 反差 {result.reverse_count} 对
                </h3>
                {result.examples.length === 0
                  ? draft.example_mode === 'disabled'
                    ? '已禁用对话示例'
                    : '无可用示例'
                  : result.examples.map((pair, i) => (
                      <p className="raw" key={i}>
                        <b>{pair.source === 'base' ? '基础' : '反差'}</b>
                        <br />
                        用户　{pair.user}
                        <br />
                        助手　{pair.assistant}
                      </p>
                    ))}
              </>
            )}
          </div>
        ) : (
          <div className="chat">
            <Conversation className="grow">
              <ConversationContent className="od-stack pad g16">
                {!messages.length && !pending && (
                  <div className="empty">
                    <h3>和{draft.name || '这个角色'}聊两句</h3>
                    {draft.base_persona_id && <p>{stages[stage || stageOf(value)][2]}。</p>}
                    <p>试聊会调用聊天模型，可能产生费用。</p>
                    {draft.base_persona_id && <p>换档后会重新开始，没发出的文字会保留。</p>}
                  </div>
                )}
                {[...messages, ...(pending ? [{ user: pending, assistant: '正在回复…' }] : [])].map(
                  (pair, i) => (
                    <div key={i} className="od-stack g16">
                      <Message from="user">
                        <MessageContent className="bubble mine">{pair.user}</MessageContent>
                      </Message>
                      <Message from="assistant">
                        <MessageContent className="bubble">{pair.assistant}</MessageContent>
                      </Message>
                    </div>
                  ),
                )}
              </ConversationContent>
            </Conversation>
            <div className="chatnote">试聊不会写入正式对话、记忆或养成进度</div>
            <PromptInput onSubmit={submit}>
              {error && (
                <div role="alert" className="err break">
                  {error}
                </div>
              )}
              <PromptInputTextarea
                aria-label="试聊消息"
                rows={2}
                placeholder="输入消息…"
                value={text}
                disabled={!!pending}
                onChange={(e) => setText(e.target.value)}
              />
              <div className="od-row">
                <small>Enter 发送 · Shift+Enter 换行</small>
                <small className="end">{count(text)}/500</small>
                <button
                  type="submit"
                  title={error ? '重试' : '发送'}
                  aria-label="发送试聊"
                  className="primary"
                  disabled={!!pending || busy}
                >
                  <Send />
                </button>
              </div>
            </PromptInput>
          </div>
        )}
      </div>
    </Modal>
  )
}
