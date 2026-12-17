import { useState } from 'react'
import { Plus, Search } from 'lucide-react'
import type { Platform, Binding, Impact, Resolution, Scene } from './types'
import { failure, request } from './lib/bridge'
import { Modal, Cell, ImpactList, count, scopeName, kindName } from './ui'

type Change = { action: string; payload: object }
type ChatKind = Binding['chat_type']
type Scope = Binding['scope']

type Props = {
  platforms: Platform[]
  personas: { name: string; id: string }[]
  bindings: Binding[]
  knownScenes?: Scene[]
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

const toOptions = (values: string[]) => Object.fromEntries(values.map((v) => [v, v]))

function parseTargets(raw: string) {
  return Array.from(
    new Set(
      raw
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  )
}

export function Bindings({
  platforms,
  personas,
  bindings,
  knownScenes = [],
  preview = (c) => request('impact', c),
  save,
  selected,
  enabled = true,
}: Props) {
  const names = Object.fromEntries(personas.map((p) => [p.id, p.name]))
  const uniquePlatforms = Array.from(new Set(platforms.map((p) => p.platform)))
  const pl = toOptions(uniquePlatforms)

  const [sectionFilter, setSectionFilter] = useState<Record<ChatKind, string>>({
    private: '',
    group: '',
  })
  const [panel, setPanel] = useState<'edit' | 'query' | 'delete'>()
  const [scope, setScope] = useState<Scope>('target')
  const [platform, setPlatform] = useState('')
  const [instance, setInstance] = useState('')
  const [kind, setKind] = useState<ChatKind>('private')
  const [id, setId] = useState('')
  const [persona, setPersona] = useState('')
  const [targets, setTargets] = useState('')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [answer, setAnswer] = useState<Resolution>()
  const [plan, setPlan] = useState<{ change: Change; impact: Impact }>()

  const instancesOf = (p: string) =>
    platforms.filter((a) => !p || a.platform === p).map((a) => a.platform_instance_id)

  const instanceOptions = (p: string) => toOptions(instancesOf(p))

  function resetDialog() {
    setError('')
    setAnswer(undefined)
    setPlan(undefined)
  }

  function openCreate(chatType: ChatKind, nextScope: Scope) {
    resetDialog()
    setPanel('edit')
    setId('')
    setKind(chatType)
    setScope(nextScope)
    setPersona(selected || personas[0]?.id || '')
    let defaultPlatform = platforms[0]?.platform || ''
    if (nextScope === 'platform' && uniquePlatforms.length > 1) {
      const configured = new Set(
        bindings
          .filter((b) => b.chat_type === chatType && b.scope === 'platform' && b.platform)
          .map((b) => b.platform as string),
      )
      const unused = uniquePlatforms.find((p) => !configured.has(p))
      if (unused) defaultPlatform = unused
    }
    const defaultInstance = instancesOf(defaultPlatform)[0] || ''
    setPlatform(defaultPlatform)
    setInstance(defaultInstance)
    setLabel('')
    setTargets('')
  }

  function openEdit(r: Binding) {
    resetDialog()
    setPanel('edit')
    setId(r.id)
    setPersona(r.persona_id)
    setScope(r.scope)
    const nextPlatform = r.platform || platforms[0]?.platform || ''
    setPlatform(nextPlatform)
    setInstance(r.platform_instance_id || instancesOf(nextPlatform)[0] || '')
    setKind(r.chat_type)
    setLabel(r.label || '')
    setTargets(r.target_id || '')
  }

  function openDelete(r: Binding) {
    resetDialog()
    setPanel('delete')
    setId(r.id)
    setPersona(r.persona_id)
    setScope(r.scope)
    setPlatform(r.platform || '')
    setInstance(r.platform_instance_id || '')
    setKind(r.chat_type)
    setLabel(r.label || '')
    setTargets(r.target_id || '')
  }

  function openQuery() {
    resetDialog()
    setPanel('query')
    setId('')
    setScope('target')
    setKind('private')
    const defaultPlatform = platforms[0]?.platform || ''
    setPlatform(defaultPlatform)
    setInstance(instancesOf(defaultPlatform)[0] || '')
    setTargets('')
    setLabel('')
  }

  function toggleSceneTarget(targetId: string) {
    setError('')
    setAnswer(undefined)
    if (panel === 'query') {
      setTargets(targetId)
      return
    }
    const current = parseTargets(targets)
    const next = current.includes(targetId)
      ? current.filter((item) => item !== targetId)
      : [...current, targetId]
    setTargets(next.join('\n'))
  }

  async function inspect() {
    const ids = parseTargets(targets)
    if (panel !== 'delete' && scope !== 'all' && !platform) {
      setError('暂无可用平台实例，请在 AstrBot 检查平台配置。')
      return
    }
    if (panel !== 'delete' && scope === 'target' && !instance) {
      setError('请选择平台实例。')
      return
    }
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

  const deleting = panel === 'delete'
  const query = panel === 'query'
  const first = answer?.layers.find((l) => l.binding_id)?.scope ?? 'native'
  const selectedIds = new Set(parseTargets(targets))
  const currentInstances = instancesOf(platform)
  const singlePlatform = uniquePlatforms.length === 1
  const singleInstance = platforms.length === 1

  const matchingScenes = Array.from(
    new Map(
      knownScenes
        .filter(
          (s) =>
            s.chat_type === kind &&
            (!platform || s.platform === platform) &&
            (!instance || s.platform_instance_id === instance),
        )
        .map((s) => [s.target_id, s]),
    ).values(),
  )

  const existingTargetPersona = new Map(
    bindings
      .filter(
        (b) =>
          b.scope === 'target' &&
          b.chat_type === kind &&
          b.platform === platform &&
          b.platform_instance_id === instance &&
          b.target_id,
      )
      .map((b) => [b.target_id as string, names[b.persona_id] || b.persona_id]),
  )

  const modalTitle = query
    ? '查询生效人格'
    : deleting
      ? '解绑场景'
      : id
        ? `编辑${kindName[kind]}绑定`
        : scope === 'all'
          ? `配置全平台默认${kindName[kind]}`
          : scope === 'platform'
            ? `添加按平台默认${kindName[kind]}`
            : `添加${kindName[kind]}绑定`

  function renderSection(chatType: ChatKind) {
    const title = chatType === 'private' ? '私聊绑定' : '群聊绑定'
    const unit = chatType === 'private' ? '私聊' : '群聊'
    const targetNoun = chatType === 'private' ? '对方用户' : '群聊'
    const allRule = bindings.find((b) => b.chat_type === chatType && b.scope === 'all')
    const platformRules = bindings.filter((b) => b.chat_type === chatType && b.scope === 'platform')
    const allTargets = bindings.filter((b) => b.chat_type === chatType && b.scope === 'target')
    const filterPlatform = sectionFilter[chatType]
    const targetRows = allTargets.filter((r) => !filterPlatform || r.platform === filterPlatform)

    return (
      <section
        className="card bindingSection"
        key={chatType}
        aria-label={title}
      >
        <div className="bar">
          <div className="od-row wrap">
            <h2>{title}</h2>
            <span className="tag">{allTargets.length} 个具体对象</span>
          </div>
          <button
            type="button"
            className="primary"
            disabled={!personas.length}
            onClick={() => openCreate(chatType, 'target')}
          >
            <Plus />
            添加{unit}绑定
          </button>
        </div>

        <div className="bindingFallback">
          <div className="fallbackRow">
            <div className="fallbackInfo">
              <b>全平台默认{unit}</b>
              <span className="fine">
                {allRule
                  ? `${names[allRule.persona_id] || allRule.persona_id}${allRule.label ? ` · ${allRule.label}` : ''}`
                  : '未配置（沿用 AstrBot 原生设置）'}
              </span>
            </div>
            <div className="od-cluster">
              {allRule ? (
                <>
                  <button type="button" className="link" onClick={() => openEdit(allRule)}>
                    编辑
                  </button>
                  <button type="button" className="quiet red" onClick={() => openDelete(allRule)}>
                    解绑
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn compactBtn"
                  disabled={!personas.length}
                  onClick={() => openCreate(chatType, 'all')}
                >
                  配置全平台默认
                </button>
              )}
            </div>
          </div>

          <div className="fallbackRow">
            <div className="fallbackInfo">
              <b>按平台默认{unit}</b>
              {platformRules.length ? (
                <div className="platformRuleList">
                  {platformRules.map((rule) => (
                    <span className="platformRuleChip" key={rule.id}>
                      <span>
                        {rule.platform} → {names[rule.persona_id] || rule.persona_id}
                      </span>
                      <button type="button" className="link" onClick={() => openEdit(rule)}>
                        编辑
                      </button>
                      <button type="button" className="quiet red" onClick={() => openDelete(rule)}>
                        解绑
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <span className="fine">未配置（优先于全平台默认，低于具体对象）</span>
              )}
            </div>
            <button
              type="button"
              className="btn compactBtn"
              disabled={!personas.length || !uniquePlatforms.length}
              onClick={() => openCreate(chatType, 'platform')}
            >
              添加平台默认
            </button>
          </div>
        </div>

        {uniquePlatforms.length > 1 && allTargets.length > 0 && (
          <div className="pad bindingToolbar">
            <Select
              label="按平台筛选"
              value={filterPlatform}
              change={(value) => setSectionFilter({ ...sectionFilter, [chatType]: value })}
              options={pl}
              all="全部平台"
            />
            {filterPlatform && (
              <button
                type="button"
                className="quiet"
                onClick={() => setSectionFilter({ ...sectionFilter, [chatType]: '' })}
              >
                清除筛选
              </button>
            )}
          </div>
        )}

        <div className="rows rulesGrid">
          <div className="dataGrid tableHead">
            {['平台 / 实例', targetNoun, '生效人格', '覆盖关系', '操作'].map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
          {targetRows.map((r) => (
            <div className="dataGrid" key={r.id}>
              <Cell label="平台 / 实例">
                {[r.platform, r.platform_instance_id].filter(Boolean).join(' / ') || '—'}
              </Cell>
              <Cell label={targetNoun}>
                {r.label ? `${r.label} (${r.target_id})` : r.target_id}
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
                <button type="button" className="link" onClick={() => openEdit(r)}>
                  编辑
                </button>
                <button type="button" className="quiet red" onClick={() => openDelete(r)}>
                  解绑
                </button>
              </div>
            </div>
          ))}
          {!targetRows.length && (
            <div className="empty">
              {!personas.length
                ? '请先创建反差人格。'
                : allTargets.length
                  ? '当前平台筛选下没有具体对象规则。'
                  : `尚未添加具体${unit}对象，将按上方默认兜底规则或 AstrBot 原生设置生效。`}
            </div>
          )}
        </div>
      </section>
    )
  }

  return (
    <div className="adminStack">
      <div className="hero">
        <div className="grow">
          <h1>场景绑定</h1>
          <p className="sub">
            按私聊与群聊分区管理；具体对象优先，其次为按平台默认、全平台默认，最后沿用原生设置。群聊按整群生效。
          </p>
        </div>
        <div className="actions od-row">
          <button type="button" className="btn" onClick={openQuery}>
            <Search />
            查询生效人格
          </button>
        </div>
      </div>

      {renderSection('private')}
      {renderSection('group')}

      {panel && (
        <Modal
          title={modalTitle}
          close={() => {
            if (!busy) setPanel(undefined)
          }}
        >
          {deleting ? (
            <p>
              解绑 {names[persona]} · {scopeName[scope]} {kindName[kind]} {platform} {instance}{' '}
              {targets}，保留人格和进度。
            </p>
          ) : (
            <fieldset className="od-stack g12" disabled={busy} onChange={() => setAnswer(undefined)}>
              {!query ? (
                <>
                  <div className="bindingLockBar">
                    <span className="tag">{kindName[kind]}</span>
                    <span className="tag">{scopeName[scope]}</span>
                    <small className="fine">已按所选分区自动锁定范围与消息类型</small>
                  </div>
                  <Select label="反差人格" value={persona} change={setPersona} options={names} />
                </>
              ) : (
                <Select
                  label="绑定消息类型"
                  value={kind}
                  change={(v) => {
                    setKind(v as ChatKind)
                    setTargets('')
                    setError('')
                  }}
                  options={kindName}
                />
              )}

              {scope !== 'all' && platforms.length > 0 && (
                scope === 'target' && singleInstance ? (
                  <div className="infoBox">
                    平台实例：<b>{platform} / {instance}</b>（已自动选中唯一可用实例）
                  </div>
                ) : scope === 'platform' && singlePlatform ? (
                  <div className="infoBox">
                    平台：<b>{platform}</b>（已自动选中唯一可用平台）
                  </div>
                ) : (
                  <div className="two">
                    {singlePlatform ? (
                      <div className="field">
                        <span>平台</span>
                        <div className="infoBox">{platform}</div>
                      </div>
                    ) : (
                      <Select
                        label="选择平台"
                        value={platform}
                        change={(p) => {
                          setPlatform(p)
                          setInstance(instancesOf(p)[0] || '')
                          setTargets('')
                          setError('')
                        }}
                        options={pl}
                      />
                    )}
                    {scope === 'target' &&
                      (currentInstances.length <= 1 ? (
                        <div className="field">
                          <span>平台实例</span>
                          <div className="infoBox">{instance || '—'}</div>
                        </div>
                      ) : (
                        <Select
                          label="选择实例"
                          value={instance}
                          change={(value) => {
                            setInstance(value)
                            setTargets('')
                            setError('')
                          }}
                          options={instanceOptions(platform)}
                        />
                      ))}
                  </div>
                )
              )}

              {scope === 'target' ? (
                <>
                  {(!id || query) && (
                    <div className="od-stack g8">
                      <span className="fieldLabel">
                        近期活跃{kind === 'group' ? '群聊' : '私聊'}（点击快选）
                      </span>
                      {matchingScenes.length ? (
                        <div className="sceneChips" role="group" aria-label="近期活跃对象">
                          {matchingScenes.map((scene) => {
                            const active = selectedIds.has(scene.target_id)
                            const bound = existingTargetPersona.get(scene.target_id)
                            return (
                              <button
                                key={scene.target_id}
                                type="button"
                                className={'sceneChip' + (active ? ' active' : '')}
                                aria-pressed={active}
                                onClick={() => toggleSceneTarget(scene.target_id)}
                              >
                                <span>{scene.target_id}</span>
                                {bound && <em>已绑·{bound}</em>}
                              </button>
                            )
                          })}
                        </div>
                      ) : (
                        <small className="fine">
                          暂无当前实例下的近期活跃{kind === 'group' ? '群聊' : '私聊'}记录，可直接手动输入 ID。
                        </small>
                      )}
                    </div>
                  )}
                  <label className="field">
                    对象标识（{kind === 'group' ? '群 ID' : '对方用户 ID'}）
                    {query || id ? (
                      <input value={targets} onChange={(e) => setTargets(e.target.value)} />
                    ) : (
                      <textarea
                        value={targets}
                        placeholder="每行一个，支持批量粘贴，自动去重"
                        onChange={(e) => setTargets(e.target.value)}
                      />
                    )}
                  </label>
                </>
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
          <button type="button" className="primary" disabled={busy} onClick={inspect}>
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
            {deleting ? '移除规则' : '绑定至 ' + names[persona]} · {kindName[kind]} ·{' '}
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
