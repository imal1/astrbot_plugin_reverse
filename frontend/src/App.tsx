import { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  ChevronRight,
  Drama,
  Menu,
  Network,
  Settings2,
  Sprout,
  ChartNoAxesCombined,
  Plus,
  X,
  RefreshCw,
} from 'lucide-react'
import logo from '../../logo.png'
import { request, failure } from './lib/bridge'
import { GrowthPage } from './Growth'
import { SettingsPage } from './Settings'
import { RecordsPage, type RecordsTab } from './Records'
import { ImportDialog } from './Sharing'
import { Editor } from './Editor'
import { Overview, unhealthy } from './Overview'
import { Bindings } from './Bindings'
import { GuideDrawer } from './Guide'
import { Modal, range } from './ui'
import type { Snapshot, Write } from './types'
const pages = [
  ['反差人格', Drama],
  ['场景绑定', Network],
  ['养成配置', Sprout],
  ['运行记录', ChartNoAxesCombined],
  ['插件设置', Settings2],
] as const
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
    [drawer, setDrawer] = useState(false),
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
    if (ticket !== snapshotRequest.current) throw new Error('页面已变化，请重新同步。')
    const persona = result.personas.find((p) => p.id === personaId)
    const baseId = draftBaseId === undefined ? persona?.base_persona_id : draftBaseId
    const needsBase = requireBase || (Boolean(baseId) && baseId !== persona?.base_persona_id)
    if (
      !persona ||
      (needsBase && (!baseId || !result.host_meta.base_personas.some((b) => b.id === baseId)))
    )
      throw new Error('人格或基础人格已不可用。草稿已保留，请核对后再试。')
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
    const token = setTimeout(() => setNotice(''), 3500)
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
    if (!state || lock.current) throw new Error('正在保存，请稍候。')
    const key = JSON.stringify([state.version, action, payload])
    if (key !== attempt.current.key) attempt.current = { key, id: crypto.randomUUID() }
    snapshotRequest.current++
    lock.current = true
    try {
      const result = await request<Snapshot>(action, payload, state.version, attempt.current.id)
      setState(result)
      setNotice('操作已成功保存')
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
    setDrawer(false)
    setDirty(false)
    setNotice('')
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
            <button className="primary" onClick={load}>
              重试
            </button>
          </>
        ) : (
          '正在连接 AstrBot…'
        )}
      </div>
    )
  const selected = state.personas.find((p) => p.id === id)
  const current = selected ?? state.personas[0]
  function saved(next: string) {
    upload(false)
    setEditing(true)
    setId(next)
    setDirty(false)
    setRevision((v) => v + 1)
    window.scrollTo(0, 0)
  }
  const status = !state.settings.enabled
    ? '插件已停用'
    : state.diagnostics.some((d) => d.status === 'error') || state.personas.some(unhealthy)
      ? '运行异常'
      : '服务正常'
  const navigation = (
    <>
      <div className="brand">
        <img src={logo} alt="" />
        <b>
          反差<em>Reverse</em>
        </b>
        <button className="mobile ic" aria-label="关闭导航" onClick={() => setDrawer(false)}>
          <X />
        </button>
      </div>
      <nav>
        {pages.map(([name, Icon], i) => (
          <button className={page === i ? 'active' : ''} key={name} onClick={() => guard(() => go(i))}>
            <Icon />
            {name}
          </button>
        ))}
      </nav>
      <div className="listhead od-row">
        人格快捷切换
        <button aria-label="新建人格" className="ic end" onClick={() => open('')}>
          <Plus />
        </button>
      </div>
      <div className="personas">
        {state.personas.map((p) => (
          <button className={id === p.id ? 'current' : ''} key={p.id} onClick={() => open(p.id)}>
            <span className="avatar">{[...p.name][0]}</span>
            <span className="od-truncate">{p.name}</span>
          </button>
        ))}
      </div>
      <div className="railfoot">
        <svg className="wave" viewBox="0 0 230 50" aria-hidden="true">
          <path d="M0 22 Q60 0 124 28 T230 14V50H0" fill="#eef4ff" />
          <path d="M0 32 Q64 54 134 26 T230 33V50H0" fill="#f8fbff" />
        </svg>
        <button className="service" onClick={() => guard(() => go(3, id, false, 'diagnostics'))}>
          <i className={'dot ' + (status === '服务正常' ? 'on' : 'red')} />
          {status}
          <ChevronRight className="end" />
        </button>
      </div>
    </>
  )
  return (
    <div className={drawer ? 'drawer' : ''}>
      <aside id="rail">{navigation}</aside>
      {drawer && <div id="mask" onClick={() => setDrawer(false)} />}
      <main className="main" inert={drawer}>
        <header className="head od-row">
          <button className="ic mobile" aria-label="打开导航" onClick={() => setDrawer(true)}>
            <Menu />
          </button>
          <div className="crumb od-row grow">
            <span>反差</span>
            <ChevronRight />
            <button className="link" onClick={() => guard(() => go(page))}>
              {pages[page][0]}
            </button>
            {editing && (
              <>
                <ChevronRight />
                <span className="od-truncate">{selected?.name || '新建'}</span>
              </>
            )}
          </div>
          <button className="quiet" aria-label="使用指南" onClick={() => setGuide(true)}>
            <BookOpen />
            <span className="guideLabel">使用指南</span>
          </button>
          <button className="ic" aria-label="刷新数据" onClick={() => guard(() => void load())}>
            <RefreshCw />
          </button>
          <span className="sep" />
          <span className="user">管</span>
          <span className="admin">管理员</span>
        </header>
        <div className="desk" key={revision}>
          {error && (
            <p className="notice alert mb" role="alert">
              {error}
            </p>
          )}
          {!state.settings.enabled && (
            <p className="notice alert mb">插件已停用，保留原配置，当前使用 AstrBot 原生人格。</p>
          )}
          {page === 0 &&
            (editing ? (
              <Editor
                key={id}
                sync={syncGrowth}
                state={state}
                persona={selected}
                scope={range(state.bindings, id)}
                back={() => guard(() => go(0))}
                dirty={trackDraft}
                write={write}
                saved={saved}
                growth={() => guard(() => go(2, id))}
                removed={() => go(0, '')}
              />
            ) : (
              <Overview state={state} open={open} upload={() => upload(true)} />
            ))}
          {page === 1 && (
            <Bindings
              personas={state.personas}
              bindings={state.bindings}
              knownScenes={state.known_scenes}
              platforms={state.host_meta.platforms}
              enabled={state.settings.enabled}
              selected={selected?.id}
              save={write}
            />
          )}
          {page === 2 && (
            <div className="adminStack">
              <header className="hero">
                <div className="grow">
                  <h1>{pages[2][0]}</h1>
                  <p className="sub">
                    {current ? range(state.bindings, current.id) : '还没有反差人格'} ·
                    每份人格共享一组进度
                  </p>
                </div>
                {current && (
                  <label className="field">
                    反差人格
                    <select
                      value={current.id}
                      onChange={(e) => {
                        const value = e.target.value
                        guard(() => go(2, value))
                      }}
                    >
                      {state.personas.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </header>
              {!current ? (
                <section className="card empty">
                  <button className="primary" onClick={() => open('')}>
                    新建反差人格
                  </button>
                </section>
              ) : (
                <GrowthPage
                  key={current.id}
                  state={state}
                  persona={current}
                  sync={syncGrowth}
                  write={write}
                  dirty={trackDraft}
                  open={open}
                  viewRecords={() => guard(() => go(3, current.id, false, 'progress'))}
                />
              )}
            </div>
          )}
          {page === 3 && (
            <RecordsPage
              state={state}
              persona={current}
              tab={recordsTab}
              setTab={setRecordsTab}
              selectPersona={(value) => guard(() => go(3, value, false, recordsTab))}
              open={open}
              write={write}
            />
          )}
          {page === 4 && (
            <SettingsPage state={state} write={write} dirty={trackDraft} cleared={() => go(0, '')} />
          )}
          {importing && (
            <ImportDialog state={state} write={write} close={() => upload(false)} saved={saved} />
          )}
        </div>
      </main>
      {guide && <GuideDrawer page={page} close={() => setGuide(false)} />}
      {leave && (
        <Modal
          title="离开未保存的草稿？"
          label="放弃更改"
          danger
          close={() => setLeave(undefined)}
          confirm={async () => {
            setLeave(undefined)
            leave()
          }}
        >
          离开会丢失本页尚未保存的修改。取消可继续编辑。
        </Modal>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
