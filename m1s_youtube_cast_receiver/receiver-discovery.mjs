export const DEFAULT_INDIVIDUAL_MATCH = 'aqara_m1s_zigbee';
export const LEGACY_ROUTER_MATCH = 'aqara_m1s_zigbee_router';

export function normalizeIndividualMatch(value) {
  const match = String(value || DEFAULT_INDIVIDUAL_MATCH).trim().toLowerCase();
  if (!match || match === LEGACY_ROUTER_MATCH) return DEFAULT_INDIVIDUAL_MATCH;
  return match;
}

export function individualReceiverMatches(state, match) {
  const entityId = String(state?.entity_id || '');
  const friendlyName = String(state?.attributes?.friendly_name || '');
  const haystack = `${entityId} ${friendlyName}`.toLowerCase();
  const normalized = normalizeIndividualMatch(match);
  if (normalized.includes(',')) {
    const ids = normalized.split(',').map(value => value.trim()).filter(Boolean);
    return ids.some(value => entityId.toLowerCase() === (value.startsWith('media_player.') ? value : `media_player.${value}`));
  }
  return haystack.includes(normalized);
}
