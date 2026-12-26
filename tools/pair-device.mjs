// Offline provisioning helper. Run on a trusted desktop only.
// node tools/pair-device.mjs public-input.json private-output-directory
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [, , input, dest]=process.argv
if(!input||!dest)throw Error('Usage: node tools/pair-device.mjs public-input.json new-directory')
const {hub,peers,node='DSHM'}=JSON.parse(readFileSync(input,'utf8'))
const key=s=>typeof s==='string'&&/^[A-Za-z0-9+/]{43}=$/.test(s)&&Buffer.from(s,'base64').toString('base64')===s
const name=s=>typeof s==='string'&&/^[A-Za-z0-9][\w.-]{1,110}$/.test(s)&&!['constructor','prototype','rmt'].includes(s.toLowerCase())
if(!key(hub?.pin)||typeof hub.host!=='string'||!/^[A-Za-z0-9.-]{1,253}$/.test(hub.host)||!Number.isInteger(hub.port)||hub.port<1||hub.port>65535)throw Error('Invalid hub')
if(!name(node)||!Array.isArray(peers)||!peers.length||peers.length>16||
  !peers.every(p=>name(p.name)&&key(p.controller)&&key(p.server))||
  new Set([node,...peers.map(p=>p.name)].map(s=>s.toLowerCase())).size!==peers.length+1)throw Error('Invalid or duplicate peer')
const keys={},pub={}
for(const purpose of ['mesh','controller','server']){
  const {x,d}=generateKeyPairSync('x25519').privateKey.export({format:'jwk'})
  keys[purpose]=Buffer.from(d,'base64url').toString('base64')
  pub[purpose]=Buffer.from(x,'base64url').toString('base64')
}
const data={version:1,node,hub:{host:hub.host,port:hub.port,pin:hub.pin},keys,peers:peers.map(({name,server,controller})=>({name,server,controller}))}
const save=(file,s)=>writeFileSync(join(dest,file),s,{flag:'wx',mode:0o600})
mkdirSync(dest,{mode:0o700})
save('phone-private.txt','DSHM1.'+Buffer.from(JSON.stringify(data)).toString('base64url'))
save('phone-public.json',JSON.stringify({node,...pub},null,2)+'\n')
console.log('Created phone-private.txt (phone only) and phone-public.json (for peer configuration).')
