import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCatalog,domain } from '../hub-catalog.mjs';
import { createMembership } from '../membership.mjs';
import { DEFAULT_INDIVIDUAL_MATCH } from '../receiver-discovery.mjs';

const dirs=[];
process.once('exit',()=>{ for(const dir of dirs) fs.rmSync(dir,{recursive:true,force:true}); });
export const rooms = ['bucatarie','living','balcon','camera_de_oaspeti','baie','dormitor'];
export function fixture(names=rooms) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'m1s-yt-'));
  dirs.push(dir);
  const cfg = {targetEntity:'media_player.m1s_media_group',dialPort:8099,maxReceivers:16,
    individualMatch:DEFAULT_INDIVIDUAL_MATCH,includeIndividual:true,deviceName:'MP Grup M1S',
    individualFriendlyNames:new Map(),autoRemoveIndividualFromGroup:true,autoRestoreIndividualToGroup:true,autoRemoveGroupDelayMs:300};
  const a = {transport:'clocked_shared_pcm_timeline',selected_hubs:[],ready_hubs:[],active_hubs:[],offline_hubs:[],
    priority_sound_hubs:[],individual_hubs:[],member_diagnostics_by_entry_id:{},resume_after_restart:false,
    source_rebuffering:false,media_intent_generation:9,volume_level:0.03,is_volume_muted:false};
  const group = {entity_id:cfg.targetEntity,state:'idle',attributes:a};
  const registry = [], states = [group], calls = [], logs = [], waits = [];
  let tick=0;
  const stamp = () => new Date(1700000000000 + ++tick).toISOString();
  const hubs = names.map((name,i) => {
    const entry = '01KCATALOG'+i;
    const member = a.member_diagnostics_by_entry_id[entry] = {name:'Aqara M1S Zigbee Router',host:'192.168.0.'+(221+i),
      ready_for_fanout:false,state:'waiting_for_sync'};
    const tag = member.name+'@'+member.host;
    a.selected_hubs.push(tag);
    const player = {entity_id:'media_player.'+name,state:'idle',last_changed:stamp(),
      attributes:{friendly_name:'MP '+name,single_request_policy:'latest_request_wins',play_intent_generation:0,
        volume_level:0.03,is_volume_muted:false,volume_apply_mode:'hub_alsa_softvol',resume_after_reconnect:false}};
    const sw = {entity_id:'switch.grup_'+name,state:'on',last_changed:stamp(),
      attributes:{friendly_name:'Router '+name+' Include in M1S Media Group',icon:'mdi:speaker-multiple'}};
    states.push(player,sw);
    const rp = {entity_id:player.entity_id,config_entry_id:entry,disabled_by:null,platform:domain,unique_id:entry+'_radio'};
    const rs = {...rp,entity_id:sw.entity_id,unique_id:entry+'_media_group_member',original_name:'Include in M1S Media Group',original_icon:'mdi:speaker-multiple'};
    registry.push(rp,rs);
    return {entry,member,tag,player,sw,rp,rs};
  });
  const f = {dir,cfg,group,a,hubs,states,registry,calls,logs,waits,stamp};
  f.rename = (h,field,id) => {
    h[field].entity_id = id;
    h[field === 'player' ? 'rp' : 'rs'].entity_id = id;
  };
  f.select = (h,on) => {
    h.sw.state = on ? 'on' : 'off';
    h.sw.last_changed = stamp();
    for (const k of ['active_hubs','ready_hubs','selected_hubs']) a[k] = a[k].filter(id => id !== h.tag);
    if (on) a.selected_hubs.push(h.tag);
    h.member.state = on ? 'waiting_for_sync' : 'excluded';
    h.member.ready_for_fanout=false;
  };
  f.service = async (domain,action,data) => {
    calls.push([action,data.entity_id || data.notification_id,data]);
    const h = hubs.find(h => [h.sw.entity_id,h.player.entity_id].includes(data.entity_id));
    const s = h?.player || group;
    const g = s === group;
    if (f.hook) {
      const result = await f.hook(action,h,data);
      if (result !== undefined) return result;
    }
    if (domain === 'switch') {
      f.select(h,action === 'turn_on');
      return [structuredClone(h.sw)];
    }
    if (action === 'play_media' || action === 'media_stop') {
      const play = action === 'play_media';
      s.state = play ? 'playing':'idle';
      if (play) s.attributes.media_content_id=data.media_content_id;
      s.attributes[g?'media_intent_generation':'play_intent_generation']++;
      s.attributes[g?'resume_after_restart':'resume_after_reconnect']=play;
      if (h && play) h.member.state='playing_individual';
    }
    if (action === 'volume_set') s.attributes.volume_level=data.volume_level;
    if (action === 'volume_mute') s.attributes.is_volume_muted=data.is_volume_muted;
    return [];
  };
  f.load = async () => {
    if (f.onLoad) await f.onLoad();
    return structuredClone({registry,states});
  };
  f.restart = () => {
    f.catalog = createCatalog({load:f.load,cfg,displayName:s => s.attributes.friendly_name,
      file:path.join(dir,'config.json'),busy:() => f.busy || f.guard.busy()});
    f.guard = createMembership({catalog:f.catalog,cfg,service:f.service,log:(...args)=>logs.push(args),file:path.join(dir,'journal.json'),
      timeout:40,poll:10,wait:async ms=>{waits.push(ms);if (f.onWait) await f.onWait(ms);}});
  };
  f.restart();
  f.defs = async () => f.catalog.definitions(await f.catalog.snapshot(),id => id);
  f.def = async (index=0) => (await f.defs()).find(d => d.entry === (index === 'group'?'group':hubs[index].entry));
  f.actions = () => calls.map(c => c[0]);
  f.configure = async edit => {
    const form = await f.catalog.settings();
    edit(form.items);
    return f.catalog.settings(form);
  };
  f.begin = async (i=0,current=()=>{}) => f.guard.begin(await f.def(i),current);
  f.play = async (p,current=()=>{}) => f.guard.play(p,{media_content_id:'http://simulated/stream/'+p.def.key+'/'+tick+'.wav'},current);
  f.start = async i => { const p = await f.begin(i); await f.play(p); return p; };
  return f;
}
