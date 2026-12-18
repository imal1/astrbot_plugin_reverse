import { useEffect, useRef, useState } from 'react'
import { BookOpen, Drama, Network, Settings2, Sprout, ChartNoAxesCombined, Plus, RefreshCw } from 'lucide-react'
import logo from '../../logo.png'
import { request, failure } from './lib/bridge'
import { GrowthPage } from './Growth'
import { SettingsPage } from './Settings'
import { RecordsPage, serviceStatusOf, type RecordsTab } from './Records'
import { ImportDialog } from './Sharing'
import { Editor } from './Editor'
import { Overview } from './Overview'
import { Bindings } from './Bindings'
import { GuideDrawer } from './Guide'
import { Modal, range } from './ui'
import type { Snapshot, Write } from './types'
const pages = [
  ['角色档案', Drama],
  ['对话绑定', Network],
  ['反差养成', Sprout],
  ['养成记录', ChartNoAxesCombined],
  ['全局设置', Settings2],
] as const
const feedback: Record<string, string> = {
  'persona.create': '档案已保存。请到「对话绑定」选择要使用它的私聊或群聊。',
  'persona.update': '档案已更新',
  'persona.import': '档案已导入，尚未绑定对话',
  'persona.duplicate': '已保存为新档案',
  'persona.delete': '档案已删除，相关绑定已解除',
  'memory.history_init_confirm': '已按确认的初始进度创建档案',
  'binding.upsert': '对话已绑定',
  'binding.delete': '已解除这条绑定',
  'growth.update_config': '养成设置已保存',
  'growth.set_stage': '反差档位已更新',
  'growth.reset': '已恢复建档时的进度',
  'settings.update': '全局设置已保存',
  'data.clear_all': '反差数据已清空，设置已还原',
  'fusion.clear': '已清除合成缓存',
  'fusion.rebuild': '合成已结束，结果见「运行检查」',
}
export function App() {
  const [state, setState] = useState<Snapshot>(),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [page, setPage] = useState(0),
    [recordsTab, setRecordsTab] = useState<RecordsTab>('progress'),
    [id, setId] = useState(''),
    [editing, setEditing] = useState(false),
    [dirty, setDirty] = useState(false),
    [guide, setGuide] = useState(false),
    [leave, setLeave] = useState<() => void>(),
    [revision, setRevision] = useState(0)
  const [importing, upload] = useState(false)
  const snapshotRequest = useRef(0),
    lock = useRef(false),
    attempt = useRef({ key: '', id: '' })
  function trackDraft(value: boolean) {
    if (value) snapshotRequest.current++
    setDirty(value)
  }
  async function load() {
    const ticket = ++snapshotRequest.current
    setError('')
    try {
      const result = await request<Snapshot>('snapshot')
      if (ticket !== snapshotRequest.current) return
      setDirty(false)
      setState(result)
      if (state) setNotice('已同步最新内容')
      setRevision((n) => n + 1)
    } catch (e) {
      if (ticket === snapshotRequest.current) setError(failure(e))
    }
  }
  async function syncGrowth(
    personaId: string,
    draftBaseId?: string | null,
    requireBase = draftBaseId === undefined,
  ) {
    const ticket = ++snapshotRequest.current
    const result = await request<Snapshot>('snapshot')
    if (ticket !== snapshotRequest.current) throw new Error('页面已切换，请再同步一次。')
    const persona = result.personas.find((p) => p.id === personaId)
    const baseId = draftBaseId === undefined ? persona?.base_persona_id : draftBaseId
    const needsBase = requireBase || (Boolean(baseId) && baseId !== persona?.base_persona_id)
    if (
      !persona ||
      (needsBase && (!baseId || !result.host_meta.base_personas.some((b) => b.id === baseId)))
    )
      throw new Error('找不到档案或基础人格。草稿已保留，请检查后重试。')
    setId(personaId)
    setState(result)
    setError('')
    return persona
  }
  useEffect(() => {
    void load()
  }, [])
  useEffect(() => {
    if (!notice) return
    const token = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(token)
  }, [notice])
  useEffect(() => {
    if (!dirty) return
    const before = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [dirty])
  const write: Write = async (action, payload) => {
    if (!state || lock.current) throw new Error('上次修改仍在保存，请稍等。')
    const key = JSON.stringify([state.version, action, payload])
    if (key !== attempt.current.key) attempt.current = { key, id: crypto.randomUUID() }
    snapshotRequest.current++
    lock.current = true
    try {
      const result = await request<Snapshot>(action, payload, state.version, attempt.current.id)
      setState(result)
      setNotice(feedback[action] ?? '已保存')
      attempt.current = { key: '', id: '' }
      return result
    } finally {
      lock.current = false
    }
  }
  function guard(run: () => void) {
    if (lock.current) return
    if (dirty) setLeave(() => run)
    else run()
  }
  function go(next: number, selected = id, edit = false, nextRecordsTab?: RecordsTab) {
    snapshotRequest.current++
    setRevision((v) => v + 1)
    setPage(next)
    if (next === 3) setRecordsTab(nextRecordsTab ?? 'progress')
    setId(selected)
    setEditing(edit)
    setDirty(false)
    window.scrollTo(0, 0)
  }
  function open(selected: string) {
    guard(() => go(0, selected, true))
  }
  if (!state)
    return (
      <div className="empty" role="status">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="primary" onClick={load}>重试</button>
          </>
        ) : '正在读取 AstrBot 档案…'}
      </div>
    )
  const selected = state.personas.find((p) => p.id === id)
  const current = selected ?? state.personas[0]
  function saved(next: string) {
    upload(false)
    go(0, next, true)
  }
  const status = serviceStatusOf(state)
  return (
    <>
      <header id="rail">
        <div className="topbar">
          <div className="brand"><img src={logo} alt="" />反差</div>
          <nav aria-label="反差导航">
            {pages.map(([name, Icon], i) => (
              <button key={name} aria-current={page === i ? 'page' : undefined}
                onClick={() => { if (page !== i || editing) guard(() => go(i)) }}>
                <Icon />{name}
              </button>
            ))}
          </nav>
          <div className="tools end od-row">
            <button className="service" title="查看运行状态" onClick={() => guard(() => go(3, id, false, 'diagnostics'))}>
              <i className={'dot ' + (status === '运行正常' ? 'on' : status === '模型待配置' ? 'amber' : status === '需处理' ? 'red' : '')} />
              {status}
            </button>
            <button className="ic" aria-label="刷新" title="刷新" onClick={() => guard(() => void load())}><RefreshCw /></button>
            <button className="ic" aria-label="使用指南" title="使用指南" onClick={() => setGuide(true)}><BookOpen /></button>
          </div>
        </div>
      </header>
      <main className="desk" key={revision}>
        {error && <p className="notice alert mb" role="alert">{error}</p>}
        {!state.settings.enabled && (
          <p className="notice alert mb">反差已暂停，当前使用 AstrBot 原有的人格设置。绑定和养成进度已保留。</p>
        )}
        {page === 0 && (editing ? (
          <>
            <div className="backlist od-row">
              <button className="link" onClick={() => guard(() => go(0))}>返回档案列表</button>
              {state.personas.length > 0 && (
                <select className="auto end" aria-label="切换档案" value={id} onChange={(e) => open(e.target.value)}>
                  {!selected && <option value="">新建档案</option>}
                  {state.personas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
              <button aria-label="新建档案" title="新建档案" className="ic" onClick={() => open('')}><Plus /></button>
            </div>
            <Editor
              key={id} sync={syncGrowth} state={state} persona={selected}
              scope={range(state.bindings, id)} dirty={trackDraft} write={write} saved={saved}
              growth={() => guard(() => go(2, id))} bind={() => guard(() => go(1, id))}
              removed={() => go(0, '')}
            />
          </>
        ) : (
          <Overview state={state} open={open} bind={(value) => go(1, value)} upload={() => upload(true)} />
        ))}
        {page === 1 && (
          <Bindings personas={state.personas} bindings={state.bindings} knownScenes={state.known_scenes}
            platforms={state.host_meta.platforms} enabled={state.settings.enabled} selected={selected?.id}
            createPersona={() => open('')} save={write} />
        )}
        {page === 2 && (
          <div className="adminStack">
            <header className="hero">
              <div className="grow">
                <h1>{pages[2][0]}</h1>
                {current && <p className="sub">{range(state.bindings, current.id)}{state.bindings.some(b => b.persona_id === current.id) && ' · 共享养成进度'}</p>}
              </div>
              {current && (
                <label className="field">选择档案
                  <select value={current.id} onChange={(e) => {
                    const value = e.target.value
                    guard(() => go(2, value))
                  }}>
                    {state.personas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
              )}
            </header>
            {!current ? (
              <section className="card empty">
                <h3>请先创建角色档案</h3>
                <p>在档案里选择 AstrBot 的基础人格，保存后即可设置自动养成。</p>
                <button className="primary" onClick={() => open('')}>新建角色档案</button>
              </section>
            ) : (
              <GrowthPage key={current.id} state={state} persona={current} sync={syncGrowth} write={write}
                dirty={trackDraft} open={open} viewRecords={() => guard(() => go(3, current.id, false, 'progress'))} />
            )}
          </div>
        )}
        {page === 3 && (
          <RecordsPage state={state} persona={current} tab={recordsTab} setTab={setRecordsTab}
            selectPersona={(value) => guard(() => go(3, value, false, recordsTab))} open={open} write={write} />
        )}
        {page === 4 && <SettingsPage state={state} write={write} dirty={trackDraft} cleared={() => go(0, '')} />}
        {importing && <ImportDialog state={state} write={write} close={() => upload(false)} saved={saved} />}
      </main>
      {guide && <GuideDrawer page={page} close={() => setGuide(false)} />}
      {leave && (
        <Modal title="要放弃这次修改吗？" label="放弃修改" danger close={() => setLeave(undefined)}
          confirm={async () => { setLeave(undefined); leave() }}>
          离开后，未保存的内容会丢失。选「取消」继续编辑。
        </Modal>
      )}
      {notice && <div className="toast" role="status">{notice}</div>}
    </>
  )
}
