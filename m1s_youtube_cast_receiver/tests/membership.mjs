import assert from 'node:assert/strict';
import { fixture } from './ha-fixture.mjs';

const commands=['turn_off','play_media','media_stop','turn_on'];
const noop=()=>{};
{
  const f=fixture();
  for (let i=0;i<3;i++) {
    const p=await f.start();
    assert.equal(await f.guard.owned(p),true);
    await assert.rejects(f.configure(()=>{}),/sesiunea/);
    assert.equal(await f.guard.end(p),true);
    assert.equal(f.hubs[0].sw.state,'on');
    assert.deepEqual(f.actions().slice(i*4),commands);
    assert.equal(f.guard.busy(),false);
  }
  assert.deepEqual(f.waits,[300,300,300]);
  assert(f.calls.every(([,id])=>[f.hubs[0].sw.entity_id,f.hubs[0].player.entity_id].includes(id)));
}
{
  const f=fixture(),h=f.hubs[0];
  f.select(h,false);
  const p=await f.start();
  assert.equal(await f.guard.end(p),true);
  assert.deepEqual(f.actions(),['play_media','media_stop']);
  assert.deepEqual(f.waits,[]);
}
{
  const f=fixture();
  f.cfg.autoRemoveIndividualFromGroup=false;
  await assert.rejects(f.begin(),/dezactivată/);
  assert.deepEqual(f.calls,[]);
  f.cfg.autoRemoveIndividualFromGroup=true;
  f.cfg.autoRestoreIndividualToGroup=false;
  f.cfg.autoRemoveGroupDelayMs=0;
  await f.guard.end(await f.start());
  assert.deepEqual(f.actions(),commands.slice(0,3));
  assert.deepEqual(f.waits,[0]);
}
for (const mode of ['delay','never','receipt','throw']) {
  const f=fixture(),h=f.hubs[0];
  f.hook=async action=>{
    if (action!=='turn_off') return;
    if (mode==='throw') throw Error('HA refused');
    h.sw.state='off';h.sw.last_changed=f.stamp();
    h.member.ready_for_fanout=true;
    f.a.ready_hubs.push(h.tag);f.a.active_hubs.push(h.tag);
    return mode==='receipt'?[]:[structuredClone(h.sw)];
  };
  f.onWait=ms=>{
    if (mode!=='delay' || ms===300) return;
    switch (f.waits.length) {
      case 1:f.a.selected_hubs=[];h.member.state='excluded';break;
      case 2:f.a.ready_hubs=[];break;
      case 3:f.a.active_hubs=[];break;
      case 4:h.member.ready_for_fanout=false;break;
    }
  };
  if (mode==='delay') {
    const p=await f.start();
    assert.deepEqual(f.waits,[10,10,10,10,300]);
    assert.equal(await f.guard.end(p),true);
    assert.deepEqual(f.actions(),commands);
  } else {
    await assert.rejects(f.begin());
    assert.deepEqual(f.actions(),['turn_off']);
  }
}
{
  const f=fixture(),d=await f.def();
  f.states.splice(f.states.indexOf(f.hubs[0].sw),1);
  await assert.rejects(f.guard.begin(d,noop),/Comutator/);
  assert.deepEqual(f.calls,[]);
}
for (const mode of ['cancel','source','priority','switch','failure','changedBinding','lateReady']) {
  const f=fixture(),h=f.hubs[0];
  if (mode==='cancel') {
    f.onWait=ms=>{if (ms===300) f.cancelled=true;};
    await assert.rejects(f.begin(0,()=>{if(f.cancelled) throw Error('cancelled');}),/cancelled/);
  } else {
    const p=await f.begin();
    if (mode==='source') h.player.attributes.media_content_id='new-radio';
    if (mode==='priority') f.a.priority_sound_hubs.push(h.tag);
    if (mode==='switch') h.sw.last_changed=f.stamp();
    if (mode==='failure') f.hook=async a=>{if (a==='play_media') throw Error('Play failed');};
    if (mode==='changedBinding') h.rs.config_entry_id='other';
    if (mode==='lateReady') h.member.ready_for_fanout=true;
    await assert.rejects(f.play(p));
    await f.guard.end(p);
  }
  assert.deepEqual(f.actions(),mode==='cancel'?['turn_off','turn_on']:
    mode==='failure'?['turn_off','play_media','turn_on']:['turn_off'],mode);
}
for (const mode of ['stop-failed','stuck','intervened','after-stop','priority','player','switch','group','external','restart','restart-external']) {
  const f=fixture(),h=f.hubs[0],p=await f.start();
  if (mode==='stop-failed') f.hook=async a=>{if(a==='media_stop') throw Error('stop error');};
  if (mode==='stuck') f.hook=async a=>a==='media_stop'?[]:undefined;
  if (mode==='intervened') h.sw.last_changed=f.stamp();
  if (mode==='after-stop') f.hook=async a=>{
    if (a==='media_stop') {h.player.attributes.media_content_id='http://radio/';return [];}
  };
  if (mode==='priority') h.member.state='playing_sound';
  if (mode==='player') h.rp.config_entry_id='other';
  if (mode==='switch') h.rs.config_entry_id='other';
  if (mode==='group') f.a.media_intent_generation++;
  if (mode.includes('external')) h.player.attributes.media_content_id='http://radio/?previous='+p.url;
  if (mode.startsWith('restart')) {f.restart();await f.guard.recover();await f.guard.recover();}
  else assert.equal(await f.guard.end(p),false,mode);
  const stopSafe=['stop-failed','stuck','intervened','after-stop','group','restart'].includes(mode);
  assert.deepEqual(f.actions(),commands.slice(0,mode==='restart'?4:stopSafe?3:2),mode);
}
{
  const f=fixture();
  await f.begin();
  f.restart();await f.guard.recover();await f.guard.recover();
  assert.deepEqual(f.actions(),['turn_off','turn_on']);
}
{
  const f=fixture(),h=f.hubs[0];
  f.group.state='playing';f.a.resume_after_restart=true;f.a.media_content_id='radio';
  f.a.active_hubs=[h.tag];
  await assert.rejects(f.begin());
  f.a.active_hubs.push(f.hubs[1].tag);
  await f.guard.end(await f.start());
  assert.deepEqual(f.actions(),commands);
  assert(f.calls.every(([,id])=>id!==f.cfg.targetEntity));
}
for (const mode of ['stop','partial','manual','group-disabled','busy','restart','new-source']) {
  const f=fixture();
  f.select(f.hubs[2],false);
  const old=await f.def(0), group=await f.def('group');
  await f.configure(rows=>{
    for(const h of f.hubs.slice(0,3)) rows.find(r=>r.entry===h.entry).active=false;
    if (mode==='group-disabled') rows[0].active=false;
  });
  assert.equal(await f.def(0),undefined);
  await assert.rejects(f.guard.begin(old,noop));
  if (mode==='busy') { f.group.state='playing';f.a.media_content_id='other'; }
  if (mode==='group-disabled' || mode==='busy') {
    await assert.rejects(f.guard.begin(group,noop));assert.deepEqual(f.actions(),[]);continue;
  }
  if (mode==='partial') {
    f.hook=async (a,h)=>{if(a==='turn_off' && h===f.hubs[1]) throw Error('failed');};
    await assert.rejects(f.begin('group'));
    assert.deepEqual(f.actions(),['turn_off','turn_off','turn_on']);
    assert.equal(f.hubs[0].sw.state,'on');continue;
  }
  const p=await f.start('group');
  assert.deepEqual(f.actions(),['turn_off','turn_off','play_media']);
  assert.equal(f.a.selected_hubs.length,3);
  assert.equal(f.guard.forbidden(f.a),false);
  if (mode==='manual') {
    f.select(f.hubs[1],true); assert.equal(f.guard.forbidden(f.a),true);
    f.select(f.hubs[1],false);
  }
  if (mode==='new-source') f.hubs[0].player.attributes.play_intent_generation++;
  if (mode==='restart') {f.restart();await f.guard.recover();}
  else await f.guard.end(p);
  assert.equal(f.hubs[2].sw.state,'off');
  assert.equal(f.hubs[0].sw.state,mode==='new-source'?'off':'on');
  assert.equal(f.hubs[1].sw.state,mode==='manual'?'off':'on');
  assert.equal(f.calls[3][0],'media_stop');
  assert.equal(f.calls[3][1],f.cfg.targetEntity);
  assert.equal(f.calls.length,['manual','new-source'].includes(mode)?5:6);
}
console.log('PASS: membership, 3 cycles, switches, delay and timeout, cancellation, failure, external source, priority, restart, group exclusions and independent restoration');
