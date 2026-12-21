import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import {fixture} from './ha-fixture.mjs';
import {haRegistry} from '../hub-catalog.mjs';
import {manageReceivers} from '../receiver-startup.mjs';
import {unavailable} from '../availability.mjs';

const f=fixture();
const frames=[];
class Socket {
  constructor(url) {
    this.url=url;
    queueMicrotask(()=>this.onmessage({data:JSON.stringify({type:'auth_required'})}));
  }
  send(data) {
    const command=JSON.parse(data);
    frames.push(command.type);
    const msg=command.type==='auth'?{type:'auth_ok'}:
      {type:'result',id:command.id,success:true,result:f.registry};
    queueMicrotask(()=>this.onmessage({data:JSON.stringify(msg)}));
  }
  close() {}
}
assert.deepEqual(await haRegistry(()=>assert.fail(), 'dummy',Socket),f.registry);
assert.deepEqual(frames,['auth','config/entity_registry/list']);
const fleet=manageReceivers(async def=>{
  const receiver=new EventEmitter();
  receiver.stop=async()=>{};
  return {player:{},pairing:{stop(){}},receiver,def};
},()=>{});
const code=fs.readFileSync(new URL('../index.mjs',import.meta.url),'utf8');
const actual=code.slice(code.indexOf('const unavailableOnce ='),code.indexOf('let friendlyNameSettingsServer'));
const refresh=new Function('fleet','cfg','discoverReceiverDefinitions','unavailable','log',
  'let receiverDefinitions=[],shuttingDown=false;\n'+actual+'\ndiscoveryReady=true;return refreshReceivers;')(
  fleet,f.cfg,async()=>f.catalog.definitions(await f.catalog.snapshot(),x=>x,true),unavailable,
  (level,msg,err)=>assert.fail(msg+err));
await refresh();
const initial=fleet.running.get('bucatarie'),stable=fleet.running.get('living');
assert.equal(fleet.running.size,7);
f.hubs[0].player.state='unavailable';
await refresh();
assert.equal(fleet.running.get('bucatarie'),initial);
await refresh();
assert(!fleet.running.has('bucatarie'));
f.hubs[0].player.state='idle';
await refresh();
assert.equal(fleet.running.get('bucatarie').def.port,initial.def.port);
await f.configure(rows=>{rows[0].active=false;rows.find(r=>r.entry===f.hubs[0].entry).active=false;});
await refresh();
assert(!fleet.running.has('group') && !fleet.running.has('bucatarie'));
assert.equal(fleet.running.get('living'),stable);
await f.configure(rows=>{for(const r of rows) r.active=true;});
await refresh();
assert(fleet.running.has('group') && fleet.running.has('bucatarie'));
f.rename(f.hubs[0],'player','media_player.insula');
f.rename(f.hubs[0],'sw','switch.liber');
await refresh();
assert(!fleet.running.has('bucatarie'));
assert.equal(fleet.running.get('insula').def.includeSwitchEntity,'switch.liber');
assert.equal(fleet.running.get('living'),stable);
assert.equal(new Set([...fleet.running.values()].map(item=>item.def.port)).size,7);
assert.equal(f.calls.length,0);
fleet.stop();
console.log('PASS: registry websocket, live DIAL refresh, two-read protection, port retention, activation, HA renames, unaffected peers');
