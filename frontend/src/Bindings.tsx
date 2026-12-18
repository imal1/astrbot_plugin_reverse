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
  createPersona?: () => void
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
  createPersona,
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
    let defaultPlatform = sectionFilter[chatType] || platforms[0]?.platform || ''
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
      setError('请先在 AstrBot 接入机器人，再回来刷新。')
      return
    }
    if (panel !== 'delete' && scope === 'target' && !instance) {
      setError('请选择接收消息的机器人。')
      return
    }
    if (!deleting && scope === 'target') {
      if (!ids.length) return setError(`请填写${kind === 'private' ? '用户' : '群'} ID。`)
      if (ids.some(s => count(s) > 64)) return setError('每个 ID 最多 64 个字符，请检查是否多粘了内容。')
      const duplicate = ids.find(target => existingTargetPersona.has(target))
      if (!query && duplicate) return setError(`${duplicate} 已绑定「${existingTargetPersona.get(duplicate)}」。请移除这个 ID，或返回列表修改原绑定。`)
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
          b.id !== id &&
          b.chat_type === kind &&
          b.platform === platform &&
          b.platform_instance_id === instance &&
          b.target_id,
      )
      .map((b) => [b.target_id as string, names[b.persona_id] || b.persona_id]),
  )

  const modalTitle = query
    ? '查看当前角色'
    : deleting
      ? '解除这条绑定？'
      : id
        ? `修改${kindName[kind]}绑定`
        : scope === 'all'
          ? `设置所有平台的${kindName[kind]}默认角色`
          : scope === 'platform'
            ? `设置本平台的${kindName[kind]}默认角色`
            : `给${kindName[kind]}选角色`

  function renderSection(chatType: ChatKind) {
    const title = chatType === 'private' ? '私聊绑定' : '群聊绑定'
    const unit = chatType === 'private' ? '私聊' : '群聊'
    const targetNoun = chatType === 'private' ? '私聊绑定' : '群聊'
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
            {!!allTargets.length && <small>{allTargets.length} {chatType === 'private' ? '位' : '个群'}</small>}
          </div>
          <button
            type="button"
            className="primary"
            disabled={!personas.length}
            onClick={() => openCreate(chatType, 'target')}
          >
            <Plus />
            给{unit}选角色
          </button>
        </div>

        <details className="bindingFallback">
          <summary>默认角色 <small>{allRule || platformRules.length ? `${platformRules.length + Number(!!allRule)} 条默认规则` : '沿用 AstrBot'}</small></summary>
          <div className="fallbackRow">
            <div className="fallbackInfo">
              <b>所有平台的默认角色</b>
              <span className="fine">
                {allRule
                  ? `${names[allRule.persona_id] || allRule.persona_id}${allRule.label ? ` · ${allRule.label}` : ''}`
                  : '沿用 AstrBot 设置'}
              </span>
            </div>
            <div className="od-cluster">
              {allRule ? (
                <>
                  <button type="button" className="link" onClick={() => openEdit(allRule)}>
                    修改
                  </button>
                  <button type="button" className="quiet red" onClick={() => openDelete(allRule)}>
                    解除
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn compactBtn"
                  disabled={!personas.length}
                  onClick={() => openCreate(chatType, 'all')}
                >
                  设置默认角色
                </button>
              )}
            </div>
          </div>

          <div className="fallbackRow">
            <div className="fallbackInfo">
              <b>各平台的默认角色</b>
              {platformRules.length ? (
                <div className="platformRuleList">
                  {platformRules.map((rule) => (
                    <span className="platformRuleChip" key={rule.id}>
                      <span>
                        {rule.platform} → {names[rule.persona_id] || rule.persona_id}
                      </span>
                      <button type="button" className="link" onClick={() => openEdit(rule)}>
                        修改
                      </button>
                      <button type="button" className="quiet red" onClick={() => openDelete(rule)}>
                        解除
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <span className="fine">可以为指定平台单独设置默认角色。</span>
              )}
            </div>
            <button
              type="button"
              className="btn compactBtn"
              disabled={!personas.length || uniquePlatforms.every(p => platformRules.some(rule => rule.platform === p))}
              onClick={() => openCreate(chatType, 'platform')}
            >
              添加平台设置
            </button>
          </div>
        </details>

        {uniquePlatforms.length > 1 && allTargets.length > 0 && (
          <div className="pad bindingToolbar">
            <Select
              label="筛选平台"
              value={filterPlatform}
              change={(value) => setSectionFilter({ ...sectionFilter, [chatType]: value })}
              options={pl}
              all="所有平台"
            />
            {filterPlatform && (
              <button
                type="button"
                className="quiet"
                onClick={() => setSectionFilter({ ...sectionFilter, [chatType]: '' })}
              >
                查看所有平台
              </button>
            )}
          </div>
        )}

        <div className="rows rulesGrid">
          {!!targetRows.length && <div className="dataGrid tableHead">
            {['平台与机器人', targetNoun, '当前角色', '解除后的角色', '管理'].map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>}
          {targetRows.map((r) => (
            <div className="dataGrid" key={r.id}>
              <Cell label="平台与机器人">
                {[r.platform, r.platform_instance_id].filter(Boolean).join(' / ') || '—'}
              </Cell>
              <Cell label={targetNoun}>
                {r.label ? `${r.label} (${r.target_id})` : r.target_id}
              </Cell>
              <Cell label="当前角色">{names[r.persona_id]}</Cell>
              <Cell label="解除后的角色"><small>{enabled ? r.unbind_fallback : 'AstrBot 默认设置（反差已暂停）'}</small></Cell>
              <div className="od-cluster">
                <button type="button" className="link" onClick={() => openEdit(r)}>
                  修改
                </button>
                <button type="button" className="quiet red" onClick={() => openDelete(r)}>
                  解除
                </button>
              </div>
            </div>
          ))}
          {!targetRows.length && (
            <div className="empty">
              {!personas.length
                ? '请先在「角色档案」里新建档案。'
                : allTargets.length
                  ? '这个平台暂时没有符合条件的对话。'
                  : `还没有单独绑定的${unit}。`}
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
          <h1>对话绑定</h1>
          <p className="sub">
            {selected && names[selected] ? `已为你选好「${names[selected]}」。` : '私聊可以分别设置角色，群聊中所有成员共用同一个角色。'}系统优先使用单独绑定的角色，其次是当前平台的默认角色，最后是所有平台的默认角色。
          </p>
        </div>
        <div className="actions od-row">
          <button type="button" className="btn" onClick={openQuery}>
            <Search />
            查看当前角色
          </button>
        </div>
      </div>

      {!personas.length && createPersona ? (
        <section className="card empty">
          <h3>还没有可绑定的角色</h3>
          <p>新建或导入角色档案后，就能为私聊和群聊指定角色。</p>
          <button className="primary" onClick={createPersona}>新建角色档案</button>
        </section>
      ) : <>{renderSection('private')}{renderSection('group')}</>}

      {panel && (
        <Modal
          title={modalTitle}
          close={() => {
            if (!busy) setPanel(undefined)
          }}
        >
          {deleting ? (
            <p>
              解除 {names[persona]} · {scopeName[scope]} {kindName[kind]} {platform} {instance}{' '}
              {targets}。只解除这条绑定，档案和养成进度都会保留。
            </p>
          ) : (
            <fieldset className="od-stack g16" disabled={busy} onChange={() => {setAnswer(undefined); setError('')}}>
              {!query ? (
                <Select label="角色档案" value={persona} change={setPersona} options={names} />
              ) : (
                <Select
                  label="对话类型"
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
                    <small>收消息的机器人</small> <b>{platform} / {instance}</b>
                  </div>
                ) : scope === 'platform' && singlePlatform ? (
                  <div className="infoBox">
                    <small>消息平台</small> <b>{platform}</b>
                  </div>
                ) : (
                  <div className="two">
                    {singlePlatform ? (
                      <div className="field">
                        <span>消息平台</span>
                        <div className="infoBox">{platform}</div>
                      </div>
                    ) : (
                      <Select
                        label="选择消息平台"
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
                          <span>收消息的机器人</span>
                          <div className="infoBox">{instance || '—'}</div>
                        </div>
                      ) : (
                        <Select
                          label="选择机器人"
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
                  {(!id || query) && matchingScenes.length > 0 && (
                    <div className="od-stack g8">
                      <span className="fieldLabel">从最近的{kindName[kind]}里选</span>
                        <div className="sceneChips" role="group" aria-label="最近的对话">
                          {matchingScenes.map((scene) => {
                            const active = selectedIds.has(scene.target_id)
                            const bound = existingTargetPersona.get(scene.target_id)
                            return (
                              <button
                                key={scene.target_id}
                                type="button"
                                className={'sceneChip' + (active ? ' active' : '')}
                                aria-pressed={active}
                                disabled={!query && !!bound && !active}
                                onClick={() => toggleSceneTarget(scene.target_id)}
                              >
                                <span>{scene.target_id}</span>
                                {bound && <em>已绑定「{bound}」</em>}
                              </button>
                            )
                          })}
                        </div>
                    </div>
                  )}
                  <label className="field">
                    {kind === 'group' ? '群聊 ID' : '对方的用户 ID'}
                    {query || id ? (
                      <input value={targets} onChange={(e) => setTargets(e.target.value)} />
                    ) : (
                      <textarea value={targets} placeholder="每行一个 ID。重复填写只绑定一次。" onChange={(e) => setTargets(e.target.value)} />
                    )}
                  </label>
                  {!query && !id && !!selectedIds.size && <div className="miniRow">
                    <small role="status">已选 {selectedIds.size} {kind === 'group' ? '个群' : '位'}</small>
                    <button className="link" onClick={() => {setTargets('');setError('')}}>清空选择</button>
                  </div>}
                </>
              ) : (
                <div className="notice">
                  现有和新开的{kind === 'group' ? '群聊' : '私聊'}都会用这个角色。单独绑定的对话不受影响。
                </div>
              )}

              {!query && (
                <label className="field">
                  备注（选填）
                  <input value={label} onChange={(e) => setLabel(e.target.value)} />
                </label>
              )}
              {!platforms.length && scope !== 'all' && (
                <p className="err">请先在 AstrBot 接入机器人，再回来刷新。</p>
              )}
            </fieldset>
          )}

          {answer && (
            <div className="infoBox">
              <b>当前角色 · {names[answer.persona_id || ''] || scopeName.native}</b>
              {answer.layers.map((r, i) => (
                <p key={r.scope}>
                  {i + 1}. {scopeName[r.scope]} ·{' '}
                  {names[r.persona_id ?? ''] || (r.scope === 'native' ? 'AstrBot 原人格' : '未设置')}{' '}
                  {r.scope === (enabled ? first : 'native')
                    ? '（生效中）'
                    : r.binding_id || r.scope === 'native'
                      ? '（未生效）'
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
            {busy ? '查询中…' : query ? '查询' : '预览变更'}
          </button>
        </Modal>
      )}

      {plan && (
        <Modal
          title="确认受影响的对话"
          danger={deleting}
          label={deleting ? '解除绑定' : '确认绑定'}
          close={() => setPlan(undefined)}
          confirm={async () => {
            await save(plan.change.action, { ...plan.change.payload, impact_id: plan.impact.impact_id })
            setPlan(undefined)
            setPanel(undefined)
          }}
        >
          <p>
            {deleting ? '解除规则' : '改用 ' + names[persona]} · {kindName[kind]} ·{' '}
            {scope === 'target'
              ? platform + ' / ' + instance
              : scope === 'platform'
                ? platform + ' 下的所有机器人'
                : '全部平台'}
            ，{enabled ? '从下一条消息起生效' : '反差已暂停，重新开启后生效'}。
          </p>
          <ImpactList impact={plan.impact} personas={personas} />
        </Modal>
      )}
    </div>
  )
}
