import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { readRecords, writeAtomic } from './hub-catalog.mjs';

const requireState = (ok,reason) => { if (!ok) throw Error(reason); };
const media = s => s.attributes.media_content_id || s.attributes.media_content_url || s.attributes.last_media_id || '';
const intent = s => s.attributes.play_intent_generation ?? s.attributes.media_intent_generation;
const idle = s => s?.state === 'idle' && !s.attributes.resume_after_reconnect &&
  !s.attributes.resume_after_restart && !s.attributes.source_rebuffering;
const signature = s => createHash('sha256').update(JSON.stringify([s.state, intent(s), media(s),
  s.attributes.resume_after_reconnect, s.attributes.resume_after_restart, s.attributes.source_rebuffering])).digest('hex');
// Buffering and automatic recovery can change during preparation without
// changing the source. A newer Play (even for the same URL) or Stop cannot.
const groupReady = s => ['idle','playing','paused','buffering'].includes(s.state)
  && Number.isInteger(s.attributes.media_intent_generation);
const groupSource = s => createHash('sha256').update(JSON.stringify([intent(s),media(s)])).digest('hex');
const currentTarget = (model,p) => p.def.isGroup ? model.group : model.hubs.get(p.def.entry)?.player;
const separate = (m,h) => !h.row.selected && !h.member.ready_for_fanout &&
  !m.group.attributes.active_hubs.includes(h.tag) && !m.group.attributes.ready_hubs.includes(h.tag);
const excluded = (m,h) => separate(m,h) && h.member.state === 'excluded' && h.sw.state === 'off';
const identity = h => ({entry:h.row.entry,entityId:h.row.entityId,includeSwitchEntity:h.row.switchInfo.id});

function verifiedHub(m,binding) {
  const h = m.hubs.get(binding.entry);
  requireState(h && !h.row.error && h.row.entityId === binding.entityId && h.row.switchInfo.id === binding.includeSwitchEntity,
    h?.row.error || 'Asocierea M1S s-a schimbat. Verifică Nume Cast M1S.');
  return h;
}

function verifyTarget(m,def) {
  if (def.isGroup) {
    requireState(m.groupRow.active && m.group.entity_id === def.entityId,'Grup dezactivat sau schimbat');
  } else {
    const h = verifiedHub(m,def);
    requireState(h.row.active && h.row.matches,'Player dezactivat sau exclus de filtru');
  }
}

function verifyStart(m,p) {
  verifyTarget(m,p.def);
  requireState(p.def.isGroup
    ? groupReady(m.group) && groupSource(m.group) === p.groupSource
    : signature(m.group) === p.groupBefore && signature(currentTarget(m,p)) === p.before,
    'Sursa sau starea s-a schimbat în timpul pornirii');
  for (const binding of p.bindings) {
    const h = verifiedHub(m,binding);
    requireState(signature(h.player) === binding.before && idle(h.player) &&
      h.player.attributes.volume_level === binding.volume && h.player.attributes.is_volume_muted === binding.muted,
      'Hubul este ocupat sau a intervenit utilizatorul');
    if (binding.changed) requireState(h.sw.last_changed === binding.changed && h.sw.state === 'off',
      'Comutator schimbat manual');
  }
}

function verifyParticipants(m) {
  const selected = [...m.hubs.values()].filter(h => h.row.selected);
  requireState(selected.length === m.group.attributes.selected_hubs.length &&
    selected.every(h => h.row.active) && selected.some(h => h.row.online && !h.row.priority &&
      !m.group.attributes.individual_hubs?.includes(h.tag) && idle(h.player)),
    'Grupul nu are un hub activ disponibil sau conține un membru neconfirmat');
}

function ours(m,p) {
  verifyTarget(m,p.def);
  const target = currentTarget(m,p);
  return !!p.url && intent(target) === p.generation + 1 && media(target) === p.url &&
    ['playing','buffering','paused'].includes(target.state);
}

function stopped(m,p) {
  const target = currentTarget(m,p);
  return idle(target) && intent(target) === p.generation + 2 && (!media(target) || media(target) === p.url);
}

