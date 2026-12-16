import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const helper = `// M1S guarded Cast queue synchronization
const m1sAnnouncedPlaylists = new WeakMap();
function m1sPlaylistMessage(AID, state) {
    const queue = state.queue;
    const videoId = queue.current?.id;
    const ids = queue.videoIds;
    if (!videoId || !Array.isArray(ids) || !ids.length
        || !ids.every(id => typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id))) return null;
    const declared = queue.current.context?.index;
    const index = Number.isInteger(declared) && ids[declared] === videoId ? declared : ids.indexOf(videoId);
    if (index < 0) return null;
    const payload = {
        videoIds: ids.join(','), videoId, currentIndex: index,
        currentTime: state.position, duration: state.duration, state: state.status
    };
    if (queue.id) payload.listId = queue.id;
    return new Message(AID, 'nowPlayingPlaylist', payload);
}
function m1sAnnounceCurrentPlaylist(app, player, owner, AID, state) {
    const loading = state.status === PLAYER_STATUSES.LOADING;
    if (loading) {
        // A YTM sender can start resolving the selected video as soon as it
        // receives nowPlaying, before the audio transport has started.
        if (!player.musicSenderActive || player.queue.current?.id !== state.queue.current?.id) return null;
    } else if (!player.continuousSession?.active || !player.ownsTarget || player.sessionRelinquished
        || player.currentVideoId !== state.queue.current?.id
        || ![PLAYER_STATUSES.PLAYING, PLAYER_STATUSES.PAUSED].includes(state.status)) return null;
    const message = m1sPlaylistMessage(AID, state);
    if (!message) return null;
    const { listId, currentIndex, videoIds } = message.payload;
    const previous = m1sAnnouncedPlaylists.get(app);
    if (previous?.owner === owner && previous?.transport === player.continuousSession
        && previous.loading === loading
        && previous.listId === listId && previous.currentIndex === currentIndex
        && previous.videoIds === videoIds) return null;
    m1sAnnouncedPlaylists.set(app, { owner, transport: player.continuousSession, loading, listId, currentIndex, videoIds });
    return message;
}
`;

export function patchQueueSync(input, version) {
  if (version !== '2.1.0') throw new Error(`Queue sync patch requires yt-cast-receiver 2.1.0; got ${version}`);
  const player = '__classPrivateFieldGet(this, _YouTubeApp_player, "f")';
  const active = '__classPrivateFieldGet(this, _YouTubeApp_activeSession, "f")';
  const oldLounge = "        case 'loungeStatus': {";
  const queueCase = `        case 'getPlaylist': {
            if (!m1sCanControl) break;
            const m1sQueuePlayer = ${player};
            const m1sQueueOwner = ${active};
            const m1sQueueState = await m1sReadWakePlaybackState(m1sQueuePlayer);
            if (m1sQueueState) {
                const m1sQueueReply = m1sPlaylistMessage(AID, m1sQueueState.current);
                if (!m1sQueueReply) break;
                m1sWakeMessageGuards.set(m1sQueueReply, () => {
                    const liveQueue = m1sQueuePlayer.queue.getState();
                    return m1sQueueState.isCurrent() && m1sQueueOwner === ${active}
                        && (session === m1sQueueOwner || (m1sYtmSidecar
                            && isMusicSender(__classPrivateFieldGet(this, _YouTubeApp_connectedSenders, "f"), client)))
                        && liveQueue.id === m1sQueueState.current.queue.id
                        && liveQueue.videoIds.join(',') === m1sQueueReply.payload.videoIds
                        && liveQueue.current?.context?.index === m1sQueueState.current.queue.current?.context?.index;
                });
                sendMessages.push(m1sQueueReply);
            }
            break;
        }
`;
  const oldEvent = `    if (statusChanged || positionChanged) {
        messages.push(new Message.OnStateChange(AID, current));
    }
    if (nowPlayingChanged || autoplayChanged || (statusChanged && (!previous || previous.status !== PLAYER_STATUSES.PLAYING))) {
        messages.push(new Message.NowPlaying(AID, current), new Message.OnHasPreviousNextChanged(AID, ${player}.getNavInfo()));
    }
    if (volumeChanged) {
        messages.push(new Message.OnVolumeChanged(AID, current.volume));
    }
    if (autoplayChanged) {
        messages.push(new Message.AutoplayUpNext(AID, current.queue.autoplay?.id || null));
    }`;
  const event = `    if (payload.m1sTimelineOnly) {
        messages.push(new Message.OnStateChange(AID, current));
    } else {
        if (statusChanged || positionChanged) {
            messages.push(new Message.OnStateChange(AID, current));
        }
        if (nowPlayingChanged || autoplayChanged || (statusChanged && (!previous || previous.status !== PLAYER_STATUSES.PLAYING))) {
            const playlist = m1sAnnounceCurrentPlaylist(this, ${player}, ${active}, AID, current);
            if (playlist) messages.unshift(playlist);
            messages.push(new Message.NowPlaying(AID, current), new Message.OnHasPreviousNextChanged(AID, ${player}.getNavInfo()));
        }
        if (volumeChanged) {
            messages.push(new Message.OnVolumeChanged(AID, current.volume));
        }
        if (autoplayChanged) {
            messages.push(new Message.AutoplayUpNext(AID, current.queue.autoplay?.id || null));
        }
    }`;
  const source = input.replace(/\r\n/g, '\n');
  const once = (value, target) => value.split(target).length === 2;
  if (source.includes('// M1S guarded Cast queue synchronization')) {
    if (![helper, queueCase, event].every(target => once(source, target))) {
      throw new Error('Queue sync patch has an invalid existing installation');
    }
    return source;
  }
  if (![oldLounge, oldEvent, 'async function m1sReadWakePlaybackState(player)'].every(target => once(source, target))) {
    throw new Error('Queue sync patch target mismatch');
  }
  return helper + source.replace(oldLounge, queueCase + oldLounge).replace(oldEvent, event);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL('./node_modules/yt-cast-receiver/', import.meta.url);
  const pkg = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8'));
  const app = new URL('dist/lib/app/YouTubeApp.js', root);
  const source = fs.readFileSync(app, 'utf8');
  const patched = patchQueueSync(source, pkg.version);
  if (patched !== source) fs.writeFileSync(app, patched);
}
