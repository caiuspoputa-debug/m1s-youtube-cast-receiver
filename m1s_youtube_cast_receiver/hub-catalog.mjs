import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { castFriendlyName, friendlyNameBase, friendlyNameOverride } from './friendly-names.mjs';
import { DEFAULT_INDIVIDUAL_MATCH, individualReceiverMatches } from './receiver-discovery.mjs';

export const domain = 'aqara_m1s_zigbee_router';
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const label = member => member.name + '@' + member.host;
export const available = s => !!s && !['unknown','unavailable'].includes(s.state);
const fields = ['player', 'switch'];
const prefix = { player: 'media_player.', switch: 'switch.' };
const entryPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const validId = id => /^(?:media_player|switch)\.[a-z0-9_]{1,248}$/.test(id);

export function writeAtomic(file, value) {
  fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2) + '\n', {mode:0o600});
  fs.renameSync(file + '.tmp', file);
}

export function readRecords(file) {
  if (!fs.existsSync(file)) return new Map();
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(data)) throw Error('Fișier de configurare invalid');
  return new Map(data);
}

// Read registry identifiers, including original names/icons independent of UI overrides.
// A constrained Supervisor token can still resolve config entries with HA templates.
export async function haRegistry(api, token, WebSocketClient = globalThis.WebSocket) {
  try {
    return await new Promise((resolve, reject) => {
      const ws = new WebSocketClient('ws://supervisor/core/websocket');
      const timer = setTimeout(() => finish(null), 5500);
      function finish(rows) {
        clearTimeout(timer);
        ws.onclose = ws.onerror = ws.onmessage = null;
        ws.close();
        if (Array.isArray(rows)) resolve(rows.filter(r => r.platform === domain));
        else reject(Error('Registru HA indisponibil'));
      }
      ws.onerror = ws.onclose = () => finish(null);
      ws.onmessage = ({data}) => {
        try {
          const msg = JSON.parse(data);
          if (msg.type === 'auth_required') ws.send(JSON.stringify({type:'auth',access_token:token}));
          else if (msg.type === 'auth_ok') ws.send(JSON.stringify({type:'config/entity_registry/list',id:1}));
          else if (msg.type === 'result' && msg.id === 1) finish(msg.success && msg.result);
          else if (msg.type === 'auth_invalid') finish(null);
        } catch { finish(null); }
      };
    });
  } catch {
    const template = "{% set ns=namespace(rows=[]) %}{% for e in integration_entities('aqara_m1s_zigbee_router') if e.startswith('media_player.') or e.startswith('switch.') %}{% set ns.rows=ns.rows+[[e,config_entry_id(e)]] %}{% endfor %}{{ ns.rows | to_json }}";
    const result = await api('/template', {method:'POST', body:{template}});
    return (typeof result === 'string' ? JSON.parse(result) : result)
      .map(([entity_id,config_entry_id]) => ({entity_id,config_entry_id,platform:domain}));
  }
}

function audio(s) {
  const a = s?.attributes;
  return available(s) && a?.single_request_policy === 'latest_request_wins'
    && a.volume_apply_mode === 'hub_alsa_softvol' && Number.isInteger(a.play_intent_generation)
    && Number.isFinite(a.volume_level) && typeof a.resume_after_reconnect === 'boolean';
}

function choice(reg, s, kind) {
  const id = reg.entity_id;
  if (!id.startsWith(prefix[kind]) || !validId(id)) return null;
  const name = s?.attributes?.friendly_name || reg.name || reg.original_name || '';
  if (kind === 'player') {
    if (!audio(s) && available(s)) return null;
    return {id,name,auto:true,ok:audio(s)};
  }
  const standard = /(?:\.|_)include_in_m1s_media_group(?:_\d+)?$/.test(id);
  const named = /(?:^|\s)Include in M1S Media Group$/i.test((reg.original_name || name).trim());
  const icon = (reg.original_icon || s?.attributes?.icon) === 'mdi:speaker-multiple';
  if (!standard && !named && !icon) return null;
  return {id,name,auto:standard || (named && icon),ok:['on','off'].includes(s?.state) && !!s.last_changed};
}

function resolve(value, kind, choices, states) {
  const text = value.trim().normalize('NFC');
  if (!text) return '';
  const id = text.includes('.') ? text : prefix[kind] + text;
  const ids = new Set(states.filter(s => s.entity_id.startsWith(prefix[kind])
    && s.attributes?.friendly_name?.normalize('NFC') === text).map(s => s.entity_id));
  if (states.some(s => s.entity_id === id)) ids.add(id);
  if (ids.size !== 1) throw Error('Introdu un ID complet sau un nume HA unic pentru „' + text + '”.');
  const [selected] = ids;
  if (!choices.some(c => c.id === selected && c.ok)) throw Error('Entitate indisponibilă sau incompatibilă cu acest hub — ' + text);
  return selected;
}

