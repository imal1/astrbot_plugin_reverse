import {useRef,useState} from 'react'
import {Send,Trash2} from 'lucide-react'
import {Conversation,ConversationContent} from './components/ai-elements/conversation'
import {Message,MessageContent} from './components/ai-elements/message'
import {PromptInput,PromptInputTextarea} from './components/ai-elements/prompt-input'
import {failure,request} from './lib/bridge'
import {count,Modal} from './ui'
import type {Draft,Example,PreviewResult} from './types'

type Props={draft:Partial<Draft>;onClose:()=>void;send?:(body:object)=>Promise<PreviewResult>}
export function Preview({draft,onClose,send=body=>request('preview.chat',body)}:Props){
 const [messages,setMessages]=useState<Example[]>([]),[text,setText]=useState(''),[pending,setPending]=useState(''),[error,setError]=useState('')
 const sequence=useRef(0)
 function clear(){sequence.current++;setMessages([]);setText('');setPending('');setError('')}
 async function submit(){
 const question=text.trim();if(pending)return
 if(!question||count(question)>500){setError('请输入 1 至 500 字的消息。');return}
 const current=++sequence.current
 setPending(question);setText('');setError('')
 try{const result=await send({draft,messages,user_message:question})
 if(current!==sequence.current)return
 if(!result.reply)throw new Error(result.error||'模型没有回复，请重试。')
 setMessages([...messages,{user:question,assistant:result.reply}]);setError(result.error??'')
 }catch(e){if(current===sequence.current){setText(question);setError(failure(e))}}finally{if(current===sequence.current)setPending('')}
 }
 return <Modal drawer title={'预览 · '+(draft.name||'未命名人格')} close={onClose}>
 <div className="preview" id="preview"><div className="bar"><div className="tabs od-row"><button className="sel">试聊预览</button></div></div>
 <div className="chat"><div className="trial"><span>独立使用反差人格</span><button className="quiet end" onClick={clear}><Trash2/>清空试聊</button></div>
 <Conversation className="grow"><ConversationContent className="od-stack pad g16">
 {!messages.length&&!pending&&<div className="empty"><h3>试试当前草稿</h3>发送一条消息，看看角色会怎么回应。</div>}
 {[...messages,...pending?[{user:pending,assistant:'正在回复…'}]:[]].map((pair,i)=><div key={i} className="od-stack g16"><Message from="user"><MessageContent className="bubble mine">{pair.user}</MessageContent></Message><Message from="assistant"><MessageContent className="bubble">{pair.assistant}</MessageContent></Message></div>)}
 </ConversationContent></Conversation>
 <div className="chatnote">试聊不会写入正式对话、记忆或养成进度</div>
 <PromptInput onSubmit={submit}>{error&&<div role="alert" className="err break">{error}</div>}<PromptInputTextarea aria-label="试聊消息" rows={2} placeholder="输入消息…" value={text} disabled={!!pending} onChange={e=>setText(e.target.value)}/><div className="od-row"><small>Enter 发送 · Shift+Enter 换行</small><small className="end">{count(text)}/500</small><button type="submit" title={error?'重试':'发送'} aria-label="发送试聊" className="primary" disabled={!!pending}><Send/></button></div></PromptInput>
 </div></div></Modal>
}
