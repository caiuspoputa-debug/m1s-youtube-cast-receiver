// Implements the Lounge screen credential flow described by yt-cast-receiver PR #12.
// Apply only to the pinned release after the other local protocol patches.
import fs from 'node:fs';
const root = new URL('./node_modules/yt-cast-receiver/', import.meta.url);
if (JSON.parse(fs.readFileSync(new URL('package.json', root))).version !== '2.1.0') throw Error('Unsupported receiver');
const marker = '// M1S screen credentials 1.0.44';
function patch(name, apply) {
  const file = new URL('dist/lib/app/' + name + '.js', root);
  let src = fs.readFileSync(file, 'utf8').replace(/\r\n/g,'\n');
  if (src.includes(marker)) return;
  apply((before,after) => {
    if (src.split(before).length !== 2) throw Error(name+' unexpected patch target '+before);
    src = src.replace(before,()=>after);
  });
  fs.writeFileSync(file, src+'\n'+marker+'\n');
}
const screen = '__classPrivateFieldGet(this, _Session_screen, "f")';
const bind = '__classPrivateFieldGet(this, _Session_bindParams, "f")';
const store = '__classPrivateFieldGet(this, _Session_dataStore, "f")';
function fields(key) {
  return `...(${key} ? {screenIdSecret: ${key}, enforce_screen_id_secret_validation: 'true'} : {}),`;
}
patch('BindParams',edit=>{
  edit('const commonParams = {','const commonParams = {\n            '+fields('this.screenIdSecret'));
});
patch('PairingCodeRequestService',edit=>{
  edit("'lounge_token':",fields('__classPrivateFieldGet(this, _PairingCodeRequestService_screen, "f").secret')+"\n        'lounge_token':");
});
patch('RPCConnection',edit=>{
  edit('Connecting to RPC URL: ${url}', 'Connecting to Lounge RPC');
  edit("'RPC connection request aborted', url", "'RPC connection request aborted', URLS.BIND");
  edit("'RPC connection error', url, error", "'RPC connection error', URLS.BIND, error");
  edit("'RPC connection request returned bad response', url, response", "'RPC connection request returned bad response', URLS.BIND, {status: response.status}");
});
patch('Session',edit=>{
  edit('class Session extends', 'const m1sCandidates = new WeakMap();\nclass Session extends');
  edit('const storedMdxContext = await '+store+'.get(mdxContextStorageKey);',`const storedMdxContext = m1sCandidates.get(${store})?.get(mdxContextStorageKey) ?? await ${store}.get(mdxContextStorageKey);`);
  edit('stored MDX context:`, storedMdxContext);','stored MDX context, secret present:`, Boolean(storedMdxContext?.screenIdSecret));');
  edit('Saving MDX context to data store:`, mdxContext);','Saving MDX context, secret present:`, Boolean(mdxContext.screenIdSecret));');
  edit('if (storedMdxContext?.screenId) {',`if (storedMdxContext?.screenId && typeof storedMdxContext.screenIdSecret === 'string' && storedMdxContext.screenIdSecret.trim()) {
                ${screen}.secret = ${bind}.screenIdSecret = storedMdxContext.screenIdSecret;`);
  edit('const url = URLS.GENERATE_SCREEN_ID;', "const url = URLS.GENERATE_SCREEN_ID + '?enable_screen_id_secret_generation=true';");
  edit('const screenId = await response.text();',`if (response.ok === false) throw Error('Screen registration HTTP '+response.status);
        const text = (await response.text()).trim();
        let screenId, screenIdSecret;
        if (text.startsWith('{')) {
            try { ({screenId, screenIdSecret} = JSON.parse(text)); }
            catch { throw Error('Malformed screen registration'); }
            if (typeof screenIdSecret !== 'string' || !screenIdSecret.trim()) throw Error('Missing screen secret');
        } else {
            // Compatibility with a legacy plain text response.
            screenId = text;
        }
        if (typeof screenId !== 'string' || !/^[A-Za-z0-9_=-]{16,256}$/.test(screenId)) throw Error('Invalid screen ID');
        ${screen}.secret = ${bind}.screenIdSecret = screenIdSecret;
        const storage = ${store};
        if (storage && screenIdSecret) {
            // Reuse a pending pair across retries without overwriting the working copy on disk.
            if (!m1sCandidates.has(storage)) m1sCandidates.set(storage, new Map());
            m1sCandidates.get(storage).set('mdxContext.'+this.client.theme, {deviceId:${bind}.id, screenId, screenIdSecret});
        }`);
  edit('Obtained screen ID: ${screenId}', 'Screen registered, secret present: ${Boolean(screenIdSecret)}');
  edit("'screen_id':",fields(screen+'.secret')+"\n            'screen_id':");
  edit('screenId: '+screen+'.id\n','screenId: '+screen+'.id,\n        screenIdSecret: '+screen+'.secret\n');
  edit(store+'.set(mdxContextStorageKey, mdxContext)', 'await '+store+'.set(mdxContextStorageKey, mdxContext)\n                .then(() => m1sCandidates.get('+store+')?.delete(mdxContextStorageKey))');
  edit('Connection error in fetching session data`, url, error','Connection error in fetching session data`, URLS.BIND, error');
  edit('`, url, error));','`, URLS.BIND, error));');
  edit('`, url, response));','`, URLS.BIND, {status: response.status}));');
});
