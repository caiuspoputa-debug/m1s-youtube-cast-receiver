import { readRecords, writeAtomic } from './hub-catalog.mjs';

function problem(row,key,title) {
  const info = row[key+'Info'];
  if (!info.error) return '';
  const manual = row[key];
  const known = info.choices.find(c => c.id === (manual || info.auto));
  // An existing but unavailable entity is not a mapping error.
  if ((known && !known.ok) || info.reason === 'entitate momentan indisponibilă') return '';
  const options = info.choices.filter(c => c.ok).map(c => c.id).join(', ');
  const reason = manual ? manual + ' (' + info.reason + ').'
    : options ? 'Este necesară o alegere explicită.' : 'Nu am găsit o entitate M1S compatibilă.';
  return title + ' — ' + reason + (options ? ' Variante verificate — ' + options + '.' : '');
}

export function createNotices({service,log,file='/data/cast-notices.json'}) {
  const sent = readRecords(file);
  const seen = new Map();
  let pending, processing;
  async function check(m) {
    for (const {row,member,tag} of m.hubs.values()) {
      if (row.priority || member.state === 'offline' || m.group.attributes.offline_hubs.includes(tag)) {
        seen.delete(row.entry);
        continue;
      }
      const lines = [problem(row,'player','Entitate media player'),problem(row,'switch','Comutator de grup')].filter(Boolean);
      const notification_id = 'm1s_yt_association_' + row.entry.toLowerCase();
      const title = 'M1S YouTube Cast · ' + (row.name || row.title) + ' (' + row.host + ')';
      const message = [member.name + ' · ' + row.host, ...lines, 'Verifică acest hub în „Nume Cast M1S”.'].join('\n\n');
      const value = lines.length ? JSON.stringify([title,message]) : '';
      if (!value && (row.playerInfo.error || row.switchInfo.error)) continue;
      if (value && seen.get(row.entry) !== value) {
        seen.set(row.entry,value);
        continue;
      }
      if (!value) seen.delete(row.entry);
      if ((sent.get(row.entry) || '') === value) continue;
      try {
        if (value) {
          await service('persistent_notification','create',{notification_id,title,message});
          sent.set(row.entry,value);
          log('warn',title,lines.join(' '));
        } else {
          await service('persistent_notification','dismiss',{notification_id});
          sent.delete(row.entry);
        }
        writeAtomic(file,[...sent]);
      } catch (error) {
        log('warn','Notificare HA indisponibilă pentru ' + row.host,error.message);
      }
    }
  }
  // Serialize notifications without holding up discovery, playback or settings.
  return model => {
    pending = model;
    processing ??= (async () => {
      while (pending) {
        const next = pending;
        pending = null;
        await check(next);
      }
    })().finally(() => { processing = null; });
    return processing;
  };
}
