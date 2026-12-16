import assert from 'node:assert/strict';

import {manageReceivers} from '../receiver-startup.mjs';
import App from '../node_modules/yt-cast-receiver/dist/lib/app/YouTubeApp.js';
import RPC from '../node_modules/yt-cast-receiver/dist/lib/app/RPCConnection.js';
import Player from '../node_modules/yt-cast-receiver/dist/lib/Player.js';
import {CLIENTS} from '../node_modules/yt-cast-receiver/dist/lib/Constants.js';

const timers = new Map(), denied = new Set(), calls = [], writes = [];
const old = global.setTimeout;
global.setTimeout = (fn,ms,...args) => {
  if (ms < 60000 || ms === 1000000) return old(fn,ms,...args);
  const t = old(fn,ms,...args);
  timers.set(t,{fn,ms});
  return t;
};
async function tick() {
  const [timer,task] = [...timers].find(([t])=>!t._destroyed);
  clearTimeout(timer);
  assert(task.ms >= 120000);
  await task.fn();
}
RPC.prototype.connect = async () => {};
RPC.prototype.close = () => {};
const yt = CLIENTS.YT.theme, music = CLIENTS.YTMUSIC.theme;
let tokens = 0;
global.fetch = async (url,opt) => {
  if (url.includes('get_lounge_token_batch')) return Response.json({screens:[{loungeToken:'fixture'+(++tokens),refreshIntervalInMillis:1000000}]});
  if (opt?.body?.get('count')==='0') {
    const params = new URL(url).searchParams;
    const theme = params.get('theme');
    calls.push(theme);
    if (denied.has(theme)) return new Response('forbidden',{status:403,headers:{'Retry-After':'120'}});
    return new Response('[0,["c","fixture","",8]]\n[1,["S","fixture-session"]]');
  }
  return new Response('[]');
};
function create() {
  const player = new Player();
  player.reset = async()=>{};
  const app = new App(player,{screenName:'MP',logger:{debug(){},warn(){},info(){},error(){}},
    dataStore:{async get(key){return key==='app.pid'?'pid':{deviceId:key,screenIdSecret:'synthetic',screenId:'test'+key}},async set(k,v){writes.push([k,v])}}});
  return {player,app};
}
for (const theme of [music,yt]) {
  const {player,app}=create();
  denied.add(theme);
  calls.length=0; writes.length=0;
  await app.start();
  assert.equal(player.castClients[theme===music?'YTMUSIC':'YT'],'HTTP 403');
  assert.equal(writes.length,1);
  await assert.rejects(app.launch('pairingCode=x&theme='+theme),/offline/);
  denied.clear();
  const before=tokens;
  await tick();
  assert.equal(tokens,before+1);
  assert.deepEqual(player.castClients,{YT:'ready',YTMUSIC:'ready'});
  assert.equal(calls.length,3);
  assert.equal(calls[2],theme);
  assert.equal(writes[1][1].deviceId,'mdxContext.'+theme);
  await app.stop();
}
denied.add(yt);denied.add(music);
const fleet=manageReceivers(async def=>{
  const {player,app}=create();
  await app.start();
  return {player,receiver:app,pairing:{stop(){}}};
},()=>{});
await fleet.launch({key:'group'});
assert.equal(fleet.states.get('group').reason,'HTTP 403');
assert.equal(fleet.running.size,0);
denied.clear();
for (let i=0;i<12;i++) await fleet.launch({key:i});
assert.equal(fleet.running.size,12);
const first=fleet.running.get(0);
await tick();
assert.equal(fleet.running.size,13);
assert.equal(fleet.running.get(0),first);
fleet.stop();
for (const item of fleet.running.values()) await item.receiver.stop();
assert([...timers.keys()].every(t=>t._destroyed));
import net from 'node:net';
import Receiver from '../node_modules/yt-cast-receiver/dist/lib/YouTubeCastReceiver.js';
const busy = net.createServer();
await new Promise((resolve,reject)=>busy.once('error',reject).listen(0,'0.0.0.0',resolve));
try {
  const blocked = manageReceivers(async () => {
    const player = new Player();
    player.reset=async()=>{};
    const receiver = new Receiver(player,{device:{name:'MP fixture'},dial:{port:busy.address().port},
      dataStore:{async get(k){return k==='app.pid'?'pid':{deviceId:k,screenIdSecret:'synthetic',screenId:k}},async set(){},setLogger(){}},
      logLevel:'none'});
    await receiver.start();
    return {player,receiver};
  },()=>{});
  await blocked.launch({key:'busy'});
  blocked.stop();
  assert.equal(blocked.states.get('busy').reason,'EADDRINUSE');
} finally { busy.close(); }
console.log('PASS: occupied DIAL port');
console.log('PASS: YT/YTM 403 isolation, Retry-After, fresh token, stable ID, 12/13 -> 13/13, shutdown');

