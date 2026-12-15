import {useState} from 'react'
import {ChevronLeft,MessageSquare,Save} from 'lucide-react'
import {Modal,count} from './ui'
import {Preview} from './Preview'
import type {Draft,Persona,Snapshot,Write} from './types'

type Props={persona?:Persona;state?:Snapshot;scope?:string;write?:Write;dirty?:(v:boolean)=>void;back?:()=>void;saved?:(id:string)=>void}
function config(p?:Persona):Draft{return {name:p?.name??'',body:p?.body??'',fixed_settings:p?.fixed_settings??'',base_persona_id:p?.base_persona_id??null,examples:p?.examples??[],example_stage:p?.example_stage??'full',example_mode:p?.example_mode??'follow_persona'}}
export function Editor({persona:p,scope='未绑定',write,dirty,back,saved}:Props){
 const [draft,setDraft]=useState(()=>config(p)),[changed,setChanged]=useState(false),[preview,setPreview]=useState(false),[confirm,setConfirm]=useState(false),[error,setError]=useState('')
 function change(next:Partial<Draft>){setDraft({...draft,...next});setChanged(true);dirty?.(true);setError('')}
 function invalid(field:string,message:string){setError(message);document.getElementById(field)?.focus();return false}
 function validate(){
 if(!draft.name.trim()||count(draft.name.trim())>24)return invalid('name','人格名称必填，最多 24 字。')
 if(!draft.body.trim()||count(draft.body.trim())>2000)return invalid('body','反差人格正文必填，最多 2,000 字。')
 if(count(draft.fixed_settings)>2000)return invalid('fixed','固定设定最多 2,000 字。')
 return true
 }
 async function submit(){if(!write)return
 const result=await write(p?'persona.update':'persona.create',p?{...draft,id:p.id,content_revision:p.content_revision}:draft)
 setConfirm(false);setChanged(false);dirty?.(false);saved?.(result.selected_id||p?.id||'')}
 return <><div className="backlist"><button className="link" onClick={back}><ChevronLeft/>反差人格</button></div>
 <header className="hero"><div className="grow"><h1>{draft.name||'新建反差人格'}</h1><div className="info"><span className={changed||!p?'tag amber':'tag ok'}>{changed||!p?'草稿未保存':'已保存'}</span><span>{scope}</span></div></div><div className="actions od-row"><button className="btn previewButton" onClick={()=>validate()&&setPreview(true)}><MessageSquare/>预览</button><button className="primary" onClick={()=>validate()&&setConfirm(true)}><Save/>保存更改</button></div></header>
 {error&&<div className="notice alert mb" role="alert">{error}</div>}
 <div className={'config editor panes '+(!draft.base_persona_id?'standalone':'')}>
 <section className="card"><div className="bar"><h2>人格设定</h2></div><div className="editorbody">
 <div className="field"><label htmlFor="name">人格名称 <span className="req">*</span><span className="counter">{count(draft.name)}/24</span></label><input id="name" value={draft.name} placeholder="给这份反差人格起个名字" onChange={e=>change({name:e.target.value})}/></div>
 <div className="field textbody"><label htmlFor="body">反差人格正文 <span className="req">*</span><span className="counter">{count(draft.body)}/2000</span></label><textarea id="body" placeholder="描述角色的另一面、说话方式与行为习惯…" value={draft.body} onChange={e=>change({body:e.target.value})}/></div>
 <div className="field"><label htmlFor="fixed">固定设定 <small>可选</small><span className="counter">{count(draft.fixed_settings)}/2000</span></label><textarea id="fixed" placeholder="各档位都要保留的身份、称呼与边界" value={draft.fixed_settings} onChange={e=>change({fixed_settings:e.target.value})}/></div></div></section>
 <section className="card"><div className="bar"><h2>基础人格与对话示例</h2></div><div className="editorbody"><div className="notice">未选择基础人格时，独立使用反差人格正文与自身示例。</div></div></section></div>
 {preview&&<Preview draft={draft} onClose={()=>setPreview(false)}/>}
 {confirm&&<Modal title="确认保存" label="确认保存" close={()=>setConfirm(false)} confirm={submit}><b>{draft.name}</b><p>{scope}。{scope==='未绑定'?'保存不会改变现有对话。':'已绑定场景从下一条消息使用新配置。'}</p></Modal>}</>
}
