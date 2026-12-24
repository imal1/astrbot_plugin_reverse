import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Draft, Base, Stage, Persona, Write } from './types'
import { count, Modal, percent } from './ui'
export const stages = {
  subtle: ['微弱反差', 10, '以基础人格为主', '保留基础人格的说话方式，偶尔表现出反差设定中的特点。'],
  emerging: ['较弱反差', 30, '特定话题下有变化', '大部分时候沿用基础人格，聊到相关话题时，反差设定的特点更明显。'],
  half_hidden: ['中等反差', 50, '两种设定兼顾', '基础人格和反差设定共同影响角色的语气和行为。'],
  revealing: ['较强反差', 70, '以反差设定为主', '优先使用反差设定，保留基础人格中不冲突的习惯。'],
  unmasked: ['强烈反差', 90, '很少保留原有特征', '主要按反差设定回复，严格遵守其中的格式和限制，极少表现出基础人格的特点。'],
  full: ['完全反差', 100, '只用反差设定', '不再合成基础人格的正文。固定设定和对话示例的选择仍然有效。'],
} as const
const keys = Object.keys(stages) as Stage[]
export function stageOf(x: number) {
  return keys[Math.floor(x / 20)]
}
export const sources = { fusion: '本次合成', cache: '上次合成', reverse: '反差设定' }
const status = {
  not_needed: '直接用原文',
  ready: '合成完成',
  refreshing: '更新中',
  failed: '合成失败',
  degraded: '暂用上次合成的内容',
}
export function StageOptions({ persona }: { persona?: Persona }) {
  return (
    <>
      {keys.map((k) => (
        <option value={k} key={k} disabled={!!persona && (stages[k][1] < persona.growth.min_degree || stages[k][1] > persona.growth.max_degree)}>
          {stages[k][1]}% · {stages[k][0]} · {stages[k][2]}
        </option>
      ))}
    </>
  )
}
export function Cache({ persona: p, write }: { persona: Persona; write?: Write }) {
  const [action, select] = useState('')
  const c = p.fusion_cache
  const stopped = p.model_id && c.last_error && c.last_error.code !== 'missing_base'
  return (
    <div className="od-stack g8">
      <div className="od-row wrap">
        <b>当前聊天设定</b>
        <span className={'tag ' + (c.last_error ? 'amber' : '')}>
          {stopped ? '专用模型不可用' : status[c.status] + ' · ' + sources[c.source]}
        </span>
        {c.fused_x != null && <small>上次合成时的反差 {percent(c.fused_x)}</small>}
      </div>
      {c.last_error && <span className="err">{c.last_error.message}</span>}
      {write && p.base_persona_id && (
        <div className="od-row wrap">
          <button className="link" onClick={() => select('fusion.rebuild')}>
            重新合成
          </button>
          <button className="quiet" onClick={() => select('fusion.clear')}>
            清除缓存
          </button>
        </div>
      )}
      {action && (
        <Modal
          title={action === 'fusion.clear' ? '清除这份档案的合成缓存？' : '重新合成这份聊天设定？'}
          close={() => select('')}
          confirm={async () => {
            await write!(action, { persona_id: p.id })
            select('')
          }}
        >
          只处理「{p.name}」的聊天设定。原文、绑定和进度不变。
          {p.model_id ? '专用模型合成失败时会暂停回复。' : '合成失败且没有缓存时，暂用反差设定。'}
        </Modal>
      )}
    </div>
  )
}
export function pairCount(d: Draft) {
  return d.examples.reduce((n, p) => n + count(p.user.trim()) + count(p.assistant.trim()), 0)
}
export const modes = {
  follow_persona: '跟随当前反差值',
  independent_stage: '单独选择档位',
  base_only: '仅用基础人格示例',
  reverse_only: '仅用反差设定示例',
  disabled: '不使用对话示例',
}
export function Fusion({
  draft: d,
  change,
  bases,
  persona: p,
  stage,
  setStage,
  write,
  history,
}: {
  history?: boolean
  draft: Draft
  change: (v: Partial<Draft>) => void
  bases: Base[]
  persona?: Persona
  stage?: Stage
  setStage: (v?: Stage) => void
  write?: Write
}) {
  const base = bases.find((b) => b.id === d.base_persona_id),
    x = p?.growth.x ?? 100
  return (
    <section className="card">
      <div className="bar">
        <h2>人格与反差程度</h2>
      </div>
      <div className="editorbody">
        <div className="field">
          <label htmlFor="base">
            基础人格 <small>来自 AstrBot，只读</small>
          </label>
          <select
            id="base"
            value={d.base_persona_id ?? ''}
            onChange={(e) => {
              if (!e.target.value) setStage()
              change({ base_persona_id: e.target.value || null })
            }}
          >
            <option value="">不使用基础人格</option>
            {!base && d.base_persona_id && (
              <option value={d.base_persona_id}>基础人格已失效，请重新选择</option>
            )}
            {bases.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {!d.base_persona_id && <small>不选时，直接使用反差设定。选择基础人格后，可以调整反差程度或开启自动养成。</small>}
        </div>
        {d.base_persona_id ? (
          <>
            {base ? (
              <details>
                <summary>查看基础人格和 {base.examples.length} 组对话示例</summary>
                <div className="raw">
                  {base.body}
                  {base.examples.map((pair, i) => (
                    <p key={i}>
                      对方　{pair.user}
                      <br />
                      角色　{pair.assistant}
                    </p>
                  ))}
                </div>
              </details>
            ) : (
              <span className="err">基础人格不可用，暂用反差设定。</span>
            )}
            {!history && (
              <div className="field">
                <label htmlFor="stage">反差档位</label>
                <select
                  id="stage"
                  value={stage || ''}
                  onChange={(e) => setStage((e.target.value || undefined) as Stage | undefined)}
                >
                  <option value="">
                    {p ? '沿用当前进度' : '初始档位'} · {stages[stageOf(x)][0]} · {percent(x)}
                  </option>
                  <StageOptions persona={p} />
                </select>
                <small>{p && stage ? '换档会同步调整习惯值，并将近期趋势归零。' : !p ? '数值越高，反差设定的影响越大。默认 100%，只使用反差设定的正文。' : '只修改文字不会改变养成进度。'}</small>
              </div>
            )}
            {p?.base_persona_id && <details><summary>正式聊天用的设定</summary><Cache persona={p} write={write} /></details>}
            <div className="field">
              <label htmlFor="mode">对话示例来源</label>
              <select
                id="mode"
                value={d.example_mode}
                onChange={(e) => change({ example_mode: e.target.value as Draft['example_mode'] })}
              >
                {Object.entries(modes).map(([v, name]) => (
                  <option key={v} value={v}>
                    {name}
                  </option>
                ))}
              </select>
              {d.example_mode === 'independent_stage' && (
                <select
                  aria-label="示例反差档位"
                  value={d.example_stage}
                  onChange={(e) => change({ example_stage: e.target.value as Stage })}
                >
                  <StageOptions />
                </select>
              )}
            </div>
          </>
        ) : (
          <div className="field">
            <label htmlFor="mode">对话示例来源</label>
            <select
              id="mode"
              value={d.example_mode === 'disabled' ? 'disabled' : 'follow_persona'}
              onChange={(e) => change({ example_mode: e.target.value as Draft['example_mode'] })}
            >
              <option value="follow_persona">仅用本档案示例</option>
              <option value="disabled">{modes.disabled}</option>
            </select>
            {p?.base_persona_id && <small className="pending">移除基础人格会关闭自动养成。已有进度会保留。</small>}
          </div>
        )}
        {d.example_mode === 'disabled' && (
          <small>对话示例已停用。下方的问答会保留，试聊和正式聊天都不会引用。</small>
        )}
        <div className="od-row wrap">
          <b>反差设定的对话示例</b>
          <small>{pairCount(d)}/2000</small>
          <button
            className="quiet end"
            onClick={() => change({ examples: [...d.examples, { user: '', assistant: '' }] })}
          >
            <Plus />
            添加对话示例
          </button>
        </div>
        <small>用一组问答示范角色的回复方式。写进正文的对话不受示例设置影响。</small>
        {d.examples.map((pair, i) => (
          <div className="field example" key={i}>
            <button
              className="link end"
              onClick={() => change({ examples: d.examples.filter((_, j) => j !== i) })}
            >
              <Trash2 />
              删除第 {i + 1} 组
            </button>
            {(['user', 'assistant'] as const).map((key) => (
              <textarea
                key={key}
                aria-label={(key === 'user' ? '对方 ' : '角色 ') + (i + 1)}
                placeholder={key === 'user' ? '输入对方的消息' : '输入角色的示范回复'}
                id={key + i}
                value={pair[key]}
                onChange={(e) =>
                  change({
                    examples: d.examples.map((a, j) => (i === j ? { ...a, [key]: e.target.value } : a)),
                  })
                }
              />
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}
