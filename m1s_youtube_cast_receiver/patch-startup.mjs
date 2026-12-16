import fs from 'node:fs';
const root = new URL('./node_modules/yt-cast-receiver/', import.meta.url);
if (JSON.parse(fs.readFileSync(new URL('package.json',root))).version !== '2.1.0') throw Error('Unsupported receiver');
function patch(name, apply) {
  const file = new URL('dist/lib/app/'+name+'.js',root);
  let src = fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
  if (src.includes('// M1S isolated startup 1.0.43')) return;
  apply((before,after) => {
    if (src.split(before).length !== 2) throw Error(name+' unexpected patch target '+before);
    src = src.replace(before,()=>after);
  });
  if (name === 'YouTubeApp') src = src.replaceAll('&& m1sYtmStateSession &&', '&& m1sYtmStateSession && !m1sYtmStateSession.m1sStartupFailed &&');
  fs.writeFileSync(file,src+'\n// M1S isolated startup 1.0.43\n');
}
patch('Session', edit => {
  edit('response = await fetch(url);','response = await fetch(url, {signal: AbortSignal.timeout(12000)});');
  edit('fetch(URLS.GET_LOUNGE_TOKEN_BATCH, {','fetch(URLS.GET_LOUNGE_TOKEN_BATCH, { signal: AbortSignal.timeout(12000),');
  edit("body: new URLSearchParams({ count: '0' })","signal: AbortSignal.timeout(12000), body: new URLSearchParams({ count: '0' })");
  edit('const messages = Message.parseIncoming(body);',`if (response.ok === false) {
            const error = new Error('Lounge bind HTTP ' + response.status);
            error.bindStatus = response.status;
            const retry = response.headers?.get?.('retry-after');
            if (retry) error.waitMs = Math.max(0, Number.isFinite(+retry) ? +retry * 1000 : Date.parse(retry) - Date.now()) || 0;
            throw error;
        }
        const messages = Message.parseIncoming(body);`);
  edit('Obtained lounge token:`, token);','Obtained lounge token.`);');
  edit('await this.sendMessage(new Message.LoungeScreenDisconnected());',`const bind = __classPrivateFieldGet(this, _Session_bindParams, "f");
                if (bind.SID && bind.gsessionid) await this.sendMessage(new Message.LoungeScreenDisconnected());`);
  edit('this.end().catch((error) =>','await this.end().catch((error) =>');
  edit('__classPrivateFieldSet(this, _Session_status, STATUSES.STOPPING, "f");',`__classPrivateFieldSet(this, _Session_status, STATUSES.STOPPING, "f");
        __classPrivateFieldGet(this, _Session_instances, "m", _Session_clearLoungeTokenRefreshTimer).call(this);`);
});
patch('YouTubeApp', edit => {
  edit('const startPromises = clientKeys.map((key) => {',`const player = __classPrivateFieldGet(this, _YouTubeApp_player, "f");
            const logger = __classPrivateFieldGet(this, _YouTubeApp_logger, "f");
            const sessions = __classPrivateFieldGet(this, _YouTubeApp_sessions, "f");
            const timers = this.m1sStartupTimers = new Set();
            const label = '[' + (player.definition?.name || this.name) + '] ';
            player.castClients = {};
            const startPromises = clientKeys.map((key) => {`);
  edit('return session.begin();',`return session.begin().then(() => { sessions[key].m1sStartupFailed = false; player.castClients[key] = 'ready'; });`);
  edit('await Promise.all(startPromises);',`const results = await Promise.allSettled(startPromises);
            const failed = [];
            const note = (key, error) => {
                let cause = error;
                while (cause && !cause.bindStatus) cause = cause.cause;
                sessions[key].m1sStartupFailed = true;
                player.castClients[key] = cause ? 'HTTP ' + cause.bindStatus : 'offline';
                logger.warn(label + key + ' startup failed: ' + player.castClients[key]);
                return cause?.waitMs || 0;
            };
            for (const [i,result] of results.entries()) {
                if (result.status === 'rejected') {
                    const key = clientKeys[i];
                    failed.push({key,wait:note(key,result.reason),error:result.reason});
                }
            }
            if (failed.length === clientKeys.length) {
                const err = failed[0].error;
                err.waitMs = Math.max(...failed.map(f => f.wait));
                throw err;
            }
            // Only reconnect the unavailable client. begin() obtains a new token
            // for the original screen and device, without resetting the player.
            const schedule = (key, attempt, wait) => {
                const delay = Math.min(2147483647,Math.max(wait, Math.min(900000,60000 * 2 ** attempt) + Math.floor(Math.random()*15000)));
                logger.warn(label + key + ' retry in ' + Math.ceil(delay/1000) + 's');
                const timer = setTimeout(async () => {
                    timers.delete(timer);
                    const live = () => this.m1sStartupTimers === timers && this.state === STATUSES.RUNNING;
                    if (!live()) return;
                    try {
                        await sessions[key].begin();
                        if (!live()) { await sessions[key].end(); return; }
                        if (!sessions[key].discoveryIdentityReady) throw Error('Session unavailable');
                        sessions[key].m1sStartupFailed = false; player.castClients[key] = 'ready';
                        logger.info(label + key + ' recovered');
                        if (key === 'YT') player.emit('castYTRecovered');
                    } catch (error) {
                        if (live()) schedule(key, attempt+1, note(key,error));
                    }
                }, delay);
                timers.add(timer);
            };
            for (const {key, wait} of failed) schedule(key,0,wait);`);
  edit('this.state = STATUSES.STOPPING;',`this.state = STATUSES.STOPPING;
        this.m1sStartupTimers?.forEach(clearTimeout);
        this.m1sStartupTimers = null;`);
  edit('if (pairingCode && session) {',`if (pairingCode && session && session.m1sStartupFailed) throw new AppError('Requested Cast session offline');
        if (pairingCode && session) {`);

});
