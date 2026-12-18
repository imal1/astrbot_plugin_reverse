import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Draft, Base, Stage, Persona, Write } from './types'
import { count, Modal, percent } from './ui'
export const stages = {
  subtle: ['偷偷想过', 10, '偶尔说漏一句', '想过。就那么一下。'],
  emerging: ['试探口风', 30, '碰到在意的话题，忍不住多问一句', '要是我真去了，你会吃醋吗？'],
  half_hidden: ['半真半假', 50, '说了真心话，又找个借口圆回来', '下回还穿这件吧。我说的是戏里。'],
  revealing: ['坦白心动', 70, '还会害羞，已经肯说实话了', '他进门的时候，我是真有点心动。'],
  unmasked: ['盼着下次', 90, '不用人问，自己就会再提起', '留着吧。我还盼着下次呢。'],
  full: ['换我来约', 100, '由自己开口，只用反差正文', '你在家削苹果。皮削长点儿，今晚我要讲的可多了。'],
} as const
const keys = Object.keys(stages) as Stage[]
export function stageOf(x: number) {
  return keys[Math.floor(x / 20)]
}
export const sources = { fusion: '融合正文', cache: '有效缓存', reverse: '反差原文' }
const status = {
  not_needed: '无需融合',
  ready: '已就绪',
  refreshing: '待刷新',
  failed: '融合失败',
  degraded: '临时降级',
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
  return (
    <div className="od-stack g8">
      <div className="od-row wrap">
        <b>正式正文</b>
        <span className={'tag ' + (c.last_error ? 'amber' : '')}>
          {status[c.status]} · {sources[c.source]}
        </span>
        {c.fused_x != null && <small>生成时 {percent(c.fused_x)}</small>}
      </div>
      {c.last_error && <span className="err">{c.last_error.message}</span>}
      {write && p.base_persona_id && (
        <div className="od-row wrap">
          <button className="link" onClick={() => select('fusion.rebuild')}>
            重新融合
          </button>
          <button className="quiet" onClick={() => select('fusion.clear')}>
            清除缓存
          </button>
        </div>
      )}
      {action && (
        <Modal
          title={action === 'fusion.clear' ? '清除正式缓存？' : '重新融合正式正文？'}
          close={() => select('')}
          confirm={async () => {
            await write!(action, { persona_id: p.id })
            select('')
          }}
        >
          仅处理「{p.name}」已保存的配置，不改变进度或绑定。清除后无可用缓存时暂用反差原文。
        </Modal>
      )}
    </div>
  )
}
export function pairCount(d: Draft) {
  return d.examples.reduce((n, p) => n + count(p.user.trim()) + count(p.assistant.trim()), 0)
}
export const modes = {
  follow_persona: '跟随人格',
  independent_stage: '独立档位',
  base_only: '仅基础示例',
  reverse_only: '仅反差示例',
  disabled: '禁用对话示例',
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
        <h2>人格融合</h2>
      </div>
      <div className="editorbody">
        <div className="field">
          <label htmlFor="base">
            基础人格 <small>只读引用</small>
          </label>
          <select
            id="base"
            value={d.base_persona_id ?? ''}
            onChange={(e) => {
              if (!e.target.value) setStage()
              change({ base_persona_id: e.target.value || null })
            }}
          >
            <option value="">独立使用这份人格</option>
            {!base && d.base_persona_id && (
              <option value={d.base_persona_id}>引用失效，请重新选择</option>
            )}
            {bases.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {!d.base_persona_id && <small>想让角色慢慢改变，可以选一份 AstrBot 人格作为起点。</small>}
        </div>
        {d.base_persona_id ? (
          <>
            {base ? (
              <details>
                <summary>查看基础原文与 {base.examples.length} 对示例</summary>
                <div className="raw">
                  {base.body}
                  {base.examples.map((pair, i) => (
                    <p key={i}>
                      用户　{pair.user}
                      <br />
                      助手　{pair.assistant}
                    </p>
                  ))}
                </div>
              </details>
            ) : (
              <span className="err">基础人格不可用，暂用反差原文。</span>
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
                    {p ? '保留当前' : '默认'} · {stages[stageOf(x)][0]} · {percent(x)}
                  </option>
                  <StageOptions persona={p} />
                </select>
                <small>{p && stage ? '保存后习惯值也会调到这个档位，近期变化归零。' : !p ? '想看她慢慢改变，先选 10%。默认 100% 会直接使用反差正文。' : '不换档就会保留当前进度。'}</small>
              </div>
            )}
            {p?.base_persona_id && <details><summary>已保存的融合结果</summary><Cache persona={p} write={write} /></details>}
            <div className="field">
              <label htmlFor="mode">示例来源</label>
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
                  aria-label="示例档位"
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
            <label htmlFor="mode">示例来源</label>
            <select
              id="mode"
              value={d.example_mode === 'disabled' ? 'disabled' : 'follow_persona'}
              onChange={(e) => change({ example_mode: e.target.value as Draft['example_mode'] })}
            >
              <option value="follow_persona">使用自身示例</option>
              <option value="disabled">{modes.disabled}</option>
            </select>
            {p?.base_persona_id && <small className="pending">取消基础人格后会暂停养成，已有进度保留。</small>}
          </div>
        )}
        {d.example_mode === 'disabled' && (
          <small>已禁用对话示例。保留已填写的问答，预览和正式对话均不使用。</small>
        )}
        <div className="od-row wrap">
          <b>反差对话示例</b>
          <small>{pairCount(d)}/2000</small>
          <button
            className="quiet end"
            onClick={() => change({ examples: [...d.examples, { user: '', assistant: '' }] })}
          >
            <Plus />
            添加问答
          </button>
        </div>
        <small>写一两句角色常说的话，帮它把握语气。正文里的台词不受这里的设置影响。</small>
        {d.examples.map((pair, i) => (
          <div className="field example" key={i}>
            <button
              className="link end"
              onClick={() => change({ examples: d.examples.filter((_, j) => j !== i) })}
            >
              <Trash2 />
              移除第 {i + 1} 对
            </button>
            {(['user', 'assistant'] as const).map((key) => (
              <textarea
                key={key}
                aria-label={(key === 'user' ? '用户 ' : '助手 ') + (i + 1)}
                placeholder={key === 'user' ? '对方说了什么？比如，两张票，那我坐哪儿？' : '她怎么接话？比如，你在家削苹果。'}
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
