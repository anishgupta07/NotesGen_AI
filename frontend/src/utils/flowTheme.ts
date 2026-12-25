import type { FlowRole, ThemeMode } from '../types';

export interface FlowRoleStyle {
  fill: string;
  stroke: string;
  iconBg: string;
  iconColor: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
}

const VALID_ROLES = new Set<FlowRole>([
  'client', 'mobile', 'user', 'browser', 'load_balancer', 'gateway', 'cdn',
  'server', 'worker', 'cache', 'database', 'object_storage', 'queue',
  'lock', 'security', 'file', 'decision', 'warning', 'note',
]);

function makeDark(accent: string, tint: string): FlowRoleStyle {
  return {
    fill: tint,
    stroke: accent,
    iconBg: `${accent}22`,
    iconColor: accent,
    badgeBg: `${accent}1E`,
    badgeText: accent,
    badgeBorder: `${accent}48`,
  };
}

function makeLight(accent: string, stroke: string, tint: string): FlowRoleStyle {
  return {
    fill: tint,
    stroke,
    iconBg: `${stroke}18`,
    iconColor: accent,
    badgeBg: `${stroke}14`,
    badgeText: accent,
    badgeBorder: `${stroke}40`,
  };
}

export const ROLE_PALETTE: Record<ThemeMode, Record<FlowRole, FlowRoleStyle>> = {
  dark: {
    client: makeDark('#38BDF8', '#0D1E2B'),
    mobile: makeDark('#38BDF8', '#0D1E2B'),
    user: makeDark('#38BDF8', '#0D1E2B'),
    browser: makeDark('#38BDF8', '#0D1E2B'),
    cdn: makeDark('#2DD4BF', '#0B2222'),
    gateway: makeDark('#2DD4BF', '#0B2222'),
    load_balancer: makeDark('#2DD4BF', '#0B2222'),
    server: makeDark('#818CF8', '#17172D'),
    worker: makeDark('#818CF8', '#17172D'),
    database: makeDark('#34D399', '#0B211A'),
    object_storage: makeDark('#A78BFA', '#1C1430'),
    file: makeDark('#A78BFA', '#1C1430'),
    cache: makeDark('#FBBF24', '#261C09'),
    queue: makeDark('#FB923C', '#28160A'),
    lock: makeDark('#2DD4BF', '#0B2222'),
    security: makeDark('#818CF8', '#17172D'),
    decision: makeDark('#FBBF24', '#261C09'),
    warning: makeDark('#FB7185', '#2A1119'),
    note: makeDark('#FDE047', '#26220A'),
  },
  light: {
    client: makeLight('#0369A1', '#0284C7', '#F0F9FF'),
    mobile: makeLight('#0369A1', '#0284C7', '#F0F9FF'),
    user: makeLight('#0369A1', '#0284C7', '#F0F9FF'),
    browser: makeLight('#0369A1', '#0284C7', '#F0F9FF'),
    cdn: makeLight('#0F766E', '#0D9488', '#F0FDFA'),
    gateway: makeLight('#0F766E', '#0D9488', '#F0FDFA'),
    load_balancer: makeLight('#0F766E', '#0D9488', '#F0FDFA'),
    server: makeLight('#4338CA', '#4F46E5', '#EEF2FF'),
    worker: makeLight('#4338CA', '#4F46E5', '#EEF2FF'),
    database: makeLight('#047857', '#059669', '#ECFDF5'),
    object_storage: makeLight('#6D28D9', '#7C3AED', '#F5F3FF'),
    file: makeLight('#6D28D9', '#7C3AED', '#F5F3FF'),
    cache: makeLight('#B45309', '#D97706', '#FFFBEB'),
    queue: makeLight('#C2410C', '#EA580C', '#FFF7ED'),
    lock: makeLight('#0F766E', '#0D9488', '#F0FDFA'),
    security: makeLight('#4338CA', '#4F46E5', '#EEF2FF'),
    decision: makeLight('#B45309', '#D97706', '#FFFBEB'),
    warning: makeLight('#BE123C', '#E11D48', '#FFF1F2'),
    note: makeLight('#854D0E', '#CA8A04', '#FEFCE8'),
  },
};

