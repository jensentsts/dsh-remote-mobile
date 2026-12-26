import { createPrivateKey, createPublicKey } from 'node:crypto'
import { join } from 'node:path'
import { LinkClient } from './lib/link.js'
import { MeshNode } from './lib/mesh.js'

const sessionPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/
const validNode = s => typeof s==='string' && /^[A-Za-z0-9][\w.-]{1,110}$/.test(s) && !['constructor','prototype','rmt'].includes(s.toLowerCase())
const validKey = s => typeof s === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(s) && Buffer.from(s,'base64').toString('base64') === s
const operations = ['sysinfo','agent.sessions','agent.ensure','agent.events','agent.prompt','agent.note','agent.interrupt']
const localPort = 21473

export function readPair(input) {
  try {
    const s = input.trim()
    if (s.length > 12000 || !/^DSHM1\.[A-Za-z0-9_-]+$/.test(s)) throw Error()
    const p = JSON.parse(Buffer.from(s.slice(6),'base64url').toString('utf8'))
    const { node, hub, keys, peers } = p
    if (p.version !== 1 || !validNode(node) || typeof hub.host!=='string'|| !/^[a-zA-Z0-9.-]{1,253}$/.test(hub.host) ||
        !Number.isInteger(hub.port) || hub.port<1 || hub.port>65535 || !validKey(hub.pin) ||
        !Array.isArray(peers) || !peers.length || peers.length > 16) throw Error()
    const names = new Set([node.toLowerCase()])
    const pub = new Set()
    for (const key of [keys.mesh,keys.controller,keys.server]) {
      if (!validKey(key)) throw Error()
      const sk = createPrivateKey({format:'der',type:'pkcs8',key:Buffer.concat([Buffer.from('302e020100300506032b656e04220420','hex'),Buffer.from(key,'base64')])})
      pub.add(createPublicKey(sk).export({format:'jwk'}).x)
    }
    if (pub.size!==3) throw Error()
    for (const m of peers) {
      if (!validNode(m.name) || names.has(m.name.toLowerCase()) || !validKey(m.server) || !validKey(m.controller)) throw Error()
      names.add(m.name.toLowerCase())
    }
    return p
  } catch { throw Error('配对内容无效，请完整粘贴 DSHM1 开头的配对码。') }
}

export function inboundConfig(p,dir) {
  return {
    host:'127.0.0.1', port:localPort, privateKey:p.keys.server, autoGenerateKey:false,
    relayEnabled:false, allowLegacyHandshake:false, capabilities:false,
    heartbeatFile:join(dir,'mobile-heartbeat.json'), auditFile:join(dir,'mobile-audit.log'),
    journalFile:join(dir,'mobile-journal.jsonl'),
    authorizedPeers:Object.fromEntries(p.peers.map(m=>[m.name+'-controller',{
      peerPublicKey:m.controller, maxPermission:3, allowedOps:operations, relayTargets:[]
    }]))
  }
}

export function reason(err) {
  const s=String(err?.message||err)
  if (/no live handle/.test(s)) return '会话已休眠，发送新消息可继续。'
  if (/target is unavailable/.test(s)) return '目标尚未连接中心，请打开目标设备的 DSH。'
  if (/closed by endpoint|local target/.test(s)) return '目标已上线，请检查它的接收服务。'
  if (/already registered|already in use/.test(s)) return '此设备身份已在线，请先关闭旧连接。'
  if (/allowlist|not authorized|denied|authentication|handshake|permission|pin mismatch/.test(s)) return '配对或访问权限校验失败，请核对两端授权。'
  if (/timeout|timed out|expired/.test(s)) return '连接超时。发送后请先刷新记录，避免重复发送。'
  if (/ECONN|EHOST|ENET|ENOTFOUND|EAI_|network|socket|closed|disposed/.test(s)) return '连接中断，请检查网络和中心隧道。'
  return '操作未完成，请检查目标 DSH 和会话状态。'
}

