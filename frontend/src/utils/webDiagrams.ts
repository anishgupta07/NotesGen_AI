export interface WebDiagram {
  title: string;
  image: string;
  source: string;
  author: string;
  license: string;
}

interface CommonsPage {
  title: string;
  index: number;
  imageinfo?: {
    thumburl?: string;
    url?: string;
    mime?: string;
    extmetadata?: Record<string, { value?: string }>;
  }[];
}

const topics: [RegExp, string][] = [
  [/\bqueues?\b.*\basynchronous\b|\basynchronous\b.*\bqueues?\b|\bsynchronous\b.*\basynchronous\b/i, 'message queue'],
  [/\b(?:tcp|three.way|3.way)\b.*handshake/i, 'TCP handshake'],
  [/\bweb\s?sockets?\b/i, 'WebSocket'],
  [/\blong polling\b/i, 'long polling'],
  [/\bshort polling\b/i, 'HTTP polling'],
  [/\bserver.sent events\b/i, 'Server sent events'],
  [/\bwebhooks?\b/i, 'webhook'],
  [/\bhttp\b.*\b(?:request|response)\b/i, 'HTTP request response'],
  [/\b(?:cdns?|content delivery networks?)\b/i, 'content delivery network'],
  [/\bprefix sums?\b/i, 'prefix sum'],
];

export function topicKeywords(title: string) {
  const match = topics.find(([pattern]) => pattern.test(title));
  if (match) return match[1];
  return title.replace(/https?:\/\/\S+|\S+@\S+/gi, ' ')
    .replace(/\b(?:intro(?:duction)?|overview|understanding|fundamentals|basics?|concepts?|working|mechanism|how|does|the|a|and|of|in|to|for|with|diagram)\b/gi, ' ')
    .replace(/[^\p{L}\p{M}\p{N}+#-]+/gu, ' ').trim().split(/\s+/).slice(0, 5).join(' ').slice(0, 90);
}

function credit(raw?: string) {
  // Metadata sometimes contains linked HTML. Keep only plain text.
  return (raw || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

export function selectDiagrams(pages: CommonsPage[], topic: string): WebDiagram[] {
  const words = topic.toLowerCase().split(/\s+/).filter(w => w.length >= 2);
  const matches = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    const image = info?.thumburl || info?.url;
    if (!image || !image.startsWith('https://upload.wikimedia.org/wikipedia/commons/')) continue;
    if (!['image/svg+xml', 'image/png', 'image/jpeg', 'image/webp'].includes(info?.mime || '')) continue;
    const title = page.title.replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' ');
    if (/\b(?:logo|screenshot|portrait|icon|flag)\b/i.test(title)) continue;
    const hits = words.filter(w => title.toLowerCase().includes(w)).length;
    const graphic = /diagram|flowchart|schema|architecture|sequence|handshake|workflow|illustration/i.test(title);
    if (!hits || (!graphic && info?.mime === 'image/jpeg')) continue;
    const score = 5 * hits + Number(graphic) * 3 + Number(info?.mime === 'image/svg+xml');
    const source = 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(page.title.replace(/ /g, '_'));
    const author = credit(info?.extmetadata?.Artist?.value);
    const license = credit(info?.extmetadata?.LicenseShortName?.value);
    matches.push({ score, index: page.index, diagram: { title, image, author, license, source } });
  }
  return matches.sort((a,b) => b.score - a.score || a.index - b.index).slice(0, 5).map(m => m.diagram);
}

// Known Commons files remain available when the search endpoint is busy.
const examples = new Map<string, WebDiagram>([
  ['tcp handshake', {
    title: 'TCP three-way handshake',
    image: 'https://upload.wikimedia.org/wikipedia/commons/9/98/Tcp-handshake.svg',
    source: 'https://commons.wikimedia.org/wiki/File:Tcp-handshake.svg',
    author: 'Snubcube', license: 'CC BY-SA 3.0',
  }],
  ['websocket', {
    title: 'WebSocket communication',
    image: 'https://upload.wikimedia.org/wikipedia/commons/c/ca/Websocket.png',
    source: 'https://commons.wikimedia.org/wiki/File:Websocket.png',
    author: 'Mrharispe', license: 'CC BY-SA 4.0',
  }],
  ['content delivery network', {
    title: 'Single server versus content delivery network',
    image: 'https://upload.wikimedia.org/wikipedia/commons/2/26/NCDN_-_CDN.svg',
    source: 'https://commons.wikimedia.org/wiki/File:NCDN_-_CDN.svg',
    author: 'Kanoha and \u0414.\u0418\u043b\u044c\u0438\u043d', license: 'CC0',
  }],
]);

export function inlineDiagram(title: string) {
  const topic = topicKeywords(title).toLowerCase();
  if (topic === 'message queue') return {
    title: 'Synchronous requests and asynchronous queues', image: '/queue-messaging.svg',
    source: '/queue-messaging.svg', author: 'NotesGen AI', license: '',
  };
  return examples.get(topic);
}

const cache = new Map<string, WebDiagram[]>();

export async function searchDiagrams(topic: string, signal: AbortSignal): Promise<WebDiagram[]> {
  const key = topic.trim().toLowerCase();
  if (!key) return [];
  const saved = cache.get(key);
  if (saved) return saved;
  const example = examples.get(key);
  let results: WebDiagram[];
  try {
    results = await lookup(key, signal);
  } catch (error) {
    if (!example || (signal.aborted && signal.reason !== 'timeout')) throw error;
    return [example];
  }
  if (example) results = [example, ...results.filter(item => item.image !== example.image &&
    !item.image.includes(example.image.split('/').pop()!))].slice(0, 5);
  if (results.length) {
    if (cache.size >= 60) cache.delete(cache.keys().next().value!);
    cache.set(key, results);
  }
  return results;
}

async function lookup(key: string, signal: AbortSignal) {
  const queries = [key + ' diagram', key];
  if (key.split(' ').length > 2) queries.push(key.split(' ').slice(0, 2).join(' ') + ' diagram');
  if (key === 'message queue') queries.push('message broker');
  for (const query of queries) {
    const params = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', origin: '*',
      generator: 'search', gsrnamespace: '6', gsrlimit: '15', gsrsearch: query,
      prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: '960',
      iiextmetadatafilter: 'Artist|LicenseShortName',
    });
    const response = await fetch('https://commons.wikimedia.org/w/api.php?' + params, {
      credentials: 'omit', referrerPolicy: 'no-referrer', signal,
    });
    if (!response.ok) throw new Error('Search unavailable');
    const result = await response.json();
    if (result.error) throw new Error('Search unavailable');
    const diagrams = selectDiagrams(result.query?.pages || [], query.replace(/ diagram$/, ""));
    if (diagrams.length) return diagrams;
  }
  return [];
}
