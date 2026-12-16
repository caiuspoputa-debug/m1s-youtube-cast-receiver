export function manageReceivers(start, log) {
  const running = new Map(), pending = new Map(), states = new Map();
  let stopped = false;
  function retry(def, attempt, error) {
    if (stopped || pending.has(def.key)) return;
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
    if (stopped || running.has(def.key) || pending.has(def.key)) return;
    states.set(def.key,{status:'starting'});
    try {
      const item = await start(def);
      if (stopped) { await item.receiver.stop(); return; }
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
    }
  }
  return {running,states,launch,stop() {
    stopped = true;
    pending.forEach(clearTimeout);
    pending.clear();
  }};
}
