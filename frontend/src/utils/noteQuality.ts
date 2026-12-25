// Existing lectures remain unchanged in storage. Collapse only obvious prose loops.
export function hasProseLoop(text: string) {
  if (text.length < 160) return false;
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  for (let i = 0; i < words.length; i++) {
    for (let size = 1; size <= 32; size++) {
      const length = size * Math.max(4, Math.ceil(20 / size));
      if (i + length > words.length) continue;
      let offset = size;
      while (offset < length && words[i + offset] === words[i + offset % size]) offset++;
      if (offset === length) return true;
    }
  }
  return false;
}

const LIST_PREFIX_RE = /^(?:\d{1,2}[.)]\s+|[•●◦▪]\s+|[-*]\s+(?=[A-Za-z]))/;

/** Strip accidental leading numbering ('1. ', '2) ') or bullet markers while preserving negative numbers. */
export function stripListPrefix(text: string): string {
  return (text || '').trim().replace(LIST_PREFIX_RE, '').trim();
}

export function normalizeTextKey(text: string): string {
  return (text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
