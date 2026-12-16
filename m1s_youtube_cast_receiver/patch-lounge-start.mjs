import fs from 'node:fs';

const root = new URL('./node_modules/yt-cast-receiver/', import.meta.url);
const version = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8')).version;
if (version !== '2.1.0') throw new Error('Lounge recovery requires yt-cast-receiver 2.1.0');

const file = new URL('dist/lib/app/Session.js', root);
let source = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
function replaceOnce(before, after) {
  if (source.split(before).length !== 2) throw new Error('Lounge patch target mismatch: ' + before.slice(0, 60));
  source = source.replace(before, () => after);
}

const handshake = `            // M1S bounded Lounge startup recovery
            const params = __classPrivateFieldGet(this, _Session_bindParams, "f");
            const screen = __classPrivateFieldGet(this, _Session_screen, "f");
            const logger = __classPrivateFieldGet(this, _Session_logger, "f");
            const label = '[M1S-CAST] [' + screen.name + '] ' + this.client.name;
            const readBind = () => __classPrivateFieldGet(this, _Session_instances, "m", _Session_getInitSessionMessages).call(this);
            const checkActive = () => {
                const expected = isRefreshing ? 'refreshing' : STATUSES.STARTING;
                if (__classPrivateFieldGet(this, _Session_status, "f") !== expected) {
                    throw new Error('Lounge startup cancelled');
                }
            };
            let initSessionMessages;
            const attempts = isRefreshing ? 1 : (isScreenIdFromDataStore ? 3 : 2);
            for (let attempt = 1; attempt <= attempts; attempt++) {
                checkActive();
                if (attempt > 1) {
                    await new Promise(resolve => setTimeout(resolve, 1000 * (attempt - 1)));
                    checkActive();
                    params.reset();
                    if (attempt === 3) {
                        // Only the failed theme gets a candidate identity. The library
                        // commits it to mdxContext.<theme> after RPC connects.
                        params.updateWithMdxContext({ deviceId: uuidv4() });
                        screen.id = await __classPrivateFieldGet(this, _Session_instances, "m", _Session_generateScreenId).call(this);
                        checkActive();
                    }
                    loungeToken = await __classPrivateFieldGet(this, _Session_instances, "m", _Session_getLoungeToken).call(this);
                    checkActive();
                    params.updateWithLoungeToken(loungeToken);
                }
                initSessionMessages = await readBind();
                checkActive();
                for (const cmd of initSessionMessages) {
                    if (cmd.name === 'c' || cmd.name === 'S') params.updateWithMessage(cmd);
                }
                if (params.SID && params.gsessionid) {
                    if (attempt > 1) logger.info(label + ' Lounge bind recovered on attempt ' + attempt);
                    break;
                }
                const missing = ['SID', 'gsessionid'].filter(key => !params[key]);
                const reason = label + ' Lounge bind missing ' + missing.join(', ') + ' on attempt ' + attempt;
                if (attempt === attempts) throw new IncompleteAPIDataError(reason, missing);
                logger.warn(reason + (attempt === 1 ? '. Retrying current identity.' : '. Trying a fresh identity for this client.'));
            }
            for (const cmd of initSessionMessages) {
                if (cmd.name === 'loungeStatus') {
                    __classPrivateFieldGet(this, _Session_instances, "m", _Session_handleMessage).call(this, [cmd]);
                }
            }
`;

const disconnect = `                const bind = __classPrivateFieldGet(this, _Session_bindParams, "f");
                if (bind.SID && bind.gsessionid) {
                    await this.sendMessage(new Message.LoungeScreenDisconnected());
                }`;
const responseCheck = `        const body = await response.text();
        if (response.ok === false) throw new Error('Lounge bind HTTP ' + response.status);
        const messages = Message.parseIncoming(body);`;
if (source.includes('// M1S bounded Lounge startup recovery')) {
  if (![handshake, disconnect, responseCheck].every(part => source.includes(part))) {
    throw new Error('Incomplete Lounge patch');
  }
} else {
  const start = source.indexOf('            const initSessionMessages = await ');
  const end = source.indexOf('            // Test if we can start posting', start);
  const timer = source.indexOf('            // Refresh `LoungeToken` upon its expiry');
  if (timer < 0 || start <= timer || end <= start) throw new Error('Unexpected Lounge startup sequence');
  // Arm the refresh timer once, using the token that actually established the session.
  replaceOnce(source.slice(timer, end), handshake + source.slice(timer, start));
  replaceOnce('                await this.sendMessage(new Message.LoungeScreenDisconnected());', disconnect);
  replaceOnce('        const body = await response.text();\n        const messages = Message.parseIncoming(body);', responseCheck);
  replaceOnce('Obtained lounge token:`, token);', 'Obtained lounge token.`);');
  fs.writeFileSync(file, source);
}
