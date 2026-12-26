window.__ModuleLoader__.load({
  id:'dsh-remote-mobile',
  factory: require=>{
    const React=require('react'), h=React.createElement
    const {useState,useEffect,useRef}=React
    const ns='dsh-remote-mobile'
    async function request(action,body={}){
      const abort=new AbortController()
      const timer=setTimeout(()=>abort.abort(),78000)
      try{
        const res=await fetch('/dsh-remote-mobile/v1',{
          method:'POST',credentials:'same-origin',cache:'no-store',signal:abort.signal,
          headers:{'content-type':'application/json','x-remote-mobile':'1'},body:JSON.stringify({action,...body})
        })
        const data=await res.json()
        if(!res.ok||data.error)throw Error(data.error||'连接失败')
        return data
      }catch(e){
        if(e.name==='AbortError')throw Error('操作超时，请先刷新消息确认结果。')
        if(e.name==='SyntaxError'||e.name==='TypeError')throw Error('连接后台失败，请重新打开 DSHM。')
        throw e
      }finally{clearTimeout(timer)}
    }
    const css='.rmob{font:inherit;line-height:1.55;min-width:0;max-width:650px;margin:0 auto;overflow-wrap:anywhere;padding:0 1px 30px;--line:color-mix(in srgb,currentColor 17%,transparent);--wash:color-mix(in srgb,currentColor 5%,transparent);--accent:#2267c9}.rmob *{box-sizing:border-box;min-width:0}.rmob h3{font-size:19px;font-weight:650;margin:0}.rmob p{margin:6px 0 14px}.rmob small,.rmob .muted{opacity:.76;font-size:13px}.rmob .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.rmob .row>*:first-child{flex:1}.rmob .row b{font-weight:600}.rmob .panel{border:1px solid var(--line);border-radius:14px;padding:14px;margin:12px 0}.rmob .line{border-top:1px solid var(--line);margin-top:13px;padding-top:12px}.rmob button,.rmob select,.rmob textarea,.rmob input{font:inherit;color:inherit;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--wash);min-height:40px;max-width:100%}.rmob input,.rmob textarea,.rmob select{width:100%;margin:6px 0}.rmob textarea,.rmob input{font-size:16px;resize:vertical}.rmob select option{background:Canvas;color:CanvasText}.rmob button{text-align:center;cursor:pointer;white-space:normal;line-height:1.4}.rmob button:disabled{opacity:.48;cursor:default}.rmob button.on{background:var(--accent);color:white;border-color:transparent}.rmob .warn{color:#e07050}.rmob .host{display:flex;align-items:center;width:100%;text-align:left;gap:12px;padding:14px 10px;background:none;border:none;border-bottom:1px solid var(--line);border-radius:0}.rmob .host:last-child{border-bottom:0}.rmob .host>span:nth-child(2){flex:1;display:grid;gap:4px}.rmob .dot{flex-shrink:0;display:inline-block;width:10px;height:10px;border-radius:50%;background:#929aa6}.rmob .lit{background:#19ae82}.rmob .chat{max-height:min(43vh,410px);overflow-y:auto;white-space:pre-wrap;overscroll-behavior:contain;margin:10px 0}.rmob .msg{width:fit-content;max-width:94%;background:var(--wash);padding:9px 12px;margin-bottom:9px;border-radius:13px 13px 13px 3px}.rmob .mine{background:color-mix(in srgb,#378df0 17%,transparent);margin-left:auto;border-radius:13px 13px 3px 13px}.rmob details{margin:14px 0}.rmob summary{cursor:pointer}.rmob .bar{padding:9px 0;min-height:32px;font-size:14px}.rmob .chip{font-size:13px;padding:5px 11px;min-height:36px}.rmob .modes{display:flex;gap:6px;flex-wrap:wrap}.rmob .modes button{flex:1}.rmob .err{border-left:3px solid #da824b;padding-left:9px}.rmob strong{font-weight:620}.rmob .confirm{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.rmob .confirm>span{flex-basis:100%}'
    function Confirm({label,note,disabled,run}) {
      const [show,set]=useState(false)
      return show?h('div',{className:'confirm'},h('span',{},note),
        h('button',{disabled,onClick:()=>{set(false);run()},className:'warn'},'确认'+label),
        h('button',{onClick:()=>set(false)},'取消')):
        h('button',{disabled,onClick:()=>set(true),className:'chip'},label)
    }
    function Ask({item,send,busy}){
      const [a,set]=useState(()=>item.questions.map(q=>({id:q.id,selected:[],custom:''})))
      const change=(i,v)=>set(old=>old.map((x,k)=>i===k?{...x,...v}:x))
      return h('aside',{className:'panel'},h('b',{},'对端在等你确认'),
        ...item.questions.map((q,i)=>h('div',{key:q.id},h('p',{},q.question||q.title),
          h('div',{className:'modes'},...(q.options||[]).map(o=>{
            const sel=a[i].selected,chosen=sel.includes(o.label)
            return h('button',{key:o.label,disabled:busy,'aria-pressed':chosen,className:chosen?'on':'',
             onClick:()=>change(i,{selected:chosen?sel.filter(s=>s!==o.label):q.multiSelect?[...sel,o.label]:[o.label]})},o.label)
          })),
          h('input',{value:a[i].custom,'aria-label':'补充回答',placeholder:'也可以直接输入',onChange:e=>change(i,{custom:e.target.value})}))),
        h('button',{className:'on',disabled:busy||a.some(x=>!x.selected.length&&!x.custom.trim()),onClick:()=>send(a)},'提交回答'))
    }

    function Section(){
      const [status,setStatus]=useState(null), [code,setCode]=useState('')
      const [busy,setBusy]=useState(false), [error,setError]=useState(''), [notice,say]=useState('')
      const [peer,choose]=useState(''),[rows,setRows]=useState([]),[session,select]=useState('')
      const [drafts,setDrafts]=useState({}),[mode,setMode]=useState('auto')
      const [log,setLog]=useState(null), [watch,watchFor]=useState(0)
      const gate=useRef(false), box=useRef(null),epoch=useRef(0)
      const draftKey=peer+'/'+session, text=drafts[draftKey]||''
      const input=v=>setDrafts(old=>({...old,[draftKey]:v}))
      const button=(label,fn,primary=false,disabled=false)=>h('button',{onClick:fn,className:primary?'on':'',disabled:busy||disabled},label)
      function perform(fn){
        if(gate.current)return
        gate.current=true;setBusy(true);setError('');say('')
        Promise.resolve().then(fn).catch(e=>setError(e.message)).finally(()=>{gate.current=false;setBusy(false)})
      }
      const check=async()=>setStatus(await request('check'))
      const read=async(id=session,host=peer)=>{
        if(!id)return
        const n=++epoch.current, data=await request('events',{peer:host,sessionId:id})
        if(n===epoch.current)setLog(data)
      }
      const pick=async(id,host=peer)=>{
        epoch.current++;watchFor(0);select(id);setLog(null);setMode('auto')
        if(id)await read(id,host)
      }
      const enter=async host=>{
        const list=await request('sessions',{peer:host})
        setRows(list.sessions);choose(host)
        await pick(list.sessions[0]?.sessionId||'',host)
      }
      const leave=()=>{
        epoch.current++;watchFor(0);choose('');setRows([]);select('');setLog(null);say('');setError('')
      }
      const send=async()=>{
        const id=session||'phone-'+Date.now().toString(36)
        const ack=await request('send',{peer,sessionId:id,text,mode})
        if(!ack.accepted)throw Error('送达情况待确认，请先刷新会话。')
        input('');select(id);setLog(null)
        if(!session)setRows(old=>[{sessionId:id,live:true},...old])
        say(ack.mode==='steer'?'已插入当前任务':'对端已接收')
        watchFor(Date.now()+90000)
        await read(id)
      }
      useEffect(()=>{
        let live=true
        request('status').then(s=>{if(live){setStatus(s);if(s.paired)perform(check)}}).catch(e=>{if(live)setError(e.message)})
        return ()=>{live=false;epoch.current++}
      },[])
      useEffect(()=>{
        if(!session||!watch)return
        let pending=false,alive=true
        const timer=setInterval(async()=>{
          if(Date.now()>=watch){clearInterval(timer);return}
          if(pending||gate.current||document.hidden)return
          pending=true
          try{await read()}catch(e){if(alive){setError(e.message);watchFor(0)}}finally{pending=false}
        },3200)
        return ()=>{clearInterval(timer);alive=false}
      },[session,peer,watch])
      useEffect(()=>{
        const el=box.current
        if(el)el.scrollTop=el.scrollHeight
      },[log?.events?.at(-1)?.seq,session])
      const forget=h(Confirm,{label:'解除配对',note:'这会断开手机并移除本机配对码。两台电脑上的会话会保留。',disabled:busy,
        run:()=>perform(async()=>{setStatus(await request('forget'));leave();setDrafts({});setCode('')})})
      let page
      if(!status)page=error?button('重新读取',()=>perform(async()=>setStatus(await request('status')))):h('p',{},'正在读取连接…')
      else if(!status.paired)page=h('div',{className:'panel'},h('h3',{},'连接你的电脑'),
        h('p',{},'用手机扫电脑上的配对码，复制识别结果并粘贴到这里。两台电脑会一起加入。'),
        h('label',{},'设备配对码',h('input',{type:'password',placeholder:'DSHM1.…',value:code,autoComplete:'off',spellCheck:false,
          onChange:e=>setCode(e.target.value),maxLength:12000})),
        h('small',{},'配对码是这台手机的私钥，请勿发到聊天或公开仓库。'),
        h('div',{className:'line row'},button('配对并连接',()=>perform(async()=>{
          const s=await request('pair',{code:code.trim()});setCode('');setStatus(s);await check()
        }),true,!code.trim()||status.saved),status.saved&&forget),status.issue&&h('p',{className:'err'},status.issue))
      else if(!peer)page=h(React.Fragment,null,
        h('div',{className:'row'},h('h3',{},'我的设备'),button('检测连接',()=>perform(check))),
        h('div',{className:'panel'},h('div',{className:'row'},
          h('b',{},h('i',{className:'dot '+(status.registered?'lit':'')}),'  ',status.registered?'中心已连接':'中心连接中'),
          h('small',{},'手机接收 · '+status.incoming)),
          status.issue&&h('p',{className:'err'},status.issue),
          h('div',{className:'line'},...status.peers.map(m=>h('button',{key:m.name,disabled:busy,className:'host',onClick:()=>perform(()=>enter(m.name))},
            h('i',{className:'dot '+(m.online?'lit':'')}),h('span',{},h('b',{},m.name),
             h('small',{},m.issue||(m.online?'在线 · 往返 '+(m.ms??'—')+' ms':'点按连接')),
             m.online&&m.connectMs!=null&&h('small',{},'建连 '+m.connectMs+' ms（含验证）')),h('span',{},'›'))))),
        h('p',{className:'muted'},'点设备进入远程会话。手机与电脑都连向中心，家里和外出使用相同入口。'),
        h('details',{},h('summary',{},'连接管理'),h('p',{},'本机名称 · '+status.node),h('div',{className:'row'},
          button('重新连接',()=>perform(async()=>setStatus(await request('reconnect')))),forget)))
      else page=h(React.Fragment,null,
        h('div',{className:'row'},h('h3',{},peer),button('设备列表',leave)),
        h('div',{className:'row'},h('select',{value:session,'aria-label':'选择会话',disabled:busy,
            onChange:e=>{const id=e.target.value;perform(()=>pick(id))}},
          h('option',{value:''},'新会话'),...rows.map(row=>h('option',{value:row.sessionId,key:row.sessionId},
            (row.folder?row.folder+' · ':'')+row.sessionId+(row.live?'':' · 休眠')))),
          button('＋ 新建',()=>perform(()=>pick('')),false,!session)),
        !rows.length?h('small',{},'这里显示手机在这台电脑上发起的会话。发出第一条消息即可新建。'):null,
        session&&h('div',{className:'row'},h('small',{},log?.sleeping?'已休眠，发消息继续':'最近对话'),
          button('刷新',()=>perform(()=>read()))),
        log?.events?.length?h('div',{className:'chat',ref:box},...log.events.map(e=>h('div',{key:e.seq,className:'msg '+(e.role==='user'?'mine':'')},e.text))):null,
        ...(log?.pending||[]).map(item=>h(Ask,{key:item.qid,item,busy,send:answers=>perform(async()=>{
          await request('answer',{peer,sessionId:session,qid:item.qid,answers});say('回答已提交');watchFor(Date.now()+90000);await read()
        })})),
        h('div',{className:'line modes'},...[['auto','自动'],['queue','排队'],['steer','插话']].map(([v,label])=>
          h('button',{className:'chip '+(v===mode?'on':''),disabled:busy,key:v,'aria-pressed':v===mode,onClick:()=>setMode(v)},label))),
        h('textarea',{rows:3,placeholder:'发给 '+peer,'aria-label':'消息',value:text,maxLength:12000,disabled:busy,onChange:e=>input(e.target.value)}),
        h('div',{className:'row'},button(session?'发送':'发送到新会话',()=>perform(send),true,!text.trim()),
          session&&h(Confirm,{key:session,label:'停止',disabled:busy,note:'若任务刚好结束，停止请求会作用于下一轮。仍要停止吗？',
            run:()=>perform(async()=>{const r=await request('stop',{peer,sessionId:session});say(r.interrupted?'已停止':r.latched?'任务已空闲，下一轮将被停止。':'对端没有运行中的会话。');await read()})})))
      return h('section',{className:'rmob'},h('style',{},css),page,
        h('div',{role:'status',className:'bar '+(error?'err':'')},error||(busy?'正在处理…':notice)))
    }

    return {inject:['slots','locale'],apply(ctx){
      ctx.effect(()=>ctx.locale.register(ns,{zh:{title:'远程互联'},en:{title:'Remote devices'}}))
      const t=ctx.locale.bind(ns)
      ctx.effect(()=>ctx.slots.inject('settings.section',()=>ctx.slots.register({
        name:'settings.section',id:ns,order:56,label:()=>t('title'),locale:ns,inject:()=>({})
      },Section)))
    }}
  }
})
