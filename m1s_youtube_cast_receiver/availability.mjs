// A hub may be off or idle while still reachable. Only HA availability matters.
export function unavailable(state) {
  return ['unavailable','unknown'].includes(String(state).trim().toLowerCase());
}

export function availabilityMonitor(defs, fleet, request, log) {
  const hubs = defs.filter(def => !def.isGroup);
  const misses = new Set();
  // Only HA entity identifiers from discovery enter the template.
  const template = hubs.every(d => /^media_player\.[a-z0-9_]+$/.test(d.entityId))
    ? hubs.map(d => "{{ states('" + d.entityId + "') }}").join('|') : null;
  let fallback = !template, polling = false, warned = false, timer;
  async function snapshot() {
    const signal = AbortSignal.timeout(6000);
    if (!fallback) {
      try {
        const value = await request('/template',{method:'POST',body:{template},signal});
        const fields = String(value).trim().split('|');
        if (fields.length === hubs.length && fields.every(s=>/^[a-z_]+$/.test(s))) return fields;
        throw Error('Invalid availability snapshot');
      } catch (error) {
        if (![403,404,405].includes(error.status)) throw error;
        fallback = true;
      }
    }
    const rows = await request('/states',{signal});
    if (!Array.isArray(rows) || !rows.length) throw Error('Missing HA states');
    const values = new Map(rows.map(row=>[row.entity_id,row.state]));
    return hubs.map(def=>values.get(def.entityId) ?? 'unknown');
  }
  async function poll() {
    if (polling || !hubs.length) return;
    polling = true;
    try {
      const values = await snapshot();
      warned = false;
      await Promise.all(hubs.map(async (def,i) => {
        const state = values[i];
        if (unavailable(state)) {
          if (misses.has(def.key) || !fleet.running.has(def.key)) await fleet.hide(def,state);
          misses.add(def.key);
        } else {
          misses.delete(def.key);
          await fleet.restore(def);
        }
      }));
    } catch {
      misses.clear();
      if (!warned) log('warn','Cannot read HA availability. Retaining last known Cast visibility.');
      warned = true;
    } finally { polling = false; }
  }
  return {poll, start(){
    if (hubs.length && !timer) timer=setInterval(poll,10000);
  }, stop(){ clearInterval(timer); timer=null; }};
}
