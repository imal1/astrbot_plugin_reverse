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

export function SettingsPage({ state, write, dirty, cleared }: Management & { cleared: () => void }) {
  const [s, set] = useState<Settings>(() => normalize(state.settings)),
    [op, select] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [sources, list] = useState(state.host_meta.memory_sources ?? []),
    [summary, show] = useState<Snapshot['clear_summary']>(),
    [confirmText, confirm] = useState('')
  function update(data: Partial<Settings>) {
    set({ ...s, ...data })
    dirty(true)
  }
  async function detect() {
    setBusy(true)
    setError('')
    try {
      list(await request('memory.status'))
    } catch (e) {
      setError(failure(e))
    } finally {
      setBusy(false)
    }
  }
  async function clear() {
    setBusy(true)
    setError('')
    try {
      show(await request('data.clear_preview'))
      confirm('')
      select('data.clear_all')
    } catch (e) {
      setError(failure(e))
    } finally {
      setBusy(false)
    }
  }
  async function submit() {
    if (op === 'data.clear_all') {
      if (confirmText !== 'CLEAR_ALL') throw new Error('请输入 CLEAR_ALL 确认清除。')
      await write(op, { confirm_text: confirmText, impact_id: summary?.impact_id })
      cleared()
      return
    }
    if (op === 'settings.update') {
      if ([s.eval_every_turns, s.eval_idle_minutes].some((v) => !Number.isSafeInteger(v) || v <= 0))
        throw new Error('轮次和空闲时间应为正整数。')
      if (s.eval_model_mode === 'custom_llm' && !s.eval_model_id)
        throw new Error('独立 LLM 模式下请选择具体评估模型。')
      if (evalModelError) throw new Error(evalModelError)
      if (s.memory_linkage_enabled && !s.memory_source_id) throw new Error('请选择一个记忆来源。')
      const next = await write(op, s)
      set(normalize(next.settings))
      list(next.host_meta.memory_sources ?? [])
      dirty(false)
    }
    select('')
  }
  const models = state.host_meta.chat_models ?? []
  const decisionModels = state.host_meta.decision_models ?? []
  const evalChoices = s.eval_model_mode === 'decision' ? decisionModels : models
  const evalModelError = s.eval_model_id && !evalChoices.some((m) => m.id === s.eval_model_id)
    ? '已选评估模型不可用，请重新选择后保存。'
    : ''
  const titles: Record<string, string> = {
    'settings.update': '确认保存设置',
    'data.clear_all': '彻底清除反差数据？',
  }
  return (
    <div className="adminStack">
      <header className="hero">
        <div className="grow">
          <h1>插件设置</h1>
          <p className="sub">全局设置影响所有反差人格及已绑定的场景。</p>
        </div>
        <button className="primary" onClick={() => select('settings.update')}>
          保存设置
        </button>
      </header>
      <div className="panes">
        <section className="card">
          <div className="bar">
            <h2>插件与指令</h2>
          </div>
          <div className="pad od-stack g16">
            <Toggle on={s.enabled} set={(enabled) => update({ enabled })}>
              启用反差
            </Toggle>
            <small>停用后使用原生人格，保留配置、进度和历史，恢复时不补算。</small>
            <Toggle on={s.command_enabled} set={(command_enabled) => update({ command_enabled })}>
              管理员指令
            </Toggle>
            <small>关闭 /reverse 及全部子指令。管理页面仍可使用。</small>
            <Toggle
              on={Boolean(s.notify_admin_on_error)}
              set={(notify_admin_on_error) => update({ notify_admin_on_error })}
            >
              发送报错给管理员
            </Toggle>
            <small>
              默认关闭。开启后，兼容检查失败时仅通过独立私聊向 AstrBot 已配置的管理员（admins_id）发送脱敏摘要，不会向原会话回发报错。
            </small>
            <details>
              <summary>指令说明</summary>
              <div className="infoBox">
                /reverse 查询当前场景。list 列表，bind 绑定，unbind 解绑，status 进度，reset
                重置，refresh 刷新。群内仅显示场景和绑定状态。
              </div>
            </details>
          </div>
        </section>
        <section className="card">
          <div className="bar">
            <h2>融合与评估</h2>
          </div>
          <div className="pad od-stack g16">
            <label className="field">
              融合模型
              <select
                aria-label="融合模型"
                value={s.fusion_model_id ?? ''}
                onChange={(e) => update({ fusion_model_id: e.target.value || null })}
              >
                <option value="">跟随默认聊天模型</option>
                {s.fusion_model_id && !models.some((m) => m.id === s.fusion_model_id) && (
                  <option value={s.fusion_model_id}>已选模型不可用</option>
                )}
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="radioField">
              <legend>养成评估模型</legend>
              <div className="radioGroup" role="radiogroup" aria-label="养成评估模型">
                <label className={'radioCard ' + (s.eval_model_mode === 'decision' ? 'active' : '')}>
                  <input
                    type="radio"
                    name="eval_model_mode"
                    value="decision"
                    checked={s.eval_model_mode === 'decision'}
                    onChange={() => {
                      if (s.eval_model_mode !== 'decision')
                        update({ eval_model_mode: 'decision', eval_model_id: null })
                    }}
                  />
                  <span className="radioCardBody">
                    <strong>AstrBot 决策模型</strong>
                    <small>可跟随默认决策模型或指定具体决策模型</small>
                  </span>
                </label>
                <label
                  className={'radioCard ' + (s.eval_model_mode === 'custom_llm' ? 'active' : '')}
                >
                  <input
                    type="radio"
                    name="eval_model_mode"
                    value="custom_llm"
                    checked={s.eval_model_mode === 'custom_llm'}
                    onChange={() => {
                      if (s.eval_model_mode !== 'custom_llm')
                        update({ eval_model_mode: 'custom_llm', eval_model_id: null })
                    }}
                  />
                  <span className="radioCardBody">
                    <strong>独立 LLM</strong>
                    <small>使用指定聊天模型评估，必选具体模型</small>
                  </span>
                </label>
              </div>
            </fieldset>
            <label className="field">
              {s.eval_model_mode === 'decision' ? '决策模型' : '独立评估模型'}
              <select
                aria-label={s.eval_model_mode === 'decision' ? '决策模型' : '独立评估模型'}
                value={s.eval_model_id ?? ''}
                onChange={(e) => update({ eval_model_id: e.target.value || null })}
              >
                <option value="">
                  {s.eval_model_mode === 'decision'
                    ? '跟随 AstrBot 默认决策模型'
                    : '请选择具体聊天模型'}
                </option>
                {evalModelError && (
                  <option value={s.eval_model_id ?? ''} disabled>已选模型不可用</option>
                )}
                {evalChoices.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            {evalModelError && <small className="err">{evalModelError}</small>}
            {s.eval_model_mode === 'decision' && !s.eval_model_id && !decisionModels.length && (
              <small>未检测到独立决策模型，当前将跟随 AstrBot 默认决策模型。</small>
            )}
            {s.eval_model_mode === 'custom_llm' && !models.length && (
              <small className="err">未检测到可用聊天模型，请在 AstrBot 配置后刷新。</small>
            )}
            <div className="adminLine">
              {(['eval_every_turns', 'eval_idle_minutes'] as const).map((k, i) => (
                <label key={k} className="field">
                  {i ? '空闲分钟' : '结算轮次'}
                  <input
                    type="number"
                    min="1"
                    value={s[k] || ''}
                    onChange={(e) => update({ [k]: +e.target.value })}
                  />
                </label>
              ))}
            </div>
            <small>满足任一条件即在后台结算剩余互动，不影响当前回复。</small>
          </div>
        </section>
      </div>
      <section className="card">
        <div className="bar">
          <h2>记忆联动</h2>
          <button className="quiet" disabled={busy} onClick={detect}>
            <RefreshCw />
            重新检测
          </button>
        </div>
        <div className="pad od-stack g16">
          <Toggle
            on={s.memory_linkage_enabled}
            set={(memory_linkage_enabled) => update({ memory_linkage_enabled })}
          >
            启用记忆联动
          </Toggle>
          <small>
            仅只读引用当前会话和发言人获准的记忆辅助评估，不修改原记忆库；历史初始化另行授权。无有效来源时仍可按当前互动评估。
          </small>
          <label className="field">
            记忆来源
            <select
              value={s.memory_source_id || ''}
              onChange={(e) => update({ memory_source_id: e.target.value || null })}
            >
              <option value="">请选择来源</option>
              {sources.map((m) => (
                <option
                  key={m.id}
                  value={m.id}
                  disabled={!['available', 'daily_only'].includes(m.status)}
                >
                  {m.name} · {sourceStatus[m.status]}
                </option>
              ))}
            </select>
          </label>
          {!sources.length && (
            <p className="infoBox">暂未检测到兼容来源。请检查「我会牢牢记住你」的安装和接口权限。</p>
          )}
          {sources.map((m) => (
            <div className="miniRow" key={m.id}>
              <b>{m.name}</b>
              <span className="tag">{sourceStatus[m.status]}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="card dangerZone">
        <div className="bar">
          <h2>数据管理</h2>
          <button className="btn danger" disabled={busy} onClick={clear}>
            清除全部数据
          </button>
        </div>
        <p className="pad">卸载不会主动清除数据。手动清除将永久移除本插件数据。</p>
      </section>
      {error && (
        <Modal title="操作失败" close={() => setError('')}>
          <span role="alert" className="err">
            {error}
          </span>
        </Modal>
      )}
      {op && (
        <Modal
          title={titles[op]}
          label={op === 'data.clear_all' ? '确认彻底清除' : '确认'}
          danger={op === 'data.clear_all'}
          close={() => select('')}
          confirm={submit}
        >
          {op === 'data.clear_all' && summary ? (
            <>
              <p>
                将移除 {summary.personas} 份人格及进度、{summary.bindings} 条绑定、{summary.records}{' '}
                条记录、{summary.caches} 份缓存，重置插件设置。只清除 Reverse 数据，无法撤销。
              </p>
              <label className="field">
                输入 CLEAR_ALL 确认
                <input
                  autoComplete="off"
                  value={confirmText}
                  onChange={(e) => confirm(e.target.value)}
                />
              </label>
            </>
          ) : (
            <p>
              保存后插件将{s.enabled ? '启用' : '停用，恢复原生人格'}，影响全部 {state.personas.length}{' '}
              份人格和 {state.bindings.length} 条绑定。保留配置和进度。
            </p>
          )}
        </Modal>
      )}
    </div>
  )
}
