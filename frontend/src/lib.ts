export interface WifiInfo {
  interfaceName: string | null; state: string | null; ssid: string | null; bssid: string | null;
  band: string | null; channel: number | null; radioType: string | null; authentication: string | null;
  cipher: string | null; receiveMbps: number | null; transmitMbps: number | null;
  signalPercent: number | null; rssiDbm: number | null; available: boolean;
}
export interface PingResult {
  target: string; reachable: boolean; sent: number; received: number; packetLossPercent: number;
  latenciesMs: number[]; minMs: number | null; maxMs: number | null; avgMs: number | null; jitterMs: number | null;
}
export interface ScoreComponent { name: string; score: number | null; weight: number; detail: string; }
export interface Snapshot {
  ts: number; wifi: WifiInfo; gateway: string | null;
  gatewayPing: PingResult | null; externalPing: PingResult | null;
  internet: boolean; dns: { ok: boolean; ms: number | null } | null;
  localIp: string | null; interfaceName: string | null; localMac: string | null;
  health: { score: number | null; components: ScoreComponent[]; unavailable: string[] };
  uptimeSince: number;
}
export interface DeviceRow {
  ip: string; mac: string | null; hostname: string | null; vendor: string | null;
  first_seen: number; last_seen: number; seen_count: number; is_local: number; is_gateway: number; reachable: number;
}
export interface SampleRow {
  id: number; ts: number; ssid: string | null; rssi_dbm: number | null; signal_pct: number | null;
  channel: number | null; band: string | null; rx_mbps: number | null; tx_mbps: number | null;
  gw_avg: number | null; gw_loss: number | null; gw_jitter: number | null;
  ext_avg: number | null; ext_loss: number | null; ext_jitter: number | null; internet: number; health: number | null;
}
export interface AlertRow { id: number; ts: number; severity: string; kind: string; title: string; detail: string; }
export interface SpeedRow { id: number; ts: number; download_mbps: number | null; upload_mbps: number | null; latency_ms: number | null; jitter_ms: number | null; server: string | null; note: string | null; }
export interface Settings {
  intervalSec: number; retentionDays: number; weakSignalDbm: number; highLatencyMs: number; packetLossPct: number;
  interfaceName: string; theme: string; notifications: boolean; autoDiscovery: boolean;
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
  if (!r.ok) { const b = await r.json().catch(() => ({} as any)); throw new Error((b as any).error || `HTTP ${r.status}`); }
  return r.json();
}
export const api = {
  snapshot: () => json<Snapshot>('/api/snapshot'),
  history: (limit = 360) => json<SampleRow[]>(`/api/health/history?limit=${limit}`),
  devices: () => json<{ devices: DeviceRow[]; events: any[]; lastScanAt: number | null; scanning: boolean }>('/api/devices'),
  rescan: () => json('/api/devices/rescan', { method: 'POST' }),
  channels: () => json<{ networks: any[]; note?: string; cachedAt: number }>('/api/wifi/channels'),
  interfaces: () => json<{ interfaces: any[]; primary: any }>('/api/interfaces'),
  speedTest: () => json<any>('/api/speedtest', { method: 'POST' }),
  speedTests: () => json<SpeedRow[]>('/api/speedtests'),
  alerts: () => json<AlertRow[]>('/api/alerts'),
  outages: () => json<any[]>('/api/outages'),
  security: () => json<{ findings: any[]; generatedAt: number; scope: string }>('/api/security'),
  assistant: (question: string) => json<{ answer: string; basedOn: string[] }>('/api/assistant', { method: 'POST', body: JSON.stringify({ question }) }),
  settings: () => json<Settings>('/api/settings'),
  saveSettings: (s: Partial<Settings>) => json<Settings>('/api/settings', { method: 'PUT', body: JSON.stringify(s) }),
  report: ((days: number, format?: string) => format ? `/api/report?days=${days}&format=${format}` : json(`/api/report?days=${days}`)) as (days: number, format?: string) => any,
  ping: (target: string) => json<PingResult>('/api/ping', { method: 'POST', body: JSON.stringify({ target, count: 5 }) }),
};

export const UNAVAILABLE = 'Unavailable';
export const val = (v: string | number | null | undefined, suffix = '') => (v === null || v === undefined ? UNAVAILABLE : `${v}${suffix}`);
export const fmtTime = (ts: number) => new Date(ts).toLocaleString();
export const fmtClock = (ts: number) => new Date(ts).toLocaleTimeString();
