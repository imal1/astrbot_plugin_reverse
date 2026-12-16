import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { Management, Settings, Snapshot } from './types'
import { Cache } from './Fusion'
import { Toggle } from './Growth'
import { Modal } from './ui'
import { sourceStatus } from './History'
import { request, failure } from './lib/bridge'

export function SettingsPage({ state, write, dirty, cleared }: Management & { cleared: () => void }) {
  const [s, set] = useState(state.settings),
    [op, select] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [sources, list] = useState(state.host_meta.memory_sources),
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
      if (s.memory_linkage_enabled && !s.memory_source_id) throw new Error('请选择一个记忆来源。')
      const next = await write(op, s)
      set(next.settings)
      list(next.host_meta.memory_sources)
      dirty(false)
    } else await write(op, {})
    select('')
  }
  const models = state.host_meta.chat_models
  function model(key: 'fusion_model_id' | 'eval_model_id', label: string) {
    const value = s[key]
    return (
      <label className="field">
        {label}
        <select
          aria-label={label}
          value={value ?? ''}
          onChange={(e) => update({ [key]: e.target.value || null })}
        >
          <option value="">{key === 'fusion_model_id' ? '跟随默认聊天模型' : '请选择独立模型'}</option>
          {value && !models.some((m) => m.id === value) && <option value={value}>已选模型不可用</option>}
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
    )
  }
  const titles: Record<string, string> = {
    'settings.update': '确认保存设置',
    'data.clear_all': '彻底清除反差数据？',
    'fusion.clear': '清除全部融合缓存？',
    'fusion.rebuild': '重新融合全部人格？',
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
            {model('fusion_model_id', '融合模型')}
            <label className="field">
              养成评估模型
              <select
                value={s.eval_model_mode}
                onChange={(e) =>
                  update({
                    eval_model_mode: e.target.value as Settings['eval_model_mode'],
                    eval_model_id: null,
                  })
                }
              >
                <option value="decision">AstrBot 决策模型</option>
                <option value="custom_llm">独立 LLM</option>
              </select>
            </label>
            {s.eval_model_mode === 'custom_llm' && model('eval_model_id', '独立评估模型')}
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
              允许只读联动
            </Toggle>
            <small>
              仅使用当前会话和发言人获准的记忆辅助评估，历史初始化另行授权。无有效来源时仍可按当前互动评估。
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
        <section className="card">
          <div className="bar">
            <h2>运行诊断</h2>
          </div>
          <div className="pad od-stack g16">
            <p>
              {state.settings.enabled ? '反差已启用' : '反差已停用'} ·{' '}
              {state.host_meta.platforms?.length ?? 0} 个平台实例 · {models.length} 个聊天模型
            </p>
            {state.diagnostics.map((d, i) => (
              <div className="infoBox" key={i}>
                {d.message}
              </div>
            ))}
            {!models.length && (
              <p className="notice alert">未检测到聊天模型，请在 AstrBot 配置后刷新。</p>
            )}
            {state.personas
              .filter((p) => p.growth.paused_reason)
              .map((p) => (
                <p key={p.id} className="notice alert">
                  {p.name} · {p.growth.paused_reason}
                </p>
              ))}
            <small>请检查所选模型、基础人格与记忆来源权限后，使用页顶刷新或下方重新融合。</small>
          </div>
        </section>
      </div>
      <section className="card">
        <div className="bar">
          <h2>融合缓存</h2>
          <button className="btn" onClick={() => select('fusion.rebuild')}>
            全部重新融合
          </button>
          <button className="btn" onClick={() => select('fusion.clear')}>
            清除全部缓存
          </button>
        </div>
        <div className="rows">
          {state.personas.map((p) => (
            <div key={p.id} className="miniRow">
              <b>{p.name}</b>
              <Cache persona={p} write={write} />
            </div>
          ))}
          {!state.personas.length && <div className="empty">暂无反差人格</div>}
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
          ) : op === 'settings.update' ? (
            <p>
              保存后插件将{s.enabled ? '启用' : '停用，恢复原生人格'}，影响全部 {state.personas.length}{' '}
              份人格和 {state.bindings.length} 条绑定。保留配置和进度。
            </p>
          ) : (
            <p>处理全部 {state.personas.length} 份已保存人格，不改变场景绑定或养成进度。</p>
          )}
        </Modal>
      )}
    </div>
  )
}