export function inferFlowRole(label: string, explicitRole?: string | null): FlowRole {
  if (explicitRole && VALID_ROLES.has(explicitRole as FlowRole)) {
    return explicitRole as FlowRole;
  }
  const low = (label || '').toLowerCase();
  if (/\b(error|fail(?:ed|ure)?|bottleneck|stale|thundering|herd|penetration|timeout|crash|warn)\b/.test(low)) return 'warning';
  if (/\b(cache|redis|memcache(?:d)?)\b/.test(low)) return 'cache';
  if (/\b(s3|bucket|blob|object\s*storage|object\s*store|gcs|r2|minio)\b/.test(low)) return 'object_storage';
  if (/\b(db|sql|postgres(?:ql)?|mysql|sqlite|mongo(?:db)?|database|table|replica|shard)\b/.test(low)) return 'database';
  if (/\b(queue|kafka|sqs|rabbit(?:mq)?|pub\s*\/?\s*sub|stream|broker|event\s*bus)\b/.test(low)) return 'queue';
  if (/\b(load\s*balancer|lb|nginx|haproxy)\b/.test(low)) return 'load_balancer';
  if (/\b(cdn|cloudfront|cloudflare|edge)\b/.test(low)) return 'cdn';
  if (/\b(gateway|api\s*gw|router|reverse\s*proxy|proxy)\b/.test(low)) return 'gateway';
  if (/\b(phone|mobile|ios|android|app\s*client)\b/.test(low)) return 'mobile';
  if (/\b(browser|web\s*app|frontend|chrome|tab)\b/.test(low)) return 'browser';
  if (/\b(user|client|customer|viewer|student|riya|caller|requester)\b/.test(low)) return 'client';
  if (/\b(lock|mutex|semaphore)\b/.test(low)) return 'lock';
  if (/\b(auth|oauth|jwt|security|tls|ssl|firewall|waf)\b/.test(low)) return 'security';
  if (/\b(worker|consumer|job|cron|batch)\b/.test(low)) return 'worker';
  if (/\b(file|jpg|jpeg|png|pdf|photo|image|video|chunk|blob\s*part)\b/.test(low)) return 'file';
  if (/\b(note|tip|insight|takeaway)\b/.test(low)) return 'note';
  if (/\?$/.test(low.trim()) || /\b(hit\s*or\s*miss|check|decision|branch)\b/.test(low)) return 'decision';
  return 'server';
}

/** Compact 24x24 Lucide-style stroke SVG paths so icons export faithfully in SVG & PNG. */
export const ROLE_ICON_PATHS: Record<FlowRole, string[]> = {
  client: ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'],
  user: ['M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'],
  mobile: ['M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z', 'M12 18h.01'],
  browser: ['M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z', 'M2 9h20', 'M6 7h.01', 'M9 7h.01'],
  load_balancer: ['M4 12h6', 'M14 6l6 6-6 6', 'M10 12c2 0 2-6 5-6h5', 'M10 12c2 0 2 6 5 6h5'],
  gateway: ['M12 3v18', 'M3 12h6', 'M15 12h6', 'M9 7l-4 5 4 5', 'M15 7l4 5-4 5'],
  cdn: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z', 'M2 12h20', 'M12 2a15 15 0 0 1 0 20', 'M12 2a15 15 0 0 0 0 20'],
  server: ['M4 4h16a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z', 'M4 13h16a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z', 'M7 7.5h.01', 'M7 16.5h.01'],
  worker: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z', 'M12 2v3', 'M12 19v3', 'M4.9 4.9l2.1 2.1', 'M17 17l2.1 2.1', 'M2 12h3', 'M19 12h3', 'M4.9 19.1L7 17', 'M17 7l2.1-2.1'],
  cache: ['M13 2L4 14h7l-1 8 9-12h-7l1-8Z'],
  database: ['M12 3c-4.4 0-8 1.3-8 3s3.6 3 8 3 8-1.3 8-3-3.6-3-8-3Z', 'M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6', 'M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'],
  object_storage: ['M20 17.5A4.5 4.5 0 0 0 17.5 9h-1.3A7 7 0 1 0 4 14.9', 'M8 16h8', 'M8 19h8'],
  file: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z', 'M14 2v6h6', 'M8 13h8', 'M8 17h5'],
  queue: ['M12 3l9 4.5-9 4.5-9-4.5L12 3Z', 'M3 12l9 4.5 9-4.5', 'M3 16.5L12 21l9-4.5'],
  lock: ['M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z', 'M8 11V7a4 4 0 0 1 8 0v4'],
  security: ['M12 2l8 4v6c0 5-3.4 9.5-8 11-4.6-1.5-8-6-8-11V6l8-4Z', 'M9 12l2 2 4-4'],
  decision: ['M12 2l10 10-10 10L2 12 12 2Z', 'M12 8v5', 'M12 16h.01'],
  warning: ['M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z', 'M12 9v4', 'M12 17h.01'],
  note: ['M9 18h6', 'M10 22h4', 'M12 2a7 7 0 0 0-4 12.7c.7.5 1 1.3 1 2.3h6c0-1 .3-1.8 1-2.3A7 7 0 0 0 12 2Z'],
};

/** Deterministic FNV-1a seed so roughjs sketches never jitter on re-render. */
export function stableSeed(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 2147483645 + 1;
}

export function getMermaidClassDefs(theme: ThemeMode): string[] {
  const palette = ROLE_PALETTE[theme];
  const ink = theme === 'dark' ? '#F4F4F5' : '#18181B';
  const map: Array<[string, FlowRole]> = [
    ['client', 'client'],
    ['cdn', 'cdn'],
    ['server', 'server'],
    ['db', 'database'],
    ['storage', 'object_storage'],
    ['cache', 'cache'],
    ['queue', 'queue'],
    ['warn', 'warning'],
  ];
  return map.map(([name, role]) => {
    const s = palette[role];
    return `classDef ${name} fill:${s.fill},stroke:${s.stroke},stroke-width:2px,color:${ink};`;
  });
}
