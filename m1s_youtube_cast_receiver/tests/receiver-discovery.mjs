import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  DEFAULT_INDIVIDUAL_MATCH,
  individualReceiverMatches,
  normalizeIndividualMatch
} from '../receiver-discovery.mjs';

const coordinator = {
  entity_id: 'media_player.aqara_m1s_zigbee_coordinator_192_168_0_107_media_player',
  attributes: { friendly_name: 'Living MP Hub Coordinator' }
};
const router = {
  entity_id: 'media_player.aqara_m1s_zigbee_router_192_168_0_221_media_player',
  attributes: { friendly_name: 'Balcon MP Hub Router' }
};
const unrelated = {
  entity_id: 'media_player.living_room_tv',
  attributes: { friendly_name: 'Living TV' }
};

assert.equal(normalizeIndividualMatch(), DEFAULT_INDIVIDUAL_MATCH);
assert.equal(normalizeIndividualMatch('aqara_m1s_zigbee_router'), DEFAULT_INDIVIDUAL_MATCH);
assert.equal(normalizeIndividualMatch('ROUTER_192_168_0_221'), 'router_192_168_0_221');
assert.equal(individualReceiverMatches(coordinator, DEFAULT_INDIVIDUAL_MATCH), true);
assert.equal(individualReceiverMatches(router, DEFAULT_INDIVIDUAL_MATCH), true);
assert.equal(individualReceiverMatches(unrelated, DEFAULT_INDIVIDUAL_MATCH), false);
assert.equal(individualReceiverMatches(router, 'router_192_168_0_221'), true);
assert.equal(individualReceiverMatches(coordinator, 'router_192_168_0_221'), false);

const rooms = 'bucatarie,living,balcon,camera_de_oaspeti,baie,dormitor';
const players = rooms.split(',').map(room => ({
  entity_id: 'media_player.' + room, state: 'idle',
  attributes: { friendly_name: 'MP ' + room }
}));
assert(players.every(p => individualReceiverMatches(p, rooms)));
assert(individualReceiverMatches(router, ' bucatarie,  BALCON , ,dormitor,'));
assert(individualReceiverMatches(coordinator, 'baie,aqara_m1s_zigbee_router'));
assert(!individualReceiverMatches(unrelated, 'baie, , dormitor,'));
assert(!individualReceiverMatches(unrelated, ', ,'));
assert(!individualReceiverMatches(unrelated, '.*, [tv]'));
assert(individualReceiverMatches(coordinator, '  '));

// Exercise the actual discovery function, including domain, group and port rules.
const source = fs.readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
const body = source.slice(source.indexOf('async function discoverReceiverDefinitions()'), source.indexOf('class JsonDataStore'));
const discover = new Function('cfg','haRequest','individualReceiverMatches','receiverNameFromState','safeKey','findIncludeSwitchForMediaPlayer',
  body + '\nreturn discoverReceiverDefinitions();');
async function find(rows, filter, options={}) {
  const cfg = {deviceName:'MP Group',dialPort:8099,targetEntity:'media_player.m1s_media_group',
    maxReceivers:16,includeIndividual:true,individualMatch:normalizeIndividualMatch(filter),...options};
  return discover(cfg,async()=>rows,individualReceiverMatches,s=>s.attributes.friendly_name,k=>k,()=>null);
}
const rows = [...players,{entity_id:'switch.baie'}, {entity_id:'media_player.m1s_media_group',attributes:{friendly_name:'Living'}},
  {entity_id:'media_player.hol',attributes:{friendly_name:'Hol'}}];
const found = await find(rows, rooms);
assert.equal(found.length,7);
assert.deepEqual(found.map(r=>r.port),[8099,8100,8101,8102,8103,8104,8105]);
assert.deepEqual(await find(rows,rooms+',BAIE, ,camera_de_oaspeti,'),found);
assert.equal((await find(rows,rooms,{includeIndividual:false})).length,1);
assert.equal((await find(rows,rooms,{maxReceivers:3})).length,3);
const old = [coordinator,router,unrelated];
assert.deepEqual(await find(old,'aqara_m1s_zigbee_router'),await find(old,DEFAULT_INDIVIDUAL_MATCH));
assert.equal((await find(old,DEFAULT_INDIVIDUAL_MATCH)).length,3);
console.log('PASS: six comma-separated filters, single/legacy filters, no duplicates, group, ports and limits');