export function createMembership({catalog,cfg,service,log=()=>{},file='/data/cast-membership.json',
  timeout=4000,poll=100,wait=delay}) {
  const records = readRecords(file);
  const live = new Set();
  const warn = (p,error) => log('warn','[' + p.def.name + '] ' + error.message);
  function persist(p) {
    if (!p.bindings.some(b => b.changed && !b.done)) records.delete(p.id);
    else records.set(p.id,p);
    writeAtomic(file,[...records]);
  }
  async function until(check,reason) {
    const deadline = Date.now()+timeout;
    for (let i=0;i<=Math.ceil(timeout/poll);i++) {
      if (await check()) return;
      if (Date.now() >= deadline) break;
      if (i < Math.ceil(timeout/poll)) await wait(poll);
    }
    throw Error(reason);
  }

  // A receipt belongs to this request only when HA returned the changed
  // switch in the service response. A later GET alone cannot prove ownership.
  async function detach(p,b,current) {
    const m = await catalog.snapshot();
    verifyStart(m,p);
    const h = verifiedHub(m,b);
    requireState(h.sw.state === 'on' && h.row.selected && h.sw.last_changed === b.initial,
      'Selecția grupului s-a schimbat înainte de desprindere');
    if (!p.def.isGroup && !idle(m.group)) {
      requireState(m.group.attributes.active_hubs.some(tag => tag !== h.tag),
        'Nu desprind ultimul hub al unui grup care redă');
    }
    current();
    const response = await service('switch','turn_off',{entity_id:b.includeSwitchEntity});
    const receipt = Array.isArray(response) && response.find(s => s.entity_id === b.includeSwitchEntity && s.state === 'off');
    requireState(receipt?.last_changed && receipt.last_changed !== b.initial,'HA nu a confirmat comanda de desprindere');
    b.changed = receipt.last_changed;
    persist(p);
    current();
  }

  async function confirm(p,current) {
    const m = await catalog.snapshot();
    current();
    verifyStart(m,p);
    return p.bindings.every(b => excluded(m,verifiedHub(m,b)));
  }

  async function begin(def,current,requestedGroup) {
    const p = {id:randomUUID(),def,bindings:[],phase:'preparing'};
    live.add(p.id);
    try {
      const m = await catalog.snapshot();
      current();
      verifyTarget(m,def);
      const target = currentTarget(m,p);
      if (def.isGroup) {
        requireState(groupReady(target),'Grup indisponibil pentru redare');
        requireState(!requestedGroup || (requestedGroup.generation === intent(target)
          && requestedGroup.mediaId === media(target)), 'O comandă mai nouă a schimbat sursa grupului');
        p.groupSource = groupSource(target);
      } else {
        requireState(idle(target),'Player ocupat de altă sursă sau în curs de reluare');
      }
      p.generation = intent(target);
      p.before = signature(target);
      p.groupBefore = signature(m.group);
      const candidates = def.isGroup ? [...m.hubs.values()].filter(h => !h.row.active &&
        (!separate(m,h) || h.sw?.state === 'on')) : [verifiedHub(m,def)];
      if (def.isGroup) requireState([...m.hubs.values()].some(h => h.row.active && h.row.selected && h.row.online &&
        !h.row.priority && idle(h.player)),'Nu există huburi active selectate pentru grup');
      for (const h of candidates) {
        const binding = identity(h);
        verifiedHub(m,binding);
        requireState(idle(h.player),'Hub ocupat de altă sursă');
        requireState(excluded(m,h) || (h.row.selected && h.sw.state === 'on'),
          'Selecția din MP Group nu confirmă starea comutatorului');
        requireState(def.isGroup || !h.row.selected || cfg.autoRemoveIndividualFromGroup,
          'Hubul este în grup, iar desprinderea automată este dezactivată');
        requireState(![...records.values()].some(other => other.bindings.some(r => r.entry === binding.entry && !r.done)),
          'Revenirea în grup este în curs');
        p.bindings.push({...binding,initial:h.sw.last_changed,selected:h.row.selected,before:signature(h.player),
          volume:h.player.attributes.volume_level,muted:h.player.attributes.is_volume_muted});
      }
      for (const b of p.bindings) if (b.selected) await detach(p,b,current);
      if (p.bindings.some(b => b.changed)) await until(() => confirm(p,current),'HA nu a confirmat ieșirea completă din grup');
      if (p.bindings.some(b => b.changed)) await wait(cfg.autoRemoveGroupDelayMs);
      current();
      return p;
    } catch (error) {
      await end(p);
      throw error;
    }
  }

  async function play(p,data,current) {
    const m = await catalog.snapshot();
    verifyStart(m,p);
    for (const b of p.bindings) {
      const h = verifiedHub(m,b);
      requireState(excluded(m,h) && h.sw.last_changed === (b.changed || b.initial),'Hubul nu mai este separat');
    }
    if (p.def.isGroup) {
      verifyParticipants(m);
      requireState(!forbidden(m.group.attributes) && ![...m.hubs.values()].some(h => !h.row.active && h.sw?.state === 'on'),
        'Un hub dezactivat a revenit în grup în timpul pornirii');
    }
    current();
    p.url = data.media_content_id;
    p.phase = 'sent';
    if (records.has(p.id)) persist(p);
    try {
      // MP Group serializes play_media and supersedes the older intent.
      // Pre-stopping here would discard the old source on a rejected Play.
      if (p.def.isGroup && !idle(m.group)) {
        log('info','[' + p.def.name + '] Group source replacement requested. Previous intent=' + p.generation);
      }
      await service('media_player','play_media',{...data,entity_id:p.def.entityId});
    } catch (error) {
      // A transport timeout does not prove that HA rejected the command.
      if (['AbortError','TimeoutError','TypeError'].includes(error.name)) p.uncertain = true;
      throw error;
    }
    await until(async () => {
      const after = await catalog.snapshot();
      if (ours(after,p)) return true;
      requireState(signature(currentTarget(after,p)) === p.before,'Altă sursă a preluat playerul');
      return false;
    },'HA nu a confirmat fluxul Cast');
    p.phase = 'playing';
    if (records.has(p.id)) persist(p);
  }

  async function owned(p,forVolume = false) {
    if (!p || p.phase !== 'playing') return false;
    try {
      const m = await catalog.snapshot();
      if (!ours(m,p) || p.phase !== 'playing') return false;
      if (p.def.isGroup) {
        if ([...m.hubs.values()].some(h => !h.row.active && !separate(m,h))) return false;
      } else {
        const h = verifiedHub(m,p.def);
        if (!separate(m,h) || h.sw.state !== 'off' ||
            h.sw.last_changed !== (p.bindings[0].changed || p.bindings[0].initial)) return false;
      }
      return forVolume ? currentTarget(m,p) : true;
    } catch (error) { warn(p,error); return false; }
  }

  async function stopOwned(p,m) {
    if (stopped(m,p)) return;
    if (p.phase !== 'stopping') {
      requireState(ours(m,p),'Sursa s-a schimbat. Stop anulat.');
      p.phase = 'stopping';
      if (records.has(p.id)) persist(p);
      await service('media_player','media_stop',{entity_id:p.def.entityId});
    }
    await until(async () => {
      const after = await catalog.snapshot();
      verifyTarget(after,p.def);
      if (stopped(after,p)) return true;
      requireState(ours(after,p),'Stop neconfirmat sau preluare externă');
      return false;
    },'Stop neconfirmat. Grupul nu a fost modificat.');
  }

  async function restore(p,b) {
    const m = await catalog.snapshot();
    verifyTarget(m,p.def);
    const h = verifiedHub(m,b);
    requireState(h.sw.state === 'off' && h.sw.last_changed === b.changed && separate(m,h) &&
      ['excluded','playing_individual'].includes(h.member.state) && idle(h.player),
      'Nu restabilesc ' + b.includeSwitchEntity + ' după o intervenție sau o schimbare de stare');
    requireState(p.def.isGroup ? signature(h.player) === b.before : signature(m.group) === p.groupBefore,
      'S-a schimbat sursa individuală sau cea a grupului');
    requireState(p.phase === 'stopped' ? stopped(m,p) : signature(currentTarget(m,p)) === p.before,
      'Nu există o confirmare sigură de final');
    // Persist the attempt first, so a restart never replays a switch command.
    b.done = true;
    persist(p);
    await service('switch','turn_on',{entity_id:b.includeSwitchEntity});
    await until(async () => {
      const after = await catalog.snapshot();
      const hub = verifiedHub(after,b);
      return hub.sw.state === 'on' && hub.row.selected && hub.member.state !== 'excluded';
    },'HA nu a confirmat revenirea în grup pentru ' + b.includeSwitchEntity);
  }

  async function end(p,external=false,recovery=false) {
    if (!p || p.closing) return false;
    Object.defineProperty(p,'closing',{value:true});
    let ok = true;
    try {
      requireState(!external,'Sursă externă. Nicio comandă către HA.');
      if (p.phase !== 'preparing') {
        const m = await catalog.snapshot();
        verifyTarget(m,p.def);
        if (p.phase === 'sent' && signature(currentTarget(m,p)) === p.before) {
          requireState(!recovery && !p.uncertain,'Comandă Play întreruptă, rezultat incert');
          p.phase = 'preparing';
        } else {
          await stopOwned(p,m);
          p.phase = 'stopped';
          if (records.has(p.id)) persist(p);
        }
      }
      if (p.def.isGroup || cfg.autoRestoreIndividualToGroup) {
        for (const b of p.bindings) if (b.changed && !b.done) {
          try { await restore(p,b); } catch (error) { warn(p,error); ok=false; }
        }
      }
    } catch (error) { warn(p,error); ok=false; }
    finally {
      live.delete(p.id);
      if (records.delete(p.id)) writeAtomic(file,[...records]);
    }
    return ok;
  }

  async function recover() {
    if (![...records.keys()].some(id => !live.has(id))) return;
    // Leave the journal intact while HA itself is starting up.
    await catalog.snapshot();
    for (const p of [...records.values()]) if (!live.has(p.id)) await end(p,false,true);
  }
  function forbidden(a) {
    return catalog.disabled().some(entry => {
      const member = a.member_diagnostics_by_entry_id?.[entry];
      if (!member) return false;
      const id = member.name + '@' + member.host;
      return member.ready_for_fanout || ['selected_hubs','active_hubs','ready_hubs'].some(k => a[k]?.includes(id));
    });
  }
  return {begin,play,owned,end,recover,forbidden,busy:() => live.size > 0 || records.size > 0};
}
