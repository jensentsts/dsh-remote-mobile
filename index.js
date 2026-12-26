import { join } from 'node:path'
import { homedir } from 'node:os'
import { mkdirSync, readFileSync, writeFileSync, unlinkSync, existsSync, statSync } from 'node:fs'

export const name='dsh-remote-mobile'
const folder=()=>join(process.env.DSH_HOME||process.env.DSHM_HOME||join(homedir(),'.dsh'),'dsh-remote-mobile')
const route='/dsh-remote-mobile/v1'
const actions=new Set(['check','status','sessions','send','events','stop','answer'])
function owner(peer,request,connection){
  try {
    if(peer===undefined){
      if(!connection?.requestRejection||connection.requestRejection(request)!==undefined) return false
      const admission=connection.admit(request)
      if(admission?.rejection!==undefined) return false
      peer=admission?.peer
    }
    return peer?.principal?.kind==='owner'&&!peer.signal?.aborted
  } catch {return false}
}
function json(res,status,body) {
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'})
  res.end(JSON.stringify(body))
}
async function read(req) {
  let length=0
  const blocks=[]
  for await(const block of req){
    length+=block.length
    if(length>65536) throw Error('size')
    blocks.push(block)
  }
  const data=JSON.parse(Buffer.concat(blocks).toString('utf8'))
  if(!data||typeof data.action!=='string')throw Error('action')
  return data
}

export function apply(ctx) {
  const dir=folder(), file=join(dir,'pair.txt')
  let mobile,device,fiber,issue='',closed=false,changing=false
  const state=()=>device?.status()??{paired:false,issue,peers:[],saved:existsSync(file)}
  function shutdown(){
    device?.dispose()
    device=undefined
    if(typeof fiber==='function')fiber()
    else fiber?.dispose?.()
    fiber=undefined
  }
  ctx.effect(()=>()=>{closed=true;shutdown()})
  async function start(code,save) {
    if (changing || closed || device) throw Error('busy')
    changing=true
    try {
      try { mobile=await import('./device.js') }
      catch {issue='当前 DSHM 缺少 Remote 运行模块，请更新 DSHM。';throw Error('runtime')}
      let pair
      try {pair=mobile.readPair(code)}
      catch {issue='配对码无效，请完整粘贴以 DSHM1. 开头的内容。';throw Error('pair')}
      if(closed) throw Error('closed')
      mkdirSync(dir,{recursive:true,mode:0o700})
      const current=new mobile.Device(pair)
      if(save){
        try { writeFileSync(file,code.trim(),{flag:'wx',mode:0o600}) }
        catch{current.dispose();issue='配对记录已存在或保存失败，请先解除旧配对。';throw Error('save')}
      }
      device=current
      issue=''
      // The optional receiver is isolated so missing session services never block the host.
      try {
        const server=await import('./lib/server.js')
        if(closed || device!==current) return
        current.incoming='等待会话服务'
        fiber=ctx.inject(server.inject,child=>{
          if(closed||device!==current) return
          try {
            const cfg=mobile.inboundConfig(pair,dir)
            const since=Date.now()-500
            server.apply(child,server.Config(cfg))
            current.incoming='正在启动'
            const timer=setTimeout(()=>{
              try{
                const info=JSON.parse(readFileSync(cfg.heartbeatFile,'utf8'))
                current.incoming=info.pid===process.pid && info.port===cfg.port && statSync(cfg.heartbeatFile).mtimeMs>=since?'已开启':'未就绪'
              }catch{current.incoming='未就绪'}
            },1100)
            child.effect(()=>()=>{clearTimeout(timer);current.incoming='已关闭'})
          } catch {current.incoming='会话服务启动失败'}
        })
      }catch {current.incoming='当前宿主缺少接收模块'}
    } finally {changing=false}
  }
  if(existsSync(file)){
    try {void start(readFileSync(file,'utf8'),false).catch(()=>{issue ||= '加载配对失败，请重新配对。'})}
    catch {issue='读取配对失败，请解除旧配对后再试。'}
  }

  ctx.inject(['webServer'],web=>{
    web.effect(()=>web.webServer.register({kind:'exact',path:route,auth:'required',handler:async(req,res,peer)=>{
      if(req.method!=='POST'||!/^application\/json\b/i.test(req.headers['content-type']||'')||
         req.headers['sec-fetch-site']==='cross-site'||req.headers['x-remote-mobile']!=='1')
        return json(res,400,{error:'请从设置页操作。'})
      if(!owner(peer,req,web.get('connection'))) return json(res,403,{error:'请在本机 DSHM 账号下操作。'})
      let args
      try {args=await read(req)}catch{return json(res,400,{error:'请求无效或内容过长。'})}
      try {
        const action=args.action
        if(action==='status') return json(res,200,state())
        if(changing||closed) return json(res,409,{error:'连接正在更新，请稍后再试。'})
        if(action==='forget'){
          shutdown()
          if(existsSync(file)) unlinkSync(file)
          issue=''
          return json(res,200,state())
        }
        if(action==='pair'){
          if(device||existsSync(file))return json(res,409,{error:'请先解除旧配对。'})
          await start(args.code,true)
          return json(res,200,state())
        }
        if(!device) return json(res,409,{error:'请先配对。'})
        if(action==='reconnect'){
          device.connect()
          return json(res,200,await device.check())
        }
        if(!actions.has(action))return json(res,400,{error:'操作无效。'})
        return json(res,200,await device.run(args))
      } catch(e) {return json(res,409,{error:issue||mobile?.reason(e)||'请检查配对状态。'})}
    }}))
  })
  // Only the owner settings route can import or forget a pairing. No key in tool schema or output.
  ctx.inject(['tools'],toolsCtx=>{
    void import('@deepseek-ai/dsh-tools').then(({defineTool})=>{
      if(closed)return
      toolsCtx.tools.register(defineTool({
        name:'mobile_remote',
        description:'手机端远程会话。check 列已配对设备并探测连通，sessions 列该设备上的手机会话，events 读最近对话。仅在用户要求联系指定设备时 send 发送或插话，首次自定 sessionId。接收回执后用 events 读取结果。配对只在设置中进行。',
        parameters:{
          action:{type:'string',required:true,description:'check / sessions / events / send'},
          peer:{type:'string',description:'check 所列的设备名'},
          sessionId:{type:'string',description:'已有会话标识或新会话英文短名，例如 mobile-1'},
          text:{type:'string',description:'发送内容'},
          mode:{type:'string',description:'auto 自动，queue 排队，steer 插话'}
        },
        output:{schema:{type:'json'},render:(_,value)=>[{type:'text',text:JSON.stringify(value)}]},
        async execute(args) {
          if(!device)return {error:'请在设置 → 远程互联中完成配对。'}
          if(!['check','sessions','events','send'].includes(args.action))return {error:'操作无效。'}
          try {
            const data=await device.run(args)
            if(args.action==='events')return {sleeping:!!data.sleeping,events:data.events.slice(-6),questions:data.pending?.length||0}
            return data
          } catch(e) {return {error:mobile.reason(e)}}
        }
      }))
    }).catch(()=>ctx.logger.warn('DSHM Remote: 会话工具未注册，可使用设置页。'))
  })
}
