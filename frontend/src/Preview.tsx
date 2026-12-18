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
  const [tab, setTab] = useState('试聊'),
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
    if (tab === '本次设定') void load(k)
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
    if (!question) return setError('先写一句想问的话。')
    const excess = count(question) - 500
    if (excess > 0) return setError(`每条最多 500 字，还需删掉 ${excess} 字。`)
    const current = ++sequence.current
    setPending(question)
    setText('')
    setError('')
    try {
      const result = await send({ ...data(), messages, user_message: question })
      if (current !== sequence.current) return
      if (!result.reply) throw new Error(result.error || '没收到回复。那句话还在输入框里，可以再发一次。')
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
    <Modal drawer title={'试聊 · ' + (draft.name || '未命名档案')} close={onClose}>
      <div className="preview" id="preview">
        <div className="bar">
          <div className="tabs od-row">
            {['试聊', '本次设定', '两版原文'].map((t) => (
              <button
                key={t}
                aria-pressed={t === tab}
                className={t === tab ? 'sel' : ''}
                onClick={() => {
                  setTab(t)
                  if (t === '本次设定' && !result && !pending && !busy) void load()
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
              aria-label="试试哪一档"
              value={stage}
              onChange={(e) => switchStage(e.target.value as Stage | '')}
            >
              <option value="">
                当前 · {stages[stageOf(value)][0]} {percent(value)}
              </option>
              <StageOptions />
            </select>
          ) : (
            <span>只用另一面</span>
          )}
          {tab === '试聊' && (
            <button className="quiet end" disabled={!pending && !messages.length} onClick={() => clear()}>
              <Trash2 />
              清空试聊
            </button>
          )}
          {tab === '本次设定' && (
            <button disabled={!!pending || busy} className="quiet end" onClick={() => void load()}>
              {draft.base_persona_id ? '重新合成' : '刷新设定'}
            </button>
          )}
        </div>
        {result?.error && (
          <div role="alert" className="notice alert">
            {result.error} 暂用{sources[result.source]}。
          </div>
        )}
        {busy && (
          <div className="notice" role="status">
            正在准备本次试聊…
          </div>
        )}
        {tab === '两版原文' ? (
          <div className="pad compare">
            {draft.base_persona_id && <>
              <h3>平日的模样 · {base?.name ?? '已失效'}</h3>
              {base && <p className="raw">{base.body}</p>}
            </>}
            <h3>藏起的那一面</h3>
            <p className="raw">{draft.body}</p>
            <h3>不变的底色</h3>
            <p className="raw">{draft.fixed_settings || '留空'}</p>
          </div>
        ) : tab === '本次设定' ? (
          <div className="pad compare">
            {pending && '正在等回复…'}
            {error && (
              <p className="err" role="alert">
                {error}
              </p>
            )}
            {result && (
              <>
                <h3>本次正文 · {sources[result.source]}</h3>
                <p className="raw">{result.body}</p>
                <h3>
                  送给模型的示例 · 平日 {result.base_count} 组 / 另一面 {result.reverse_count} 组
                </h3>
                {result.examples.length === 0
                  ? draft.example_mode === 'disabled'
                    ? '示例对白已停用'
                    : '没有可用的完整问答'
                  : result.examples.map((pair, i) => (
                      <p className="raw" key={i}>
                        <b>{pair.source === 'base' ? '平日' : '另一面'}</b>
                        <br />
                        对方　{pair.user}
                        <br />
                        角色　{pair.assistant}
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
                    <h3>想和{draft.name || '这个角色'}聊点什么？</h3>
                    {draft.base_persona_id && <p>{stages[stage || stageOf(value)][2]}。</p>}
                    <p>试聊会调用聊天模型，可能产生费用。</p>
                    {draft.base_persona_id && <p>换档会清空这段试聊。还没发的那句，留给下一档。</p>}
                  </div>
                )}
                {[...messages, ...(pending ? [{ user: pending, assistant: '正在输入…' }] : [])].map(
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
            <div className="chatnote">这段试聊不写入正式聊天和记忆，也不改变养成进度</div>
            <PromptInput onSubmit={submit}>
              {error && (
                <div role="alert" className="err break">
                  {error}
                </div>
              )}
              <PromptInputTextarea
                aria-label="试聊消息"
                rows={2}
                placeholder="比如，今晚还去接你吗？"
                value={text}
                disabled={!!pending}
                onChange={(e) => {
                  setText(e.target.value)
                  setError('')
                }}
              />
              <div className="od-row">
                <small>Enter 发送，Shift + Enter 换行</small>
                <small className="end">{count(text)}/500</small>
                <button
                  type="submit"
                  title={error ? '重试' : '发送'}
                  aria-label="发送消息"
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
