import assert from 'node:assert/strict';
import {once} from 'node:events';
import Session from '../node_modules/yt-cast-receiver/dist/lib/app/Session.js';
import {CLIENTS} from '../node_modules/yt-cast-receiver/dist/lib/Constants.js';

const secret='fixture+/=only';
const screen='a'.repeat(64);
const logs=[],requests=[],writes=[];
const logger=Object.fromEntries(['debug','info','warn','error'].map(k=>[k,(...args)=>logs.push(JSON.stringify(args))]));
let denied=true, generated=0;
global.fetch=async (url,options)=>{
  const {pathname,searchParams:q}=new URL(url);
  if (pathname.endsWith('/generate_screen_id')) {
    assert.equal(q.get('enable_screen_id_secret_generation'),'true');
    generated++;
    return Response.json({screenId:screen,screenIdSecret:secret});
  }
  if (pathname.endsWith('/get_lounge_token_batch')) {
    assert.equal(options.body.get('screen_ids'),screen);
    return Response.json({screens:[{loungeToken:'fixture-token',refreshIntervalInMillis:900000}]});
  }
  const bind=pathname.endsWith('/bind');
  const params=bind?q:options.body;
  assert.equal(params.get('screenIdSecret'),secret);
  assert.equal(params.get('enforce_screen_id_secret_validation'),'true');
  if (!bind) {
    requests.push(pathname.split('/').pop());
    return new Response('123456');
  }
  if (options.body?.get('count')==='0') {
    requests.push('init');
    if(denied) return new Response('',{status:403});
    return new Response('[0,["c","fixture","",8]]\n[1,["S","fixture-session"]]');
  }
  if (!options.body) {
    requests.push('rpc');
    return new Response(new ReadableStream({start(){}}));
  }
  requests.push('send');
  return new Response('[]');
};
for (const client of [CLIENTS.YT,CLIENTS.YTMUSIC]) {
  const prior={deviceId:'original',screenId:'b'.repeat(26)};
  const dataStore={async get(){return writes.at(-1)??prior},async set(k,v){
    assert.equal(k,'mdxContext.'+client.theme); writes.push(v);
  }};
  const make=()=>new Session({client,logger,screenName:'fixture',screenApp:'YouTube',dataStore});
  generated=0; denied=true; writes.length=0; requests.length=0;
  await assert.rejects(make().begin(),e=>e.cause.cause.bindStatus===403);
  assert.equal(writes.length,0);
  denied=false;
  const session=make();
  await session.begin();
  assert.deepEqual(writes[0],{deviceId:'original',screenId:screen,screenIdSecret:secret});
  await session.registerPairingCode('fixture');
  const svc=session.pairingCodeRequestService;
  const result=once(svc,'response');
  svc.start(); await result; svc.stop();
  await session.end();
  const reboot=make();
  await reboot.begin(); await reboot.end();
  assert.equal(generated,1);
  for(const name of ['init','rpc','send','get_pairing_code','register_pairing_code']) assert(requests.includes(name),name);
}
assert(!logs.some(l=>l.includes(secret)||l.includes(encodeURIComponent(secret))));
console.log('PASS: YT/YTM migration, 403 preservation, credential reuse, RPC, pairing, redaction');