function bind(row, kind, regs, byId, manual) {
  const choices = regs.map(r => choice(r,byId.get(r.entity_id),kind)).filter(Boolean);
  const automatic = choices.filter(c => c.auto);
  const auto = automatic.length === 1 ? automatic[0].id : '';
  const selected = choices.find(c => c.id === (manual || auto));
  const title = kind === 'player' ? 'Player' : 'Comutator';
  const error = selected?.ok ? '' : manual ? title + ' manual invalid sau indisponibil. Corectează ID-ul.'
    : automatic.length > 1 ? title + ' ambiguu. Alege explicit.' : title + ' indisponibil sau nedetectat.';
  row[kind] = manual;
  row[kind+'Info'] = {choices,auto,error,id:selected?.id || ''};
}

function validate(data) {
  for (const [k,v] of data) {
    if (!entryPattern.test(k) || typeof v?.active !== 'boolean' || typeof v.name !== 'string'
      || fields.some(f => typeof v[f] !== 'string' || (v[f] && (!validId(v[f]) || !v[f].startsWith(prefix[f])))))
      throw Error('Configurare Cast invalidă. Verifică fișierul cast-hubs.json.');
  }
}

export function createCatalog({load, cfg, displayName, file = '/data/cast-hubs.json', busy = () => false}) {
  const saved = readRecords(file);
  validate(saved);
  function build({registry,states}) {
    const byId = new Map(states.map(s => [s.entity_id,s]));
    const group = byId.get(cfg.targetEntity);
    if (!registry.length && group?.attributes?.selected_hubs?.length) throw Error('Registrul M1S nu este încă disponibil.');
    const a = group?.attributes;
    const diagnostics = a?.member_diagnostics_by_entry_id;
    if (!available(group) || a?.transport !== 'clocked_shared_pcm_timeline' || !diagnostics
        || !Number.isInteger(a.media_intent_generation) || !['selected_hubs','ready_hubs','active_hubs','offline_hubs','priority_sound_hubs'].every(k => Array.isArray(a[k])))
      throw Error('MP Group nu oferă încă diagnosticul M1S. Se reîncearcă automat.');
    const regs = registry.filter(r => !r.disabled_by && r.platform === domain && r.entity_id !== cfg.targetEntity);
    const groupConfig = saved.get('group');
    const groupRow = {entry:'group',title:'Grup M1S',isGroup:true,entityId:cfg.targetEntity,active:groupConfig?.active ?? true,
      name:groupConfig?.name ?? friendlyNameBase(cfg.deviceName),suggested:friendlyNameBase(cfg.defaultDeviceName || cfg.deviceName),
      count:a.selected_hubs.length};
    const hubs = new Map();
    for (const [entry,member] of Object.entries(diagnostics)) {
      if (!entryPattern.test(entry) || entry === 'group' || !member?.name || !member.host) throw Error('Diagnostic M1S incomplet.');
      const config = saved.get(entry);
      const row = {entry,isGroup:false,host:member.host,active:config?.active ?? true};
      const own = regs.filter(r => r.config_entry_id === entry);
      for (const field of fields) bind(row,field,own,byId,config?.[field] || '');
      for (const field of fields) {
        const id = row[field], info = row[field+'Info'];
        if (!id || !info.error) continue;
        const reg = registry.find(r => r.entity_id === id);
        info.reason = !reg ? 'ID absent din registrul M1S' : reg.disabled_by ? 'entitate dezactivată în HA'
          : reg.config_entry_id !== entry ? 'ID asociat altei înregistrări HA'
          : !available(byId.get(id)) ? 'entitate momentan indisponibilă' : 'rol incompatibil cu acest hub';
        const owner = reg && diagnostics[reg.config_entry_id];
        if (owner && reg.config_entry_id !== entry) info.reason += ' (' + owner.host + ')';
        info.error = id + ' — ' + info.reason + '.';
      }
      row.entityId = row.playerInfo.id;
      const player = byId.get(row.entityId);
      const sw = byId.get(row.switchInfo.id);
      row.title = friendlyNameBase(player && displayName(player) || member.name);
      row.suggested = row.title;
      row.name = config?.name ?? friendlyNameBase(friendlyNameOverride(cfg.individualFriendlyNames,row.entityId));
      const tag = label(member);
      row.selected = a.selected_hubs.includes(tag);
      row.priority = member.state === 'playing_sound' || a.priority_sound_hubs.includes(tag);
      row.online = available(player) && member.state !== 'offline' && !a.offline_hubs.includes(tag);
      row.error = row.playerInfo.error || row.switchInfo.error ||
        (Object.values(diagnostics).filter(m => label(m) === tag).length !== 1 ? 'Identitate de grup ambiguă.' :
          row.priority ? 'Sunet prioritar' : !row.online ? 'Hub indisponibil' : '');
      row.matches = cfg.includeIndividual && (cfg.individualMatch === DEFAULT_INDIVIDUAL_MATCH ||
        (player && individualReceiverMatches(player,cfg.individualMatch))) || false;
      hubs.set(entry,{row,player,sw,member,tag});
    }
    const rows = [groupRow,...Array.from(hubs.values(), h => h.row).sort((a,b) => a.title.localeCompare(b.title,'ro'))];
    const revision = hash([Array.from(saved),rows.map(r => [r.entry,r.entityId,r.switchInfo?.id,r.playerInfo?.choices,r.switchInfo?.choices])]);
    return {states, group, groupRow, hubs, rows, revision};
  }
  async function snapshot() {
    const raw = await load();
    const model = build(raw);
    // Pin historical Cast names to the entry before a later HA entity rename.
    const legacy = model.rows.filter(r => !r.isGroup && !saved.has(r.entry) && r.name && !r.playerInfo.error);
    if (legacy.length) {
      const next = new Map(saved);
      for (const r of legacy) next.set(r.entry,{name:r.name,player:'',switch:'',active:true});
      writeAtomic(file,[...next]);
      for (const [k,v] of next) saved.set(k,v);
      return build(raw);
    }
    return model;
  }
  async function settings(input) {
    const raw = await load();
    let model = build(raw);
    if (input !== undefined) {
      if (busy()) throw Error('Oprește sesiunea Cast și așteaptă restabilirea grupului.');
      if (input?.revision !== model.revision || !Array.isArray(input.items) || input.items.length !== model.rows.length)
        throw Error('Lista s-a schimbat. Reîncarcă pagina.');
      const next = new Map(saved);
      for (const row of model.rows) {
        const item = input.items.find(v => v?.entry === row.entry);
        if (!item || typeof item.active !== 'boolean' || typeof item.name !== 'string' || item.name.length > 64 || /[\u0000-\u001f]/.test(item.name))
          throw Error('Verifică numele și bifa pentru ' + row.title);
        const config = {name:friendlyNameBase(item.name), active:item.active, player:'', switch:''};
        for (const field of fields) {
          if (row.isGroup) {
            if (item[field]) throw Error('Grupul are o configurare separată.');
            continue;
          }
          if (typeof item[field] !== 'string') throw Error('Formular incomplet.');
          try {
            config[field] = resolve(item[field],field,row[field+'Info'].choices,model.states);
          } catch (error) {
            const fieldName = field === 'player' ? 'Entitate media player' : 'Comutator de grup';
            throw Error(row.title + ' (' + row.host + ') · ' + fieldName + ' — ' + error.message);
          }
          if (!config[field] && row[field+'Info'].choices.filter(c => c.auto).length > 1 && item.active)
            throw Error(row.title + ' — alege explicit ' + (field === 'player' ? 'playerul.' : 'comutatorul.'));
        }
        next.set(row.entry,config);
      }
      validate(next);
      writeAtomic(file,Array.from(next));
      for (const [key,value] of next) saved.set(key,value);
      model = build(raw);
    }
    return {revision:model.revision,items:model.rows,busy:busy()};
  }
  function definitions(model, keyFor, reserveOffline = false) {
    const defs = [], names = new Set(), keys = new Set(['group']);
    for (const r of model.rows) {
      const offline = !r.isGroup && !r.online && r.entityId && r.switchInfo.id && !r.priority;
      if (!r.active || (!r.isGroup && (!r.matches || (r.error && !(reserveOffline && offline)))) || defs.length >= cfg.maxReceivers) continue;
      const base = castFriendlyName(r.name || r.suggested);
      let name = base, n = 1;
      while (names.has(name.toLowerCase())) name = base + ' ' + n++;
      names.add(name.toLowerCase());
      let key = r.isGroup ? 'group' : keyFor(r.entityId.slice(13));
      if (!r.isGroup && keys.has(key)) key = 'hub_' + hash(r.entry).slice(0,32);
      keys.add(key);
      defs.push({key,entry:r.entry,entityId:r.entityId,name,isGroup:r.isGroup,includeSwitchEntity:r.switchInfo?.id,
        port:cfg.dialPort + (r.isGroup ? 0 : 1 + defs.filter(d => !d.isGroup).length),
        initialState:r.isGroup ? model.group.state : offline ? 'unavailable' : model.hubs.get(r.entry).player.state});
    }
    return defs;
  }
  return {snapshot,settings,definitions,disabled:() => [...saved].filter(([k,v]) => k !== 'group' && !v.active).map(([k]) => k)};
}
