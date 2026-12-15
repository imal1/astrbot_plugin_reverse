import { useState } from 'react'
import { Plus, Search } from 'lucide-react'
import type { Platform, Binding, Impact, Resolution } from './types'
import { failure, request } from './lib/bridge'
import { Modal, Cell, ImpactList, count, scopeName, kindName } from './ui'

type Change = { action: string; payload: object }
type Props = {
  platforms: Platform[]
  personas: { name: string; id: string }[]
  bindings: Binding[]
  preview?: (change: Change) => Promise<Impact>
  save: (action: string, payload: object) => Promise<unknown>
  selected?: string
  enabled?: boolean
}
function Select({
  label,
  value,
  change,
  options,
  all,
}: {
  label: string
  value: string
  change: (v: string) => void
  options: Record<string, string>
  all?: string
}) {
  return (
    <label className="field">
      {label}
      <select value={value} onChange={(e) => change(e.target.value)}>
        {all && <option value="">{all}</option>}
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  )
}
const options = (values: string[]) => Object.fromEntries(values.map((v) => [v, v]))
export function Bindings({
  platforms,
  personas,
  bindings,
  preview = (c) => request('impact', c),
  save,
  selected,
  enabled = true,
}: Props) {
  const names = Object.fromEntries(personas.map((p) => [p.id, p.name])),
    pl = options(platforms.map((p) => p.platform))
  const [filter, setFilter] = useState({ scope: '', platform: '', instance: '', kind: '' })
  const rows = bindings.filter(
    (r) =>
      (!filter.scope || r.scope === filter.scope) &&
      (!filter.platform || r.platform === filter.platform) &&
      (!filter.instance || r.platform_instance_id === filter.instance) &&
      (!filter.kind || r.chat_type === filter.kind),
  )
  const [panel, setPanel] = useState<'edit' | 'query' | 'delete'>(),
    [scope, setScope] = useState('target'),
    [platform, setPlatform] = useState(''),
    [instance, setInstance] = useState(''),
    [kind, setKind] = useState('private'),
    [id, setId] = useState(''),
    [persona, setPersona] = useState(''),
    [targets, setTargets] = useState(''),
    [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [answer, setAnswer] = useState<Resolution>(),
    [plan, setPlan] = useState<{ change: Change; impact: Impact }>()
  const instances = (p: string) =>
    options(platforms.filter((a) => !p || a.platform === p).map((a) => a.platform_instance_id))
  function open(mode: typeof panel, r?: Binding) {
    setPanel(mode)
    setError('')
    setAnswer(undefined)
    setPlan(undefined)
    setId(r?.id || '')
    setPersona(r?.persona_id || selected || personas[0]?.id || '')
    setScope(r?.scope || 'target')
    setPlatform(r?.platform || platforms[0]?.platform || '')
    setInstance(r?.platform_instance_id || platforms[0]?.platform_instance_id || '')
    setKind(r?.chat_type || 'private')
    setLabel(r?.label || '')
    setTargets(r?.target_id || '')
  }
  async function inspect() {
    const ids = Array.from(
      new Set(
        targets
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    )
    if (panel !== 'delete' && scope === 'target' && (!ids.length || ids.some((s) => count(s) > 64))) {
      setError('每个对象标识应为 1 至 64 个字符。')
      return
    }
    const scene = { platform, platform_instance_id: instance, chat_type: kind }
    setBusy(true)
    setError('')
    try {
      if (panel === 'query') {
        setAnswer(await request('binding.resolve', { ...scene, target_id: ids[0] }))
        return
      }
      const change =
        panel === 'delete'
          ? { action: 'binding.delete', payload: { id } }
          : {
              action: 'binding.upsert',
              payload: {
                ...scene,
                scope,
                persona_id: persona,
                ...(id ? { id } : {}),
                target_ids: ids,
                label,
              },
            }
      setPlan({ change, impact: await preview(change) })
    } catch (e) {
      setError(failure(e))
    } finally {
      setBusy(false)
    }
  }
  const scopes = { target: scopeName.target, platform: scopeName.platform, all: scopeName.all }
  const deleting = panel === 'delete',
    query = panel === 'query'
  const first = answer?.layers.find((l) => l.binding_id)?.scope ?? 'native'
  return (
    <div className="adminStack">
      <div className="hero">
        <div className="grow">
          <h1>场景绑定</h1>
          <p className="sub">具体对象优先，其次为指定平台、全平台，最后沿用原生设置。群聊按整群生效。</p>
        </div>
        <div className="actions od-row">
          <button className="btn" onClick={() => open('query')}>
            <Search />
            查询生效人格
          </button>
          <button className="primary" disabled={!personas.length} onClick={() => open('edit')}>
            <Plus />
            绑定场景
          </button>
        </div>
      </div>
      <section className="card">
        <div className="pad adminLine endline">
          <Select
            label="绑定范围"
            value={filter.scope}
            change={(scope) => setFilter({ ...filter, scope })}
            options={scopes}
            all="全部范围"
          />
          <Select
            label="平台"
            value={filter.platform}
            change={(platform) => setFilter({ ...filter, platform, instance: '' })}
            options={pl}
            all="全部平台"
          />
          <Select
            label="平台实例"
            value={filter.instance}
            change={(instance) => setFilter({ ...filter, instance })}
            options={instances(filter.platform)}
            all="全部实例"
          />
          <Select
            label="消息类型"
            value={filter.kind}
            change={(kind) => setFilter({ ...filter, kind })}
            options={kindName}
            all="全部类型"
          />
          <button
            className="quiet"
            onClick={() => setFilter({ scope: '', platform: '', instance: '', kind: '' })}
          >
            清除筛选
          </button>
        </div>
        <div className="rows rulesGrid">
          <div className="dataGrid tableHead">
            {['场景范围', '对象', '生效人格', '覆盖关系', '操作'].map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
          {rows.map((r) => (
            <div className="dataGrid" key={r.id}>
              <Cell label="场景范围">
                {scopeName[r.scope]} · {kindName[r.chat_type]}
                <p className="fine">
                  {[r.platform, r.platform_instance_id].filter(Boolean).join(' / ')}
                </p>
              </Cell>
              <Cell label="对象">
                {r.label} {r.target_id || '现有及新增对象'}
              </Cell>
              <Cell label="生效人格">{names[r.persona_id]}</Cell>
              <Cell label="覆盖关系">
                <small>
                  覆盖 {r.overrides}
                  {r.overridden_by && '，被 ' + r.overridden_by + ' 覆盖'}
                  <br />
                  解绑后 {r.unbind_fallback}
                </small>
              </Cell>
              <div className="od-cluster">
                <button className="link" onClick={() => open('edit', r)}>
                  编辑
                </button>
                <button className="quiet red" onClick={() => open('delete', r)}>
                  解绑
                </button>
              </div>
            </div>
          ))}
          {!rows.length && (
            <div className="empty">
              {!personas.length
                ? '请先创建反差人格。'
                : bindings.length
                  ? '当前筛选下没有规则。'
                  : '尚未绑定场景，沿用 AstrBot 原有设置。'}
            </div>
          )}
        </div>
      </section>
      {panel && (
        <Modal
          title={query ? '查询生效人格' : deleting ? '解绑场景' : id ? '编辑绑定' : '绑定场景'}
          close={() => {
            if (!busy) setPanel(undefined)
          }}
        >
          {deleting ? (
            <p>
              解绑 {names[persona]} · {scopeName[scope as Binding['scope']]}{' '}
              {kindName[kind as Binding['chat_type']]} {platform} {instance} {targets}，保留人格和进度。
            </p>
          ) : (
            <fieldset className="od-stack g12" disabled={busy} onChange={() => setAnswer(undefined)}>
              {!query && <Select label="反差人格" value={persona} change={setPersona} options={names} />}
              <div className="two">
                {!query && <Select label="适用范围" value={scope} change={setScope} options={scopes} />}
                <Select label="绑定消息类型" value={kind} change={setKind} options={kindName} />
              </div>
              {scope !== 'all' && (
                <div className="two">
                  <Select
                    label="选择平台"
                    value={platform}
                    change={(p) => {
                      setPlatform(p)
                      setInstance(Object.keys(instances(p))[0] || '')
                    }}
                    options={pl}
                  />
                  {scope === 'target' && (
                    <Select
                      label="选择实例"
                      value={instance}
                      change={setInstance}
                      options={instances(platform)}
                    />
                  )}
                </div>
              )}
              {scope === 'target' ? (
                <label className="field">
                  对象标识（{kind === 'group' ? '群 ID' : '对方用户 ID'}）
                  {query || id ? (
                    <input value={targets} onChange={(e) => setTargets(e.target.value)} />
                  ) : (
                    <textarea
                      value={targets}
                      placeholder="每行一个，自动去重"
                      onChange={(e) => setTargets(e.target.value)}
                    />
                  )}
                </label>
              ) : (
                <div className="notice">
                  覆盖该范围下现有及未来新增的{kind === 'group' ? '群聊' : '私聊'}，更具体的规则优先。
                </div>
              )}
              {!query && (
                <label className="field">
                  备注（可选）
                  <input value={label} onChange={(e) => setLabel(e.target.value)} />
                </label>
              )}
              {!platforms.length && scope !== 'all' && (
                <p className="err">暂无可用平台实例，请在 AstrBot 检查平台配置。</p>
              )}
            </fieldset>
          )}
          {answer && (
            <div className="infoBox">
              <b>当前生效 · {names[answer.persona_id || ''] || scopeName.native}</b>
              {answer.layers.map((r, i) => (
                <p key={r.scope}>
                  {i + 1}. {scopeName[r.scope]} ·{' '}
                  {names[r.persona_id ?? ''] || (r.scope === 'native' ? '原生设置' : '未配置')}{' '}
                  {r.scope === (enabled ? first : 'native')
                    ? '（生效）'
                    : r.binding_id || r.scope === 'native'
                      ? '（被覆盖）'
                      : ''}
                </p>
              ))}
            </div>
          )}
          {error && (
            <div className="err" role="alert">
              {error}
            </div>
          )}
          <button className="primary" disabled={busy} onClick={inspect}>
            {busy ? '查询中…' : query ? '查询' : '预览影响'}
          </button>
        </Modal>
      )}
      {plan && (
        <Modal
          title="确认影响范围"
          danger={deleting}
          label={deleting ? '确认解绑' : '确认绑定'}
          close={() => setPlan(undefined)}
          confirm={async () => {
            await save(plan.change.action, { ...plan.change.payload, impact_id: plan.impact.impact_id })
            setPlan(undefined)
            setPanel(undefined)
          }}
        >
          <p>
            {deleting ? '移除规则' : '绑定至 ' + names[persona]} ·{' '}
            {kindName[kind as Binding['chat_type']]} ·{' '}
            {scope === 'target'
              ? platform + ' / ' + instance
              : scope === 'platform'
                ? platform + ' 各实例'
                : '全平台'}
            ，{enabled ? '从下一条消息开始生效' : '插件停用，重新启用后生效'}。
          </p>
          <ImpactList impact={plan.impact} personas={personas} />
        </Modal>
      )}
    </div>
  )
}
