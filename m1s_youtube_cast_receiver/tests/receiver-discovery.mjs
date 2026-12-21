import assert from 'node:assert/strict';
import { fixture } from './ha-fixture.mjs';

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

// Registry membership comes before the optional name filter.
const f = fixture([...rooms.split(','),'hol']);
f.states.push(coordinator,router,unrelated);
f.registry.push({entity_id:coordinator.entity_id,config_entry_id:'non-audio',platform:'aqara_m1s_zigbee_router'});
f.cfg.individualMatch=rooms;
const found=await f.defs();
assert.equal(found.length,7);
assert.deepEqual(found.map(r=>r.port),[8099,8100,8101,8102,8103,8104,8105]);
f.cfg.individualMatch+=',BAIE, ,camera_de_oaspeti,';
assert.deepEqual(await f.defs(),found);
f.cfg.includeIndividual=false;
assert.equal((await f.defs()).length,1);
f.cfg.includeIndividual=true;
f.cfg.maxReceivers=3;
assert.equal((await f.defs()).length,3);
f.cfg.maxReceivers=16;
f.cfg.individualMatch=DEFAULT_INDIVIDUAL_MATCH;
assert.equal((await f.defs()).length,8);
f.hubs[1].rp.disabled_by='user';
f.hubs[2].rs.disabled_by='integration';
f.hubs[3].member.state='offline';
f.hubs[4].member.state='playing_sound';
f.hubs[5].player.state='unavailable';
f.hubs[6].rp.platform='other';
assert.equal((await f.defs()).length,2);
assert.equal((await f.catalog.settings()).items.length,8);
console.log('PASS: registry filters, no coordinator, disabled, unavailable, priority, comma filters, ports and limits');
