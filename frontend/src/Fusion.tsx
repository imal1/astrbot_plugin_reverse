import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Draft, Base, Stage, Persona, Write } from './types'
import { count, Modal, percent } from './ui'
export const stages = {
  subtle: ['想过而已', 10, '念头走了很远，嘴上只认一回', '想过。就一回。从上车想到下车，算一回吧？'],
  emerging: ['借问一句', 30, '拿自己的心事，问别人的意思', '昨晚那道题，我要是真答了“去”，你还来接我吗？'],
  half_hidden: ['半句玩笑', 50, '真话说出口，留半句给自己打圆场', '下回还坐他旁边吧。哎，我说的是那儿靠窗。'],
  revealing: ['这句当真', 70, '还会脸红，这回不找补了', '他问能不能亲我。我说可以。周远，刚才那句，别替我圆了。'],
  unmasked: ['又盼周五', 90, '人还没走远，心里已把下星期过了一遍', '回来路上我数了数。到下个周五，怎么还有七个晚上？'],
  full: ['这回我约', 100, '这次，她先开口。正文只用另一面', '这回我约。明早你煎蛋，我慢慢讲。'],
} as const
const keys = Object.keys(stages) as Stage[]
export function stageOf(x: number) {
  return keys[Math.floor(x / 20)]
}
export const sources = { fusion: '本次合成', cache: '上一次合成', reverse: '藏起的那一面' }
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
  return (
    <div className="od-stack g8">
      <div className="od-row wrap">
        <b>当前聊天设定</b>
        <span className={'tag ' + (c.last_error ? 'amber' : '')}>
          {status[c.status]} · {sources[c.source]}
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
          只处理「{p.name}」的聊天设定。原文、绑定和进度不变。合成失败且没有缓存时，暂用「藏起的那一面」。
        </Modal>
      )}
    </div>
  )
}
export function pairCount(d: Draft) {
  return d.examples.reduce((n, p) => n + count(p.user.trim()) + count(p.assistant.trim()), 0)
}
export const modes = {
  follow_persona: '随反差变化',
  independent_stage: '单独选档',
  base_only: '只用平日的对白',
  reverse_only: '只用另一面的对白',
  disabled: '不用示例对白',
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
        <h2>两面之间</h2>
      </div>
      <div className="editorbody">
        <div className="field">
          <label htmlFor="base">
            平日模样 <small>来自 AstrBot，只读</small>
          </label>
          <select
            id="base"
            value={d.base_persona_id ?? ''}
            onChange={(e) => {
              if (!e.target.value) setStage()
              change({ base_persona_id: e.target.value || null })
            }}
          >
            <option value="">只用另一面</option>
            {!base && d.base_persona_id && (
              <option value={d.base_persona_id}>原人格已失效，请另选一份</option>
            )}
            {bases.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {!d.base_persona_id && <small>留空时，角色只用另一面。想看变化从何处发生，先选一份 AstrBot 原人格。</small>}
        </div>
        {d.base_persona_id ? (
          <>
            {base ? (
              <details>
                <summary>查看原人格及 {base.examples.length} 组对白</summary>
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
              <span className="err">原人格已失效，暂用「藏起的那一面」。</span>
            )}
            {!history && (
              <div className="field">
                <label htmlFor="stage">流露几分</label>
                <select
                  id="stage"
                  value={stage || ''}
                  onChange={(e) => setStage((e.target.value || undefined) as Stage | undefined)}
                >
                  <option value="">
                    {p ? '沿用当前进度' : '起始档'} · {stages[stageOf(x)][0]} · {percent(x)}
                  </option>
                  <StageOptions persona={p} />
                </select>
                <small>{p && stage ? '换档会同步调整习惯值，近期趋势归零。' : !p ? '想听她第一次松口，选 10%。默认的 100% 会直接用另一面的正文。' : '只改文字，进度不动。'}</small>
              </div>
            )}
            {p?.base_persona_id && <details><summary>正式聊天用的设定</summary><Cache persona={p} write={write} /></details>}
            <div className="field">
              <label htmlFor="mode">台词用哪一套</label>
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
                  aria-label="台词的反差档位"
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
            <label htmlFor="mode">台词用哪一套</label>
            <select
              id="mode"
              value={d.example_mode === 'disabled' ? 'disabled' : 'follow_persona'}
              onChange={(e) => change({ example_mode: e.target.value as Draft['example_mode'] })}
            >
              <option value="follow_persona">只用本档案的对白</option>
              <option value="disabled">{modes.disabled}</option>
            </select>
            {p?.base_persona_id && <small className="pending">移除原人格会关闭自动养成，这份档案的进度仍会保留。</small>}
          </div>
        )}
        {d.example_mode === 'disabled' && (
          <small>示例对白已停用。问答留在这里，试聊和正式聊天都不会引用。</small>
        )}
        <div className="od-row wrap">
          <b>另一面，怎么接话</b>
          <small>{pairCount(d)}/2000</small>
          <button
            className="quiet end"
            onClick={() => change({ examples: [...d.examples, { user: '', assistant: '' }] })}
          >
            <Plus />
            添一组对白
          </button>
        </div>
        <small>先写对方怎么问，再写角色怎么答。写进正文的台词不受这个开关影响。</small>
        {d.examples.map((pair, i) => (
          <div className="field example" key={i}>
            <button
              className="link end"
              onClick={() => change({ examples: d.examples.filter((_, j) => j !== i) })}
            >
              <Trash2 />
              删掉第 {i + 1} 组
            </button>
            {(['user', 'assistant'] as const).map((key) => (
              <textarea
                key={key}
                aria-label={(key === 'user' ? '对方 ' : '角色 ') + (i + 1)}
                placeholder={key === 'user' ? '对方问，“今晚还去接你吗？”' : '角色答，“别来接我。明早的蛋，煎老一点。”'}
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
