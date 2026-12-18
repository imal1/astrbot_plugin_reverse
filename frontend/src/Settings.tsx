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
  enabled: '启用反差', command_enabled: '管理员指令', notify_admin_on_error: '出错时私聊管理员',
  fusion_model_id: '融合模型', eval_model_mode: '评估方式', eval_model_id: '评估模型',
  eval_every_turns: '评估间隔', eval_idle_minutes: '等待时间',
  memory_linkage_enabled: '启用记忆联动', memory_source_id: '记忆来源',
}
const modes = { decision: 'AstrBot 决策模型', custom_llm: '指定聊天模型' }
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
  if (fusionLost) errors.fusion_model_id = '原来的融合模型已不可用，请重新选择。'
  if (evalLost) errors.eval_model_id = '已选评估模型不可用，请重新选择。'
  else if (!decision && !s.eval_model_id) errors.eval_model_id = models.length ? '请选一个聊天模型作为评估模型。' : '请先在 AstrBot 添加聊天模型，或改用决策模型。'
  for (const k of intervals) if (!Number.isSafeInteger(s[k]) || s[k] < 1) errors[k] = '请填写大于 0 的整数。'
  if (s.memory_linkage_enabled && !s.memory_source_id) errors.memory_source_id = available.length ? '请选择记忆来源。' : '没有可用来源。请检查「我会牢牢记住你」的安装和授权，或关闭记忆联动。'

  function describe(k: keyof Settings, data: Settings) {
    const value = data[k]
    switch (k) {
      case 'eval_every_turns': return `${value} 轮`
      case 'eval_idle_minutes': return `${value} 分钟`
      case 'eval_model_mode': return modes[data.eval_model_mode]
      case 'eval_model_id': return (data.eval_model_mode === 'decision' ? decisionModels : models).find(m => m.id === value)?.name || value || '默认决策模型'
      case 'fusion_model_id': return models.find(m => m.id === value)?.name || value || '默认聊天模型'
      case 'memory_source_id': return sources.find(m => m.id === value)?.name || value || '未选择'
      default: return value ? '开启' : '关闭'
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
      <header className="hero"><h1>插件设置</h1><span className="sub">对所有反差人格生效</span></header>
      <section className="card settingsGroup">
        <h2>通用</h2>
        <div className="settingsRows">
          <Toggle on={s.enabled} set={enabled => update({enabled})} hint="关闭后恢复 AstrBot 原有的人格。保留绑定和进度，停用期间不计入养成。">{labels.enabled}</Toggle>
          <Toggle on={s.command_enabled} set={command_enabled => update({command_enabled})} hint="允许管理员在聊天里用 /reverse 查看和修改绑定。">{labels.command_enabled}</Toggle>
          <Toggle on={!!s.notify_admin_on_error} set={notify_admin_on_error => update({notify_admin_on_error})} hint="人格替换失败时，只向当前会话的管理员私发错误摘要，不附聊天内容。">{labels.notify_admin_on_error}</Toggle>
          <details><summary>查看指令</summary>
            <dl className="commandList">
              <dt>/reverse</dt><dd>查看当前绑定</dd>
              <dt>/reverse list</dt><dd>查看可用人格</dd>
              <dt>/reverse status</dt><dd>查看养成进度</dd>
              <dt>/reverse bind 名称</dt><dd>绑定人格</dd>
              <dt>/reverse unbind</dt><dd>解除单独绑定</dd>
              <dt>/reverse reset</dt><dd>重置养成进度</dd>
              <dt>/reverse refresh</dt><dd>重新融合</dd>
            </dl>
            <small>在群里操作后，请用同一账号私聊机器人，发送 /reverse pending，按提示在两分钟内确认。发送 /reverse cancel 可以取消。</small>
          </details>
        </div>
      </section>
      <section className="card settingsGroup">
        <h2>模型</h2>
        <div className="settingsRows">
          <div className="formRow">
            <div><label htmlFor="fusion_model_id">融合模型</label><small>反差程度低于 100% 时，用它把两份人格写成一份。</small></div>
            <div className="field">
              <select id="fusion_model_id" value={s.fusion_model_id ?? ''} onChange={e => update({ fusion_model_id: e.target.value || null })} aria-invalid={!!fusionLost}>
                <option value="">跟随默认聊天模型</option>
                {fusionLost && <option value={s.fusion_model_id!} disabled>{s.fusion_model_id}（不可用）</option>}
                {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {fusionLost && <small role="alert" className="err">{errors.fusion_model_id}</small>}
            </div>
          </div>
          <div className="formRow">
            <div><b>养成评估模型</b><small>分辨一句玩笑和一次认真的松口，判断这段对话会怎样影响养成。</small></div>
            <div className="field">
              <div className="radioGroup" role="radiogroup" aria-label="养成评估模型">
                {(['decision', 'custom_llm'] as const).map(mode => (
                  <label key={mode}><input type="radio" name="eval_model_mode" value={mode} checked={s.eval_model_mode === mode}
                    onChange={() => { setModelDrafts({...modelDrafts,[s.eval_model_mode]:s.eval_model_id}); update({eval_model_mode: mode, eval_model_id: modelDrafts[mode]}) }} />{modes[mode]}</label>
                ))}
              </div>
              <select id="eval_model_id" aria-label={decision ? '决策模型' : '独立评估模型'} value={s.eval_model_id ?? ''} aria-invalid={!!errors.eval_model_id}
                onChange={e => update({eval_model_id: e.target.value || null})}>
                <option value="">{decision ? '跟随 AstrBot 默认决策模型' : '选择聊天模型'}</option>
                {evalLost && <option value={s.eval_model_id!} disabled>{s.eval_model_id}（不可用）</option>}
                {evalChoices.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {errors.eval_model_id && <small className="err" role="alert">{errors.eval_model_id}</small>}
              {decision && !s.eval_model_id && !decisionModels.length && <small>使用 AstrBot 的默认决策模型，请在 AstrBot 中确认模型可用。</small>}
            </div>
          </div>
          <div className="formRow">
            <div><b>何时评估</b><small>同一个人在同一对话里，满足任一条件就评估一次。</small></div>
            <div className="two">
              {intervals.map((k,i) => <div className="field" key={k}>
                <label htmlFor={k}>{i ? '多久没新消息（分钟）' : '每隔几轮评估'}</label>
                <input type="number" inputMode="numeric" id={k} min="1" value={Number.isNaN(s[k]) ? '' : s[k] ?? ''} aria-invalid={!!errors[k]} onChange={e => update({[k]: e.target.valueAsNumber})} />
                {errors[k] && <small className="err" role="alert">{errors[k]}</small>}
              </div>)}
            </div>
          </div>
        </div>
      </section>
      <section className="card settingsGroup">
        <h2>记忆</h2>
        <div className="settingsRows">
          <Toggle on={s.memory_linkage_enabled} set={memory_linkage_enabled => update({memory_linkage_enabled})} hint="评估时只读取当前对话有权使用的记忆，不修改原记忆库。">{labels.memory_linkage_enabled}</Toggle>
          {s.memory_linkage_enabled && <div className="formRow">
            <div><label htmlFor="memory_source_id">记忆来源</label><small>来源不可用时，只评估这次对话。用历史记忆估算初始进度需要另行授权。</small></div>
            <div className="field">
              <select id="memory_source_id" value={s.memory_source_id || ''} aria-invalid={!!errors.memory_source_id} onChange={e => update({memory_source_id: e.target.value || null})}>
                <option value="">选择记忆来源</option>
                {!source && s.memory_source_id && <option value={s.memory_source_id} disabled>{s.memory_source_id}（不可用）</option>}
                {sources.map(m => <option key={m.id} value={m.id} disabled={!available.includes(m)}>{m.name} · {sourceStatus[m.status]}</option>)}
              </select>
              {errors.memory_source_id && <small role="alert" className="err">{errors.memory_source_id}</small>}
              <button className="link end" disabled={busy} onClick={() => inspect('memory.status')}><RefreshCw />重新检测</button>
            </div>
          </div>}
        </div>
      </section>
      <section className="card settingsGroup dangerZone">
        <h2>插件数据</h2>
        <div className="miniRow"><small>卸载插件会保留数据。清除后无法恢复。</small><button className="btn red" disabled={busy} onClick={() => inspect('data.clear_preview')}>清除全部数据</button></div>
      </section>
      <div className="saveBar">
        <small>{changes.length ? `${changes.length} 项修改未保存` : '没有未保存的修改'}</small>
        {!!changes.length && <button className="quiet" onClick={() => {setModelDrafts({decision:saved.eval_model_mode === 'decision' ? saved.eval_model_id : null, custom_llm:saved.eval_model_mode === 'custom_llm' ? saved.eval_model_id : null}); update(saved)}}>撤销修改</button>}
        <button className="primary" disabled={busy || !changes.length} onClick={check}>保存设置</button>
      </div>
      {error && <Modal title="读取失败" close={() => setError('')}><span role="alert" className="err">{error}</span></Modal>}
      {review && <Modal title="保存这些修改？" close={() => setReview(false)} confirm={async () => {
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
        {changes.includes('enabled') && <p>这会影响 {state.bindings.length} 条绑定。{s.enabled ? '下一条消息起恢复使用。' : '已有进度会保留。'}</p>}
      </Modal>}
      {summary && <Modal title="永久清除反差数据？" danger label="确认清除" disabled={confirmText !== 'CLEAR_ALL'} close={() => show(undefined)} confirm={async () => {
        if (confirmText !== 'CLEAR_ALL') return
        await write('data.clear_all', {confirm_text: confirmText, impact_id: summary.impact_id})
        cleared()
      }}>
        <p>将删除 {summary.personas} 份人格及进度、{summary.bindings} 条绑定、{summary.records} 条记录和 {summary.caches} 份缓存，同时重置插件设置。其他插件的数据会保留。</p>
        <label className="field">输入 CLEAR_ALL 确认清除<input autoComplete="off" spellCheck={false} value={confirmText} onChange={e => confirm(e.target.value)} /></label>
      </Modal>}
    </div>
  )
}
