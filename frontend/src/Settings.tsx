import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { Management, Settings, Snapshot } from './types'
import { Toggle } from './Growth'
import { Modal } from './ui'
import { sourceStatus } from './History'
import { request, failure } from './lib/bridge'

function normalize(raw: Settings): Settings {
  return {
    ...raw,
    notify_admin_on_error: Boolean(raw.notify_admin_on_error),
    eval_model_mode: raw.eval_model_mode ?? 'decision',
    eval_model_id: raw.eval_model_id ?? null,
  }
}

const labels = {
  enabled: '反差总开关', command_enabled: '允许管理员用指令', notify_admin_on_error: '出错时私信管理员',
  fusion_model_id: '设定合成模型', eval_model_mode: '判断方式', eval_model_id: '判断用的模型',
  eval_every_turns: '对话轮数', eval_idle_minutes: '停聊时长',
  memory_linkage_enabled: '评估时参考记忆', memory_source_id: '记忆插件',
}
const modes = { decision: 'AstrBot 决策模型', custom_llm: '另选聊天模型' }
const keys = Object.keys(labels) as (keyof Settings)[]
const intervals = ['eval_every_turns', 'eval_idle_minutes'] as const

export function SettingsPage({ state, write, dirty, cleared }: Management & { cleared: () => void }) {
  const [saved, setSaved] = useState(() => normalize(state.settings))
  const [modelDrafts, setModelDrafts] = useState({decision: saved.eval_model_mode === 'decision' ? saved.eval_model_id : null, custom_llm: saved.eval_model_mode === 'custom_llm' ? saved.eval_model_id : null})
  const [s, set] = useState(saved)
  const [review, setReview] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sources, list] = useState(state.host_meta.memory_sources ?? [])
  const [summary, show] = useState<Snapshot['clear_summary']>()
  const [confirmText, confirm] = useState('')
  const models = state.host_meta.chat_models ?? []
  const decisionModels = state.host_meta.decision_models ?? []
  const decision = s.eval_model_mode === 'decision'
  const evalChoices = decision ? decisionModels : models
  const changes = keys.filter(k => s[k] !== saved[k])
  const fusionLost = s.fusion_model_id && !models.some(m => m.id === s.fusion_model_id)
  const evalLost = s.eval_model_id && !evalChoices.some(m => m.id === s.eval_model_id)
  const source = sources.find(m => m.id === s.memory_source_id)
  const available = sources.filter(m => ['available', 'daily_only'].includes(m.status))
  const errors: Partial<Record<keyof Settings, string>> = {}
  if (fusionLost) errors.fusion_model_id = '找不到之前合成设定用的模型，请换一个。'
  if (evalLost) errors.eval_model_id = '找不到原来的判断模型，请重新选择。'
  else if (!decision && !s.eval_model_id) errors.eval_model_id = models.length ? '请选择一个聊天模型来判断养成进度。' : '暂无聊天模型。可改用 AstrBot 决策模型，或先去 AstrBot 添加模型。'
  for (const k of intervals) if (!Number.isSafeInteger(s[k]) || s[k] < 1) errors[k] = '从 1 开始填，只能用整数。'
  if (s.memory_linkage_enabled && !s.memory_source_id) errors.memory_source_id = available.length ? '选一个能读取记忆的插件。' : '没找到可读的记忆。请检查「我会牢牢记住你」是否已安装并授权，或先关闭「评估时参考记忆」。'

  function describe(k: keyof Settings, data: Settings) {
    const value = data[k]
    switch (k) {
      case 'eval_every_turns': return `${value} 轮`
      case 'eval_idle_minutes': return `${value} 分钟`
      case 'eval_model_mode': return modes[data.eval_model_mode]
      case 'eval_model_id': return (data.eval_model_mode === 'decision' ? decisionModels : models).find(m => m.id === value)?.name || value || 'AstrBot 默认决策模型'
      case 'fusion_model_id': return models.find(m => m.id === value)?.name || value || 'AstrBot 默认聊天模型'
      case 'memory_source_id': return sources.find(m => m.id === value)?.name || value || '暂未指定'
      default: return value ? '开' : '关'
    }
  }
  function update(data: Partial<Settings>) {
    const next = { ...s, ...data }
    set(next)
    dirty(keys.some(k => next[k] !== saved[k]))
  }
  function check() {
    const first = keys.find(k => errors[k])
    if (first) {
      const field = document.getElementById(first)
      field?.scrollIntoView({ block: 'center' })
      field?.focus()
      return
    }
    setReview(true)
  }
  async function inspect(action: 'memory.status' | 'data.clear_preview') {
    setBusy(true)
    setError('')
    try {
      if (action === 'memory.status') list(await request(action))
      else {
        confirm('')
        show(await request(action))
      }
    } catch (e) {
      setError(failure(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="adminStack preferences">
      <header className="hero"><h1>全局设置</h1><span className="sub">这里的改动会影响每一份档案</span></header>
      <section className="card settingsGroup">
        <h2>开关与通知</h2>
        <div className="settingsRows">
          <Toggle on={s.enabled} set={enabled => update({enabled})} hint="暂停后，所有对话都用回 AstrBot 原人格。绑定和进度会保留，暂停的时间不算进养成。">{labels.enabled}</Toggle>
          <Toggle on={s.command_enabled} set={command_enabled => update({command_enabled})} hint="管理员可以在聊天里发 /reverse 查当前角色，或用子指令改绑定。">{labels.command_enabled}</Toggle>
          <Toggle on={!!s.notify_admin_on_error} set={notify_admin_on_error => update({notify_admin_on_error})} hint="换角色失败时，私信这段对话的管理员。只报错误摘要，不带聊天原文，也不发到群里。">{labels.notify_admin_on_error}</Toggle>
          <details><summary>/reverse 指令速查</summary>
            <dl className="commandList">
              <dt>/reverse</dt><dd>看这段对话用的是谁</dd>
              <dt>/reverse list</dt><dd>列出档案名和 ID</dd>
              <dt>/reverse status</dt><dd>查当前反差和习惯</dd>
              <dt>/reverse bind 档案名</dt><dd>为当前对话选角色</dd>
              <dt>/reverse unbind</dt><dd>撤掉当前对话的单独绑定</dd>
              <dt>/reverse reset</dt><dd>回到建档时的进度</dd>
              <dt>/reverse refresh</dt><dd>重新合成</dd>
            </dl>
            <small>在群里发出修改指令后，请用同一账号私聊这个机器人。发 /reverse pending 查看请求，两分钟内确认，或发 /reverse cancel 取消。</small>
          </details>
        </div>
      </section>
      <section className="card settingsGroup">
        <h2>模型分工</h2>
        <div className="settingsRows">
          <div className="formRow">
            <div><label htmlFor="fusion_model_id">设定合成模型</label><small>选了原人格且反差低于 100% 时，由它把平日和私下的设定合在一起。</small></div>
            <div className="field">
              <select id="fusion_model_id" value={s.fusion_model_id ?? ''} onChange={e => update({ fusion_model_id: e.target.value || null })} aria-invalid={!!fusionLost}>
                <option value="">沿用 AstrBot 聊天模型</option>
                {fusionLost && <option value={s.fusion_model_id!} disabled>{s.fusion_model_id}（已失效）</option>}
                {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {fusionLost && <small role="alert" className="err">{errors.fusion_model_id}</small>}
            </div>
          </div>
          <div className="formRow">
            <div><b>养成判断模型</b><small>根据你写的条件，判断这段聊天对养成有多大影响。</small></div>
            <div className="field">
              <div className="radioGroup" role="radiogroup" aria-label="养成判断模型">
                {(['decision', 'custom_llm'] as const).map(mode => (
                  <label key={mode}><input type="radio" name="eval_model_mode" value={mode} checked={s.eval_model_mode === mode}
                    onChange={() => { setModelDrafts({...modelDrafts,[s.eval_model_mode]:s.eval_model_id}); update({eval_model_mode: mode, eval_model_id: modelDrafts[mode]}) }} />{modes[mode]}</label>
                ))}
              </div>
              <select id="eval_model_id" aria-label={decision ? '用于养成的决策模型' : '用于养成的聊天模型'} value={s.eval_model_id ?? ''} aria-invalid={!!errors.eval_model_id}
                onChange={e => update({eval_model_id: e.target.value || null})}>
                <option value="">{decision ? '沿用 AstrBot 决策模型' : '选一个聊天模型'}</option>
                {evalLost && <option value={s.eval_model_id!} disabled>{s.eval_model_id}（已失效）</option>}
                {evalChoices.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {errors.eval_model_id && <small className="err" role="alert">{errors.eval_model_id}</small>}
              {decision && !s.eval_model_id && !decisionModels.length && <small>这里沿用 AstrBot 的默认决策模型。请在 AstrBot 里确认已配置。</small>}
            </div>
          </div>
          <div className="formRow">
            <div><b>多久判断一次</b><small>每段对话按发言人分别计数。满足任一条件时，评估还没处理的互动。</small></div>
            <div className="two">
              {intervals.map((k,i) => <div className="field" key={k}>
                <label htmlFor={k}>{i ? '停聊几分钟后' : '每聊几轮'}</label>
                <input type="number" inputMode="numeric" id={k} min="1" value={Number.isNaN(s[k]) ? '' : s[k] ?? ''} aria-invalid={!!errors[k]} onChange={e => update({[k]: e.target.valueAsNumber})} />
                {errors[k] && <small className="err" role="alert">{errors[k]}</small>}
              </div>)}
            </div>
          </div>
        </div>
      </section>
      <section className="card settingsGroup">
        <h2>往事与记忆</h2>
        <div className="settingsRows">
          <Toggle on={s.memory_linkage_enabled} set={memory_linkage_enabled => update({memory_linkage_enabled})} hint="只读取这段对话获准查看的往事，不修改原记忆库。">{labels.memory_linkage_enabled}</Toggle>
          {s.memory_linkage_enabled && <div className="formRow">
            <div><label htmlFor="memory_source_id">记忆插件</label><small>读不到记忆时只看新对话。建档时想用往事估算起点，还需单独授权。</small></div>
            <div className="field">
              <select id="memory_source_id" value={s.memory_source_id || ''} aria-invalid={!!errors.memory_source_id} onChange={e => update({memory_source_id: e.target.value || null})}>
                <option value="">选择提供记忆的插件</option>
                {!source && s.memory_source_id && <option value={s.memory_source_id} disabled>{s.memory_source_id}（已失效）</option>}
                {sources.map(m => <option key={m.id} value={m.id} disabled={!available.includes(m)}>{m.name} · {sourceStatus[m.status]}</option>)}
              </select>
              {errors.memory_source_id && <small role="alert" className="err">{errors.memory_source_id}</small>}
              <button className="link end" disabled={busy} onClick={() => inspect('memory.status')}><RefreshCw />再找一次</button>
            </div>
          </div>}
        </div>
      </section>
      <section className="card settingsGroup dangerZone">
        <h2>本地数据</h2>
        <div className="miniRow"><small>卸载后档案还在。手动清空会永久删除，无法恢复。</small><button className="btn red" disabled={busy} onClick={() => inspect('data.clear_preview')}>清空反差数据</button></div>
      </section>
      <div className="saveBar">
        <small>{changes.length ? `${changes.length} 项改动待保存` : '暂无改动'}</small>
        {!!changes.length && <button className="quiet" onClick={() => {setModelDrafts({decision:saved.eval_model_mode === 'decision' ? saved.eval_model_id : null, custom_llm:saved.eval_model_mode === 'custom_llm' ? saved.eval_model_id : null}); update(saved)}}>还原本页</button>}
        <button className="primary" disabled={busy || !changes.length} onClick={check}>保存全局设置</button>
      </div>
      {error && <Modal title="没能读取数据" close={() => setError('')}><span role="alert" className="err">{error}</span></Modal>}
      {review && <Modal title="核对全局设置" label="应用设置" close={() => setReview(false)} confirm={async () => {
        const next = await write('settings.update', s)
        const settings = normalize(next.settings)
        setSaved(settings)
        setModelDrafts({decision:settings.eval_model_mode === 'decision' ? settings.eval_model_id : null, custom_llm:settings.eval_model_mode === 'custom_llm' ? settings.eval_model_id : null})
        set(settings)
        list(next.host_meta.memory_sources ?? [])
        dirty(false)
        setReview(false)
      }}>
        {changes.map(k => <div key={k} className="miniRow"><b>{labels[k]}</b><span>{describe(k,saved)} → {describe(k,s)}</span></div>)}
        {changes.includes('enabled') && <p>本次涉及 {state.bindings.length} 条对话绑定。{s.enabled ? '下条消息起恢复反差。' : '已有进度不会丢失。'}</p>}
      </Modal>}
      {summary && <Modal title="永久删除反差的全部数据？" danger label="永久删除全部数据" disabled={confirmText !== 'CLEAR_ALL'} close={() => show(undefined)} confirm={async () => {
        if (confirmText !== 'CLEAR_ALL') return
        await write('data.clear_all', {confirm_text: confirmText, impact_id: summary.impact_id})
        cleared()
      }}>
        <p>即将永久删除 {summary.personas} 份档案和进度、{summary.bindings} 条对话绑定、{summary.records} 条日记和 {summary.caches} 份合成缓存。全局设置也会恢复默认，其他插件不受影响。</p>
        <label className="field">输入 CLEAR_ALL 才能永久删除<input autoComplete="off" spellCheck={false} value={confirmText} onChange={e => confirm(e.target.value)} /></label>
      </Modal>}
    </div>
  )
}
