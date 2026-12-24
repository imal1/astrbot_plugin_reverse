import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { Management, Settings, Snapshot } from './types'
import { Toggle, Users } from './Growth'
import { Modal } from './ui'
import { sourceStatus } from './History'
import { request, failure } from './lib/bridge'

function normalize(raw: Settings): Settings {
  return {
    ...raw,
    admin_scope: raw.admin_scope ?? 'astrbot',
    plugin_admins: raw.plugin_admins ?? [],
    notify_admin_on_error: Boolean(raw.notify_admin_on_error),
    eval_model_mode: raw.eval_model_mode ?? 'decision',
    eval_model_id: raw.eval_model_id ?? null,
  }
}

const labels = {
  enabled: '启用反差', admin_scope: '管理员范围', plugin_admins: '插件管理员',
  command_enabled: '允许管理员使用聊天指令', notify_admin_on_error: '回复失败时私信管理员',
  fusion_model_id: '设定合成模型', eval_model_mode: '评估方式', eval_model_id: '评估模型',
  eval_every_turns: '每隔几轮评估', eval_idle_minutes: '停聊时长',
  memory_linkage_enabled: '评估时参考记忆', memory_source_id: '记忆插件',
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
  function changed(data: Settings, key: keyof Settings) {
    return key === 'plugin_admins' ? JSON.stringify(data[key]) !== JSON.stringify(saved[key]) : data[key] !== saved[key]
  }
  const changes = keys.filter(k => changed(s, k))
  const fusionLost = s.fusion_model_id && !models.some(m => m.id === s.fusion_model_id)
  const evalLost = s.eval_model_id && !evalChoices.some(m => m.id === s.eval_model_id)
  const source = sources.find(m => m.id === s.memory_source_id)
  const available = sources.filter(m => ['available', 'daily_only'].includes(m.status))
  const errors: Partial<Record<keyof Settings, string>> = {}
  if (s.admin_scope === 'custom' && !s.plugin_admins?.length) errors.plugin_admins = '请至少添加一位插件管理员。'
  if (fusionLost) errors.fusion_model_id = '合成模型已不可用，请重新选择。'
  if (evalLost) errors.eval_model_id = '原来的评估模型已不可用，请重新选择。'
  else if (!decision && !s.eval_model_id) errors.eval_model_id = models.length ? '请选择一个聊天模型来评估变化。' : '暂无聊天模型。请改用 AstrBot 决策模型，或先去 AstrBot 添加聊天模型。'
  for (const k of intervals) if (!Number.isSafeInteger(s[k]) || s[k] < 1) errors[k] = '请填大于或等于 1 的整数。'
  if (s.memory_linkage_enabled && !s.memory_source_id) errors.memory_source_id = available.length ? '请选择记忆来源。' : '没找到可用的记忆。请检查「我会牢牢记住你」是否已安装并授权，或先关闭「评估时参考记忆」。'

  function describe(k: keyof Settings, data: Settings) {
    const value = k === 'plugin_admins' ? undefined : data[k]
    switch (k) {
      case 'admin_scope': return data.admin_scope === 'custom' ? '自定义插件管理员' : '沿用 AstrBot 管理员'
      case 'plugin_admins': return data.plugin_admins?.map(m => `${m.platform} / ${m.platform_instance_id} · ${m.user_id}`).join('、') || '无'
      case 'eval_every_turns': return `${value} 轮`
      case 'eval_idle_minutes': return `${value} 分钟`
      case 'eval_model_mode': return modes[data.eval_model_mode]
      case 'eval_model_id': return (data.eval_model_mode === 'decision' ? decisionModels : models).find(m => m.id === value)?.name || value || 'AstrBot 默认决策模型'
      case 'fusion_model_id': return models.find(m => m.id === value)?.name || value || 'AstrBot 默认聊天模型'
      case 'memory_source_id': return sources.find(m => m.id === value)?.name || value || '未选择'
      default: return value ? '开' : '关'
    }
  }
  function update(data: Partial<Settings>) {
    const next = { ...s, ...data }
    set(next)
    dirty(keys.some(k => changed(next, k)))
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
      <header className="hero"><h1>全局设置</h1><span className="sub">可在角色档案中单独指定模型</span></header>
      <section className="card settingsGroup">
        <h2>插件与通知</h2>
        <div className="settingsRows">
          <Toggle on={s.enabled} set={enabled => update({enabled})} hint="暂停后，所有聊天沿用 AstrBot 原有的人格设置。绑定和进度会保留，暂停时间不计入养成。">{labels.enabled}</Toggle>
          <div className="formRow">
            <div><label htmlFor="admin_scope">管理员范围</label><small>聊天指令和报错私信共用这份名单。群主和群管理员不会自动获得权限。</small></div>
            <select id="admin_scope" value={s.admin_scope} onChange={e => update({admin_scope: e.target.value === 'custom' ? 'custom' : 'astrbot'})}>
              <option value="astrbot">沿用 AstrBot 管理员</option>
              <option value="custom">自定义插件管理员</option>
            </select>
          </div>
          {s.admin_scope === 'custom' && <div className="od-stack g8" id="plugin_admins" tabIndex={-1}>
            <b>插件管理员</b>
            <small>只有下列账号能在对应机器人上管理反差。添加账号不会授予 AstrBot 管理权限。</small>
            <Users admins items={s.plugin_admins ?? []} platforms={state.host_meta.platforms ?? []} change={plugin_admins => update({plugin_admins})} />
            {errors.plugin_admins && <small className="err" role="alert">{errors.plugin_admins}</small>}
          </div>}
          <Toggle on={s.command_enabled} set={command_enabled => update({command_enabled})} hint="管理员可在聊天中发送 /reverse 查看角色，也可用子指令修改绑定。">{labels.command_enabled}</Toggle>
          <Toggle on={!!s.notify_admin_on_error} set={notify_admin_on_error => update({notify_admin_on_error})} hint="只发送错误摘要，不含聊天原文。无法私信时不会转发到群里。">{labels.notify_admin_on_error}</Toggle>
          <details><summary>/reverse 指令一览</summary>
            <dl className="commandList">
              <dt>/reverse</dt><dd>查看本次对话的角色</dd>
              <dt>/reverse list</dt><dd>查看档案名和 ID</dd>
              <dt>/reverse status</dt><dd>查看反差值与习惯值</dd>
              <dt>/reverse bind 档案名</dt><dd>给当前对话选角色</dd>
              <dt>/reverse unbind</dt><dd>解除当前对话的单独绑定</dd>
              <dt>/reverse reset</dt><dd>恢复建档时的进度</dd>
              <dt>/reverse refresh</dt><dd>重新合成</dd>
            </dl>
            <small>在群里发出修改指令后，用同一账号私聊这台机器人。发 /reverse pending 查看请求，须在两分钟内确认。想撤销就发 /reverse cancel。</small>
          </details>
        </div>
      </section>
      <section className="card settingsGroup">
        <h2>通用模型</h2>
        <div className="settingsRows">
          <small>未设专用模型时，正式聊天沿用 AstrBot 的会话选择，试聊用默认聊天模型，合成和评估用下方设置。评估频率适用于所有档案。</small>
          <div className="formRow">
            <div><label htmlFor="fusion_model_id">设定合成模型</label><small>选择基础人格且反差值低于 100% 时，模型会合并基础人格与反差设定。</small></div>
            <div className="field">
              <select id="fusion_model_id" value={s.fusion_model_id ?? ''} onChange={e => update({ fusion_model_id: e.target.value || null })} aria-invalid={!!fusionLost}>
                <option value="">沿用默认聊天模型</option>
                {fusionLost && <option value={s.fusion_model_id!} disabled>{s.fusion_model_id}（已失效）</option>}
                {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {fusionLost && <small role="alert" className="err">{errors.fusion_model_id}</small>}
            </div>
          </div>
          <div className="formRow">
            <div><b>养成评估模型</b><small>按照评估条件，判断互动是否影响反差程度和习惯值。</small></div>
            <div className="field">
              <div className="radioGroup" role="radiogroup" aria-label="养成评估模型">
                {(['decision', 'custom_llm'] as const).map(mode => (
                  <label key={mode}><input type="radio" name="eval_model_mode" value={mode} checked={s.eval_model_mode === mode}
                    onChange={() => { setModelDrafts({...modelDrafts,[s.eval_model_mode]:s.eval_model_id}); update({eval_model_mode: mode, eval_model_id: modelDrafts[mode]}) }} />{modes[mode]}</label>
                ))}
              </div>
              <select id="eval_model_id" aria-label={decision ? '评估用的决策模型' : '评估用的聊天模型'} value={s.eval_model_id ?? ''} aria-invalid={!!errors.eval_model_id}
                onChange={e => update({eval_model_id: e.target.value || null})}>
                <option value="">{decision ? '沿用默认决策模型' : '选择聊天模型'}</option>
                {evalLost && <option value={s.eval_model_id!} disabled>{s.eval_model_id}（已失效）</option>}
                {evalChoices.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {errors.eval_model_id && <small className="err" role="alert">{errors.eval_model_id}</small>}
              {decision && !s.eval_model_id && !decisionModels.length && <small>当前沿用 AstrBot 默认决策模型。请确认已在 AstrBot 配置。</small>}
            </div>
          </div>
          <div className="formRow">
            <div><b>评估频率</b><small>每段对话按发言人分别计数。聊够轮数或停聊够久，满足一项就评估尚未处理的互动。</small></div>
            <div className="two">
              {intervals.map((k,i) => <div className="field" key={k}>
                <label htmlFor={k}>{i ? '停聊几分钟后评估' : '每聊几轮评估'}</label>
                <input type="number" inputMode="numeric" id={k} min="1" value={Number.isNaN(s[k]) ? '' : s[k] ?? ''} aria-invalid={!!errors[k]} onChange={e => update({[k]: e.target.valueAsNumber})} />
                {errors[k] && <small className="err" role="alert">{errors[k]}</small>}
              </div>)}
            </div>
          </div>
        </div>
      </section>
      <section className="card settingsGroup">
        <h2>记忆与权限</h2>
        <div className="settingsRows">
          <Toggle on={s.memory_linkage_enabled} set={memory_linkage_enabled => update({memory_linkage_enabled})} hint="只把当前对话有权查看的记忆交给评估模型，不修改原记忆库。记忆插件仍使用自己的模型。">{labels.memory_linkage_enabled}</Toggle>
          {s.memory_linkage_enabled && <div className="formRow">
            <div><label htmlFor="memory_source_id">记忆插件</label><small>读不到记忆时只评估本次对话。建档时使用历史记忆需要单独授权。</small></div>
            <div className="field">
              <select id="memory_source_id" value={s.memory_source_id || ''} aria-invalid={!!errors.memory_source_id} onChange={e => update({memory_source_id: e.target.value || null})}>
                <option value="">选择记忆来源</option>
                {!source && s.memory_source_id && <option value={s.memory_source_id} disabled>{s.memory_source_id}（已失效）</option>}
                {sources.map(m => <option key={m.id} value={m.id} disabled={!available.includes(m)}>{m.name} · {sourceStatus[m.status]}</option>)}
              </select>
              {errors.memory_source_id && <small role="alert" className="err">{errors.memory_source_id}</small>}
              <button className="link end" disabled={busy} onClick={() => inspect('memory.status')}><RefreshCw />重新检查</button>
            </div>
          </div>}
        </div>
      </section>
      <section className="card settingsGroup dangerZone">
        <h2>数据与清理</h2>
        <div className="miniRow"><small>卸载插件会保留档案。手动清空后无法恢复。</small><button className="btn red" disabled={busy} onClick={() => inspect('data.clear_preview')}>清空全部数据</button></div>
      </section>
      <div className="saveBar">
        <small>{changes.length ? `${changes.length} 项更改未保存` : '没有待保存的更改'}</small>
        {!!changes.length && <button className="quiet" onClick={() => {setModelDrafts({decision:saved.eval_model_mode === 'decision' ? saved.eval_model_id : null, custom_llm:saved.eval_model_mode === 'custom_llm' ? saved.eval_model_id : null}); update(saved)}}>撤销本页修改</button>}
        <button className="primary" disabled={busy || !changes.length} onClick={check}>保存设置</button>
      </div>
      {error && <Modal title="读取失败" close={() => setError('')}><span role="alert" className="err">{error}</span></Modal>}
      {review && <Modal title="核对设置变更" label="确认应用" close={() => setReview(false)} confirm={async () => {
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
        {changes.includes('enabled') && <p>这次会影响 {state.bindings.length} 条对话绑定。{s.enabled ? '下一条消息起恢复反差。' : '已有进度会保留。'}</p>}
      </Modal>}
      {summary && <Modal title="永久删除反差的全部数据并重置设置？" danger label="永久删除并重置" disabled={confirmText !== 'CLEAR_ALL'} close={() => show(undefined)} confirm={async () => {
        if (confirmText !== 'CLEAR_ALL') return
        await write('data.clear_all', {confirm_text: confirmText, impact_id: summary.impact_id})
        cleared()
      }}>
        <p>将永久删除 {summary.personas} 份角色档案及其进度、{summary.bindings} 条对话绑定、{summary.records} 条养成记录和 {summary.caches} 份合成缓存。反差的设置会恢复默认，其他插件不受影响。</p>
        <label className="field">请输入 CLEAR_ALL 确认永久删除<input autoComplete="off" spellCheck={false} value={confirmText} onChange={e => confirm(e.target.value)} /></label>
      </Modal>}
    </div>
  )
}
