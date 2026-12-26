import assert from 'node:assert/strict';
import fs from 'node:fs';
import Constants from '../node_modules/yt-cast-receiver/dist/lib/Constants.js';

const source = fs.readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
const classText = source.slice(
  source.indexOf('class M1SPlayer extends Player {'),
  source.indexOf('\nasync function initializeVolume')
);

const calls = [];
let homeAssistantMuted = true;
let homeAssistantLevel = 0.06;
let failVolumeSet = false;
let skipVolumeSet = false;
let afterVolumeSet = () => {};
const haService = async (entityId, service, data) => {
  calls.push({ entityId, service, data });
  if (service === 'volume_set') {
    if (failVolumeSet) throw new Error('test volume error');
    if (!skipVolumeSet) homeAssistantLevel = data.volume_level;
    afterVolumeSet();
  }
  if (service === 'volume_mute') homeAssistantMuted = data.is_volume_muted;
};
const haRequest = async () => ({
  attributes: { is_volume_muted: homeAssistantMuted, volume_level: homeAssistantLevel }
});
class BasePlayer {}
class ContinuousAudioSession {
  constructor() { this.active = true; }
  async queueTrack() { return 1; }
  async waitTrackOutputStart() { return 5000; }
  setTransportLeadMs() {}
  async stop() { this.active = false; }
}
const M1SPlayer = new Function(
  'Player', 'Constants', 'log', 'sleep', 'haService', 'haRequest', 'nextStreamSerial', 'ContinuousAudioSession',
  `${classText}\nreturn M1SPlayer;`
)(BasePlayer, Constants, () => {}, async () => {}, haService, haRequest, () => 1, ContinuousAudioSession);

const player = new M1SPlayer({
  name: 'Bucataria de vara',
  entityId: 'media_player.bucataria_de_vara'
});
player.targetStillOwnedByYoutube = async () => true;
player.volume = { level: 6, muted: true };

await player.doSetVolume({ level: 7, muted: false });
assert.deepEqual(calls, [{
  entityId: 'media_player.bucataria_de_vara',
  service: 'volume_set',
  data: { volume_level: 0.07 }
}]);
assert.deepEqual(player.volume, { level: 7, muted: true });

calls.length = 0;
homeAssistantMuted = false;
await player.doSetVolume({ level: 8, muted: true });
assert.equal(calls.length, 1);
assert.equal(calls[0].service, 'volume_set');
assert.deepEqual(player.volume, { level: 8, muted: false });

function newStarter({ music = true, group = false } = {}) {
  const starter = new M1SPlayer({ name: 'Test', entityId: 'media_player.test', isGroup: group });
  if (group) starter.readTargetPlaybackState = async () => ({mediaId:'',attributes:{media_intent_generation:9}});
  starter.musicSenderActive = music;
  starter.prepareVideo = async (video, position) => ({ id: video.id, position, generation: ++starter.playGeneration });
  starter.waitForPendingGroupSenderRestore = async () => {};
  starter.guard = {begin:async def => def, play:async (def,data) => haService(def.entityId,'play_media',data),
    end:async () => true,owned:haRequest};
  starter.startOwnershipMonitor = () => {};
  starter.startProgressUpdates = () => {};
  starter.waitForTransportStarted = async () => ({ at: 5000, exact: true });
  starter.scheduleHomeAssistantMetadata = () => {};
  starter.refreshNextSourcePreparation = async () => {};
  return starter;
}

for (const { music = true, group = false, muted, expected } of [
  { muted: true, expected: ['play_media', 'volume_set', 'volume_mute'] },
  { muted: false, expected: ['play_media'] },
  { muted: undefined, expected: ['play_media'] },
  { muted: true, music: false, expected: ['play_media'] },
  { muted: true, group: true, expected: ['play_media'] }
]) {
  calls.length = 0;
  homeAssistantMuted = muted;
  homeAssistantLevel = 0.62;
  const starter = newStarter({ music, group });
  assert.equal(await starter.doPlay({ id: 'first' }, 0), true);
  assert.deepEqual(calls.map(call => call.service), expected);
  if (expected.length > 1) {
    assert.deepEqual(calls[1].data, { volume_level: 0.02 });
    assert.deepEqual(calls[2].data, { is_volume_muted: false });
    assert.deepEqual(starter.volume, { level: 2, muted: false });
  } else {
    assert.equal(homeAssistantLevel, 0.62);
    assert.equal(homeAssistantMuted, muted);
  }

  homeAssistantMuted = true;
  calls.length = 0;
  starter.switchTrackInsideSession = async () => true;
  assert.equal(await starter.doPlay({ id: 'second' }, 0), true);
  assert.deepEqual(calls, [], 'changing tracks in an existing session must respect mute');
}

for (const failure of ['write', 'readback', 'cancel']) {
  calls.length = 0;
  homeAssistantMuted = true;
  homeAssistantLevel = 0.62;
  const starter = newStarter();
  failVolumeSet = failure === 'write';
  skipVolumeSet = failure === 'readback';
  afterVolumeSet = () => { if (failure === 'cancel') starter.playGeneration++; };
  const starting = starter.doPlay({ id: 'first' }, 0);
  if (failure === 'cancel') await assert.rejects(starting, { code: 'M1S_SOURCE_CANCELLED' });
  else assert.equal(await starting, true);
  assert.deepEqual(calls.map(call => call.service), ['play_media', 'volume_set']);
  assert.equal(homeAssistantMuted, true, 'failed or superseded startup must never remove mute');
}
console.log('PASS: normal Cast volume preserves HA mute; a fresh individual YTM session unmutes only at a confirmed 2%, with failure and cancellation protection.');
