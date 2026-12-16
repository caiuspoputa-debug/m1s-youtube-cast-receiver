import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../index.mjs',import.meta.url),'utf8');
const code=source.slice(source.indexOf('let shuttingDown = false;'),source.indexOf("process.on('SIGTERM'"));
const trace=[];
const receiver={stop:async()=>trace.push('receiver')};
const pairing={stop:()=>trace.push('pairing')};
const make=new Function('fleet','runtimePlayersByKey','process','audioServer','friendlyNameSettingsServer','log','setTimeout',code+';return shutdown');
const stop=make({running:new Map([[1,{receiver,pairing}]]),stop:()=>trace.push('fleet')},
  new Map([[1,{continuousSession:{stop:async()=>trace.push('audio')}}],[2,{}]]),
  {exit:c=>trace.push(c)},{close:cb=>cb()},null,()=>{},()=>({unref(){}}));
await Promise.all([stop('SIGTERM'),stop('SIGINT')]);
assert.deepEqual(trace,['fleet','audio','pairing','receiver',0]);
console.log('PASS: shutdown stops retries, audio, pairing and receiver once');
