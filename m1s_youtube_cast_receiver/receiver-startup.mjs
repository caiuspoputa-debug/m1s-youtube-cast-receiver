export function manageReceivers(start, log) {
  const running = new Map(), pending = new Map(), states = new Map();
  const hidden = new Set(), busy = new Set();
  let stopped = false, monitor;
  async function withdraw(item) {
    try { item.pairing.stop(); } catch {}
    try { await item.retire?.(); } catch {}
    await item.receiver.stop();
  }
  async function hide(def, reason) {
    if (def.isGroup || stopped) return;
    if (!hidden.has(def.key)) log('info','['+def.name+'] Cast hidden, HA state '+reason);
    hidden.add(def.key);
    clearTimeout(pending.get(def.key));
    pending.delete(def.key);
    states.set(def.key,{status:'hidden',reason});
    const item = running.get(def.key);
    if (!item || busy.has(def.key)) return;
    busy.add(def.key);
    try {
      await withdraw(item);
      running.delete(def.key);
    } catch {
      log('warn','['+def.name+'] Could not withdraw Cast receiver. Will retry.');
    } finally { busy.delete(def.key); }
  }
  async function restore(def) {
    if (stopped || busy.has(def.key) || !hidden.has(def.key)) return;
    if (running.has(def.key)) await hide(def,'cleanup');
    if (running.has(def.key)) return;
    hidden.delete(def.key);
    log('info','['+def.name+'] HA available, restoring Cast on port '+def.port);
    await launch(def);
  }
  function retry(def, attempt, error) {
    if (stopped || hidden.has(def.key) || pending.has(def.key)) return;
    let wait = 0, reason = 'offline';
    for (let e = error; e; e = e.cause) {
      wait = Math.max(wait, e.waitMs || 0);
      if (e.bindStatus) reason = 'HTTP ' + e.bindStatus;
      else if (e.code) reason = e.code;
    }
    const delay = Math.min(2147483647, Math.max(wait, Math.min(900000,60000 * 2 ** attempt) + Math.floor(Math.random()*15000)));
    states.set(def.key,{status:'retry',reason,retryAt:new Date(Date.now()+delay).toISOString()});
    log('warn','['+def.name+'] '+reason+'; retry in '+Math.ceil(delay/1000)+'s');
    pending.set(def.key,setTimeout(() => {
      pending.delete(def.key);
      return launch(def,attempt+1);
    },delay));
  }
  async function launch(def,attempt=0) {
    if (stopped || hidden.has(def.key) || busy.has(def.key) || running.has(def.key) || pending.has(def.key)) return;
    busy.add(def.key);
    states.set(def.key,{status:'starting'});
    try {
      const item = await start(def);
      if (!item) { await hide(def,'unavailable'); return; }
      if (stopped || hidden.has(def.key)) { await withdraw(item); return; }
      running.set(def.key,item);
      states.set(def.key,{status:'online',clients:item.player.castClients});
      item.receiver.once('terminate', error => {
        if (running.get(def.key) !== item) return;
        running.delete(def.key);
        try { item.pairing.stop(); } catch {}
        retry(def,0,error);
      });
    } catch (error) {
      retry(def,attempt,error);
    } finally { busy.delete(def.key); }
  }
  return {running,states,launch,hide,restore,watch(value) {
    if (!stopped) { monitor=value; monitor.start(); }
  },stop() {
    monitor?.stop();
    stopped = true;
    pending.forEach(clearTimeout);
    pending.clear();
  }};
}