// A single phone registration carries separately authenticated links to all peers.
export class Device {
  constructor(pair) {
    this.p=pair
    this.links=new Map()
    this.questions=new Map()
    this.states=new Map()
    this.history=new Map()
    this.heads=new Map()
    this.incoming='正在启动'
    this.closed=false
    this.connect()
  }
  connect() {
    if(this.closed) throw Error('disposed')
    this.closeLinks()
    const {keys,hub}=this.p
    const cfg={host:hub.host,port:hub.port,privateKey:keys.mesh,peerPublicKey:hub.pin,
      autoGenerateKey:false,allowLegacyHandshake:false,acceptInbound:true,targetPort:localPort,
      autoReconnect:true,reconnectMinMs:1500,reconnectMaxMs:30000,timeoutMs:60000}
    this.mesh=new MeshNode(()=>cfg)
  }
  closeLinks() {
    for (const link of this.links.values()) link.dispose()
    this.links.clear()
    this.questions.clear()
    this.states.clear()
    this.history.clear()
    this.heads.clear()
    this.mesh?.dispose()
  }
  dispose() { this.closed=true; this.closeLinks() }
  status() {
    const m=this.mesh.status()
    return {paired:true, node:this.p.node, registered:m.registered, incoming:this.incoming,
      issue:m.error?reason(m.error):'', peers:this.p.peers.map(({name})=>({
        name,online:this.links.get(name)?.connected===true, ...this.states.get(name)
      }))}
  }
  get(name) {
    if (this.closed) throw Error('disposed')
    const peer=this.p.peers.find(m=>m.name===name)
    if (!peer) throw Error('unknown peer')
    if (this.links.has(name)) return this.links.get(name)
    const {hub,keys}=this.p
    const config={host:hub.host,port:hub.port,privateKey:keys.controller,peerPublicKey:peer.server,
      relayTarget:name,autoGenerateKey:false,allowLegacyHandshake:false,timeoutMs:60000}
    const link=new LinkClient(()=>config,()=>{},'DSHM',cfg=>this.mesh.open(cfg.relayTarget))
    link.onDisconnect(()=>{
      if (link!==this.links.get(name)) return
      this.states.delete(name)
      this.heads.delete(name)
      for (const k of this.history.keys()) if(k.startsWith(name+'/')) this.history.delete(k)
      for (const [k,q] of this.questions) if(q.peer===name) this.questions.delete(k)
    })
    link.onEvent(frame=>{
      if (link!==this.links.get(name) || frame.kind!=='ask' || typeof frame.qid!=='string'
          || !sessionPattern.test(frame.sessionId) || !Array.isArray(frame.questions)) return
      if (this.questions.size>=32) this.questions.delete(this.questions.keys().next().value)
      this.questions.set(name+'/'+frame.qid,{peer:name,sessionId:frame.sessionId,qid:frame.qid,questions:frame.questions})
    })
    this.links.set(name,link)
    return link
  }
  async check() {
    await Promise.all(this.p.peers.map(async({name})=>{
      const link=this.get(name)
      const cold=!link.connected
      const started=Date.now()
      try {
        await link.ready()
        const start=Date.now()
        const info=await link.request('sysinfo',{},30000,{retries:0})
        const connectMs=cold ? start-started : this.states.get(name)?.connectMs
        if (this.links.get(name)===link) this.states.set(name,{ms:Date.now()-start,build:String(info.build||''),
          ...(connectMs===undefined?{}:{connectMs})})
      } catch(e) { if (this.links.get(name)===link) this.states.set(name,{issue:reason(e)}) }
    }))
    return this.status()
  }
  async run({action,peer,sessionId,text,mode,qid,answers}) {
    if(action==='status') return this.status()
    if(action==='check') return this.check()
    const link=this.get(peer)
    const call=(op,args)=>link.request(op,args,60000,{retries:0})
    if(action==='sessions') {
      const list=await call('agent.sessions',{})
      this.heads.set(peer,new Map(list.sessions.slice(0,160).map(s=>[s.sessionId,s.seq])))
      return {sessions:list.sessions.filter(s=>sessionPattern.test(s.sessionId)).slice(0,160)
        .map(({sessionId,live,cwd,seq})=>({sessionId,live,folder:cwd?.split(/[\\/]/).pop()||'',seq}))}
    }
    if (typeof sessionId!=='string' || !sessionPattern.test(sessionId)) throw Error('invalid session')
    if(action==='send') {
      if(typeof text!=='string'||!text.trim()||text.length>12000||!['auto','steer','queue'].includes(mode??'auto')) throw Error('invalid send')
      const ack=await call('agent.note',{sessionId,text:text.trim(),mode:mode??'auto'})
      if(!this.heads.has(peer))this.heads.set(peer,new Map())
      this.heads.get(peer).set(sessionId,Number(ack.seq)||0)
      return {accepted:ack.accepted===true,mode:ack.mode??mode??'auto',sessionId}
    }
    if(action==='events') {
      const key=peer+'/'+sessionId
      const pending=()=>[...this.questions.values()].filter(q=>q.peer===peer&&q.sessionId===sessionId)
      const old=this.history.get(key)
      const head=this.heads.get(peer)?.get(sessionId)??0
      const read=fromSeq=>call('agent.events',{sessionId,fromSeq,limit:150})
      let log,reset=false
      try {
        const from=old?.next??Math.max(0,head-120)
        log=await read(from)
        if(log.seq+1<from || log.seq-from>=150){
          reset=true
          log=await read(Math.max(0,log.seq-120))
        }
      }catch(e){
        if(!/no live handle/.test(String(e.message)))throw e
        this.history.delete(key)
        return {sleeping:true,events:[],pending:pending()}
      }
      const delta=log.events.filter(e=>['user/message','assistant/message'].includes(e.type)&&e.text)
        .map(e=>({seq:e.seq,role:e.type.split('/')[0],text:String(e.text).slice(0,8000)}))
      const events=[...(reset?[]:old?.events??[]),...delta].slice(-24)
      // The wire cursor is inclusive. Advance from materialized events only.
      const next=log.events.length?log.events.at(-1).seq+1:(reset?0:old?.next??0)
      if(this.links.get(peer)===link&&link.connected&&this.history.get(key)===old){
        this.history.delete(key)
        if(this.history.size>=8)this.history.delete(this.history.keys().next().value)
        this.history.set(key,{next,events})
      }
      return {seq:log.seq,events,pending:pending()}
    }
    if(action==='answer') {
      const k=peer+'/'+qid,q=this.questions.get(k)
      if(!q||q.sessionId!==sessionId||!Array.isArray(answers)||answers.length!==q.questions.length||
         !answers.every((a,i)=>a.id===q.questions[i].id&&Array.isArray(a.selected)&&
           a.selected.every(s=>q.questions[i].options?.some(o=>o.label===s))&&
           (a.selected.length||a.custom?.trim()))) throw Error('invalid answer')
      await link.notify({kind:'answer',qid,answer:{answers}})
      this.questions.delete(k)
      return {ok:true}
    }
    if(action==='stop') {
      const result=await call('agent.interrupt',{sessionId})
      return {interrupted:result.interrupted===true,latched:result.latched===true}
    }
    throw Error('unknown action')
  }
}
