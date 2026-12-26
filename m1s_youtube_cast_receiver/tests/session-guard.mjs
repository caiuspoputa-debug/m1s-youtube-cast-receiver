import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fixture } from './ha-fixture.mjs';
import Player from '../node_modules/yt-cast-receiver/dist/lib/Player.js';
import Constants from '../node_modules/yt-cast-receiver/dist/lib/Constants.js';

const src = fs.readFileSync(new URL('../index.mjs',import.meta.url),'utf8');
const code = src.slice(src.indexOf('class M1SPlayer extends Player {'),src.indexOf('\nasync function initializeVolume'));
const logger={debug(){},info(){},warn(){},error(){}};
async function setup() {
  const f=fixture();
  const players=new Map();
  let n=0;
  class Session {
    constructor(p,id) {
      this.active=true;this.url='http://lan/stream/'+p.definition.key+'/'+id+'.wav';
      this.track=0;this.transportLeadMs=0;
    }
    pause() {}
    expectedPath() {return new URL(this.url).pathname;}
    async queueTrack() {return ++this.track;}
    async waitTrackOutputStart() {return Date.now();}
    setTransportLeadMs() {}
    async stop() {this.active=false;}
  }
  const Type=new Function('Player','Constants','log','sleep','safeVideoId','ContinuousAudioSession','nextStreamSerial',
    'haService','haRequest','runtimePlayersByKey','setTimeout',code+'\nreturn M1SPlayer;')(
    Player,Constants,()=>{},async()=>{if(f.monitorWait) await f.monitorWait();},x=>x,Session,()=>++n,
    (id,service,data)=>f.service('media_player',service,{entity_id:id,...data}),
    async url=>structuredClone(f.states.find(s=>url==='/states/'+s.entity_id)),players,()=>({unref(){}}));
  f.get=async i=>{
    const d=await f.def(i);
    const p=new Type(d,f.guard);
    players.set(d.key,p);p.setLogger(logger);p.queue.setLogger(logger);
    p.startOwnershipMonitor=()=>{};p.startProgressUpdates=()=>{};
    p.refreshNextSourcePreparation=()=>{};p.scheduleHomeAssistantMetadata=()=>{};
    p.waitForTransportStarted=async()=>({at:Date.now(),exact:true});
    return p;
  };
  return f;
}
const a={id:'AAAAAAAAAAA',title:'A'},b={id:'BBBBBBBBBBB',title:'B'};
{
  const f=await setup();
  const p=await f.get(0);
  assert(await p.play(a,0));
  const wav=p.continuousSession;
  assert(await p.doPause()); assert(await p.doResume());assert(await p.doSeek(5));
  assert(await p.play(b,0));assert(await p.play(a,0));
  assert.equal(p.continuousSession,wav);
  assert.deepEqual(f.actions(),['turn_off','play_media']);
  assert(await p.doSetVolume({level:4}));
  assert(await p.stop());
  assert.deepEqual(f.actions(),['turn_off','play_media','volume_set','media_stop','turn_on']);
  assert.equal(await p.doSetVolume({level:20}),false);
  assert.equal(f.calls.length,5);
}
{
  const f=await setup(), p=await f.get(0), other=await f.get(1), g=await f.get('group');
  const first={id:'phone1'}, second={id:'phone2'};
  p.noteSenderConnected(first);other.noteSenderConnected(second);
  assert(await p.play(a,0));assert(await other.play(b,0));
  p.noteSenderDisconnected(first);
  g.noteSenderConnected(first);g.queueSameSenderIndividualRestoreForGroup(first);
  assert(await g.play(b,0));
  assert.deepEqual(f.actions(),['turn_off','play_media','turn_off','play_media','media_stop','turn_on','play_media']);
  assert.equal(f.calls[4][1],p.definition.entityId);
  assert.equal(f.calls[5][1],p.definition.includeSwitchEntity);
  assert.equal(other.continuousSession.active,true);
  await g.stop();await other.stop();
}
for (const mode of ['foreign','old-id','retire','stop-fails','notification','restart']) {
  const f=await setup(), h=f.hubs[0];
  const p=await f.get(0);
  h.player.attributes.is_volume_muted=true;p.musicSenderActive=true;
  assert(await p.play(a,0));
  assert.deepEqual(f.actions(),['turn_off','play_media','volume_set','volume_mute']);
  assert.equal(h.player.attributes.volume_level,0.02);
  if (mode==='foreign') h.player.attributes.media_content_id='http://foreign/stream/whatever';
  if (mode==='old-id') f.rename(h,'player','media_player.elsewhere');
  if (mode==='stop-fails') f.hook=async a=>{if(a==='media_stop') throw Error('Stop failed');};
  if (mode==='notification') h.member.state='playing_sound';
  if (mode==='restart') f.hook=async a=>{if(a==='media_stop') h.player.attributes.play_intent_generation++;};
  if (mode==='retire') {
    await p.retire();
    assert.equal(await p.play(b,0),false);
    assert.deepEqual(f.actions().slice(4),['media_stop','turn_on']);
  } else {
    if (!['stop-fails','restart'].includes(mode)) assert.equal(await p.doSetVolume({level:15}),false);
    await p.stop();
    assert.deepEqual(f.actions().slice(4),['stop-fails','restart'].includes(mode)?['media_stop']:[]);
  }
}
{
  const f=await setup(),p=await f.get(0);
  let release;
  f.onWait=ms=>ms===300?new Promise(r=>{release=r;}):undefined;
  const start=p.play(a,0);
  for(let i=0;i<30 && !release;i++) await new Promise(r=>setImmediate(r));
  assert(release);
  const stop=p.stop();release();
  await Promise.all([start,stop]);
  assert.deepEqual(f.actions(),['turn_off','turn_on']);
}
function externalPlay(f,source) {
  f.group.state='playing';
  f.a.media_content_id=source;
  f.a.resume_after_restart=true;
  f.a.media_intent_generation++;
  f.a.active_hubs=f.a.ready_hubs=[...f.a.selected_hubs];
  for (const h of f.hubs) h.member.ready_for_fanout=true;
}
for(const musicFirst of [true,false]) {
  const f=await setup(),g=await f.get('group');
  externalPlay(f,musicFirst?'radio':'aria');
  g.musicSenderActive=musicFirst;
  assert.equal(await g.play(a,0),true);
  assert.equal(g.channel,musicFirst?'YouTube Music':'YouTube');
  const first=g.continuousSession;
  assert.equal(f.a.media_content_id,first.url);
  g.musicSenderActive=!musicFirst;
  assert.equal(await g.play(b,0),true);
  assert.equal(g.channel,musicFirst?'YouTube':'YouTube Music');
  assert.equal(g.continuousSession,first);
  assert.deepEqual(f.actions(),['play_media']);
  externalPlay(f,'radio-b');
  // An explicit Play arrives before the ownership monitor saw the radio.
  assert.equal(await g.play(a,0),true);
  assert.equal(first.active,false);
  assert.notEqual(g.continuousSession,first);
  assert.equal(f.a.media_content_id,g.continuousSession.url);
  assert.deepEqual(f.actions(),['play_media','play_media']);
  externalPlay(f,'external-last');
  assert.equal(await g.doSetVolume({level:15}),false);
  assert.equal(await g.doSeek(15),false);
  await g.stop();
  assert.equal(f.a.media_content_id,'external-last');
  assert.equal(f.group.state,'playing');
  assert.deepEqual(f.actions(),['play_media','play_media']);
  assert(f.calls.every(([,id])=>id===f.cfg.targetEntity));
}
{
  const f=await setup(),g=await f.get('group');
  externalPlay(f,'radio-a');
  const prepare=g.prepareVideo.bind(g);
  g.prepareVideo=async (...args)=>{
    const prepared=await prepare(...args);
    externalPlay(f,'radio-b');
    return prepared;
  };
  assert.equal(await g.play(a,0),false);
  assert.equal(f.a.media_content_id,'radio-b');
  assert.deepEqual(f.actions(),[]);
  assert.equal(f.guard.busy(),false);
}
// Exercise the real asynchronous monitor, including a newer HA command
// that keeps the same media URL, and an external Stop retaining last_media_id.
for (const mode of ['same-url','stop','radio']) {
  const f=await setup(),g=await f.get('group');
  assert(await g.play(a,0));
  const old=g.continuousSession;
  if(mode==='stop') {
    f.group.state='idle';
    f.a.media_intent_generation++;
    f.a.last_media_id=f.a.media_content_id;
    delete f.a.media_content_id;
  } else externalPlay(f,mode==='same-url'?old.url:'next-radio');
  f.monitorWait=()=>new Promise(resolve=>setImmediate(resolve));
  delete g.startOwnershipMonitor;
  g.startOwnershipMonitor();
  for(let i=0;i<20 && g.ownershipMonitor;i++) await new Promise(resolve=>setImmediate(resolve));
  g.stopOwnershipMonitor();
  assert.equal(old.active,false,mode);
  assert.equal(g.ownsTarget,false);
  assert.equal(f.guard.busy(),false);
  assert.deepEqual(f.actions(),['play_media']);
  assert.equal(f.group.state,mode==='stop'?'idle':'playing');
}
console.log('PASS: production YT/YTM Player + simulated HA, same sender handoff, mute, cancellation, group takeover and ownership protection');
