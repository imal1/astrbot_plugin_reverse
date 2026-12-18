import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Draft, Base, Stage, Persona, Write } from './types'
import { count, Modal, percent } from './ui'
export const stages = {
  subtle: ['偷偷想过', 10, '嘴上说不合适，心里闪过一回', '想过。就一次。你别问是哪天。'],
  emerging: ['试探口风', 30, '绕个弯，先听听对方怎么说', '你昨晚说的约会，真要我去？'],
  half_hidden: ['半真半假', 50, '借玩笑说出一半真心话', '下次还坐他旁边吧。哎，我说的是座位好。'],
  revealing: ['坦白心动', 70, '还有些难为情，话却不再收回去', '他问能不能亲我。我说可以。'],
  unmasked: ['盼着下次', 90, '约会还没散，已经开始惦记下一回', '回来的路上，我一直在想，他下次还会不会问。'],
  full: ['换我来约', 100, '主动安排，不再混入原人格正文', '这回换我来约。明早你煎蛋，我慢慢讲。'],
} as const
const keys = Object.keys(stages) as Stage[]
export function stageOf(x: number) {
  return keys[Math.floor(x / 20)]
}
export const sources = { fusion: '合成后的设定', cache: '上次合成的设定', reverse: '私下的模样' }
const status = {
  not_needed: '直接用原文',
  ready: '已合成',
  refreshing: '正在更新',
  failed: '没能合成设定',
  degraded: '暂用上次结果',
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
        <b>聊天时用的设定</b>
        <span className={'tag ' + (c.last_error ? 'amber' : '')}>
          {status[c.status]} · {sources[c.source]}
        </span>
        {c.fused_x != null && <small>合成时的反差 {percent(c.fused_x)}</small>}
      </div>
      {c.last_error && <span className="err">{c.last_error.message}</span>}
      {write && p.base_persona_id && (
        <div className="od-row wrap">
          <button className="link" onClick={() => select('fusion.rebuild')}>
            重新合成
          </button>
          <button className="quiet" onClick={() => select('fusion.clear')}>
            清掉缓存
          </button>
        </div>
      )}
      {action && (
        <Modal
          title={action === 'fusion.clear' ? '清掉这份合成缓存？' : '重新合成聊天设定？'}
          close={() => select('')}
          confirm={async () => {
            await write!(action, { persona_id: p.id })
            select('')
          }}
        >
          只影响「{p.name}」的合成设定。原文、绑定和进度都会保留。合成失败又没有缓存时，先用「私下的模样」。
        </Modal>
      )}
    </div>
  )
}
export function pairCount(d: Draft) {
  return d.examples.reduce((n, p) => n + count(p.user.trim()) + count(p.assistant.trim()), 0)
}
export const modes = {
  follow_persona: '跟着反差走',
  independent_stage: '另选台词档位',
  base_only: '只用平日的台词',
  reverse_only: '只用私下的台词',
  disabled: '不用示例对话',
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
        <h2>平日与私下</h2>
      </div>
      <div className="editorbody">
        <div className="field">
          <label htmlFor="base">
            平日的模样 <small>来自 AstrBot，只读</small>
          </label>
          <select
            id="base"
            value={d.base_persona_id ?? ''}
            onChange={(e) => {
              if (!e.target.value) setStage()
              change({ base_persona_id: e.target.value || null })
            }}
          >
            <option value="">不参考原人格</option>
            {!base && d.base_persona_id && (
              <option value={d.base_persona_id}>原人格已失效，请另选一份</option>
            )}
            {bases.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {!d.base_persona_id && <small>留空就只用私下的设定。想让角色慢慢改变，选一份 AstrBot 原人格。</small>}
        </div>
        {d.base_persona_id ? (
          <>
            {base ? (
              <details>
                <summary>看原人格和 {base.examples.length} 组台词</summary>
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
              <span className="err">找不到原人格，先用「私下的模样」。</span>
            )}
            {!history && (
              <div className="field">
                <label htmlFor="stage">反差到哪一步</label>
                <select
                  id="stage"
                  value={stage || ''}
                  onChange={(e) => setStage((e.target.value || undefined) as Stage | undefined)}
                >
                  <option value="">
                    {p ? '保持现状' : '初始档'} · {stages[stageOf(x)][0]} · {percent(x)}
                  </option>
                  <StageOptions persona={p} />
                </select>
                <small>{p && stage ? '换档会同步调整习惯值，近期走势归零。' : !p ? '想从第一次松口开始，选 10%。默认的 100% 会直接用私下的设定。' : '只改文字，当前进度就会原样保留。'}</small>
              </div>
            )}
            {p?.base_persona_id && <details><summary>聊天中实际用的版本</summary><Cache persona={p} write={write} /></details>}
            <div className="field">
              <label htmlFor="mode">台词怎么选</label>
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
                  aria-label="台词档位"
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
            <label htmlFor="mode">台词怎么选</label>
            <select
              id="mode"
              value={d.example_mode === 'disabled' ? 'disabled' : 'follow_persona'}
              onChange={(e) => change({ example_mode: e.target.value as Draft['example_mode'] })}
            >
              <option value="follow_persona">只用这份档案的台词</option>
              <option value="disabled">{modes.disabled}</option>
            </select>
            {p?.base_persona_id && <small className="pending">移除原人格后会关闭自动养成，进度留在这份档案里。</small>}
          </div>
        )}
        {d.example_mode === 'disabled' && (
          <small>已关闭台词样本。下面的问答会保留，试聊和日常聊天都不会用到。</small>
        )}
        <div className="od-row wrap">
          <b>私下怎么接话</b>
          <small>{pairCount(d)}/2000</small>
          <button
            className="quiet end"
            onClick={() => change({ examples: [...d.examples, { user: '', assistant: '' }] })}
          >
            <Plus />
            加一组对话
          </button>
        </div>
        <small>写一句对方的话，再写角色会怎么回。写进正文的台词不受这里的开关影响。</small>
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
                placeholder={key === 'user' ? '对方问，比如“你确定今晚不回来？”' : '角色答，比如“嗯。明早你煎蛋，我慢慢讲。”'}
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
