/** Pure parsing / calculation utilities. No I/O — fully unit-testable with recorded fixtures. */

export interface WifiInfo {
  interfaceName: string | null;
  state: string | null;
  ssid: string | null;
  bssid: string | null;
  band: string | null;
  channel: number | null;
  radioType: string | null;
  authentication: string | null;
  cipher: string | null;
  receiveMbps: number | null;
  transmitMbps: number | null;
  signalPercent: number | null;
  rssiDbm: number | null;
  available: boolean;
}

function val(lines: string[], keys: string[]): string | null {
  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    if (keys.includes(key)) return line.slice(idx + 1).trim();
  }
  return null;
}

export function parseNetshInterfaces(output: string): WifiInfo {
  const lines = output.split(/\r?\n/);
  const num = (s: string | null) => {
    if (!s) return null;
    const m = s.match(/-?\d+(\.\d+)?/);
    return m ? Number(m[0]) : null;
  };
  const signalRaw = val(lines, ['signal']);
  const signal = signalRaw ? num(signalRaw) : null;
  const rssi = num(val(lines, ['rssi']));
  const info: WifiInfo = {
    interfaceName: val(lines, ['name']),
    state: val(lines, ['state']),
    ssid: val(lines, ['ssid']),
    bssid: val(lines, ['ap bssid', 'bssid']),
    band: val(lines, ['band']),
    channel: num(val(lines, ['channel'])),
    radioType: val(lines, ['radio type']),
    authentication: val(lines, ['authentication']) ?? val(lines, ['connected akm-cipher']),
    cipher: null,
    receiveMbps: num(val(lines, ['receive rate (mbps)'])),
    transmitMbps: num(val(lines, ['transmit rate (mbps)'])),
    signalPercent: signal,
    rssiDbm: rssi !== null && rssi <= 0 ? rssi : null,
    available: /state\s*:\s*connected/i.test(output),
  };
  // Cipher often appears inside "Connected Akm-cipher : [ akm = ..., cipher = ... ]"
  const cipherMatch = output.match(/cipher\s*=\s*([0-9a-fA-F:-]+)/i);
  if (cipherMatch) info.cipher = cipherMatch[1];
  if (!info.available) { info.ssid = null; }
  return info;
}

export interface NearbyAp {
  ssid: string | null;
  bssid: string;
  signalPercent: number | null;
  channel: number | null;
  band: string | null;
  authentication: string | null;
}

export function parseNetshNetworks(output: string): NearbyAp[] {
  const aps: NearbyAp[] = [];
  let current: Partial<NearbyAp> | null = null;
  const flush = () => { if (current?.bssid) aps.push(current as NearbyAp); };
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^BSSID\s+\d+/i.test(line)) {
      const prevSsid: string | null = (current as Partial<NearbyAp> | null)?.ssid ?? null;
      flush();
      const bssid = line.match(/BSSID\s+\d+\s*:\s*(\S+)/i)?.[1] || null;
      current = { ssid: prevSsid, bssid: bssid ?? '', signalPercent: null, channel: null, band: null, authentication: null };
      continue;
    }
    if (!current) {
      const ssidM = line.match(/^SSID\s+\d+\s*:\s*(.*)$/i);
      if (ssidM) current = { ssid: ssidM[1].trim() || null, bssid: '', signalPercent: null, channel: null, band: null, authentication: null };
      continue;
    }
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const v = line.slice(idx + 1).trim();
    if (key === 'signal') { const m = v.match(/\d+/); current.signalPercent = m ? Number(m[0]) : null; }
    else if (key === 'channel') { const m = v.match(/\d+/); current.channel = m ? Number(m[0]) : null; }
    else if (key === 'band') current.band = v;
    else if (key === 'authentication') current.authentication = v;
  }
  flush();
  return aps;
}

export interface ArpEntry { ip: string; mac: string; type: string; }

export function parseArp(output: string): ArpEntry[] {
  const out: ArpEntry[] = [];
  const seen = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const m = line.match(/(\d{1,3}(?:\.\d{1,3}){3})\s+([0-9a-fA-F]{2}(?:-[0-9a-fA-F]{2}){5})\s+(\S+)/);
    if (!m) continue;
    const mac = m[2].replace(/-/g, ':').toLowerCase();
    if (mac.startsWith('01:00:5e') || mac === 'ff:ff:ff:ff:ff:ff') continue; // multicast / broadcast
    const key = `${m[1]}|${mac}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ip: m[1], mac, type: m[3] });
  }
  return out;
}

export interface PingResult {
  target: string;
  reachable: boolean;
  sent: number;
  received: number;
  packetLossPercent: number;
  latenciesMs: number[];
  minMs: number | null;
  maxMs: number | null;
  avgMs: number | null;
  jitterMs: number | null;
}

export function parsePing(output: string, target: string): PingResult {
  const latencies: number[] = [];
  const timeRe = /time(?:=|<)(\d+(?:\.\d+)?)\s*ms/gi;
  let m: RegExpExecArray | null;
  while ((m = timeRe.exec(output)) !== null) latencies.push(Number(m[1]));
  const stats = output.match(/Packets:\s*Sent\s*=\s*(\d+),\s*Received\s*=\s*(\d+),\s*Lost\s*=\s*(\d+)/i);
  const sent = stats ? Number(stats[1]) : Math.max(latencies.length, 0);
  const received = stats ? Number(stats[2]) : latencies.length;
  const loss = sent > 0 ? ((sent - received) / sent) * 100 : 100;
  return {
    target,
    reachable: received > 0,
    sent, received,
    packetLossPercent: Math.round(loss * 10) / 10,
    latenciesMs: latencies,
    minMs: latencies.length ? Math.min(...latencies) : null,
    maxMs: latencies.length ? Math.max(...latencies) : null,
    avgMs: latencies.length ? round1(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
    jitterMs: computeJitter(latencies),
  };
}

export function round1(n: number): number { return Math.round(n * 10) / 10; }

/** Mean absolute deviation between consecutive samples (RFC 3550-style smoothed jitter simplified). */
export function computeJitter(samples: number[]): number | null {
  if (samples.length < 2) return null;
  let acc = 0;
  for (let i = 1; i < samples.length; i++) acc += Math.abs(samples[i] - samples[i - 1]);
  return round1(acc / (samples.length - 1));
}

export function packetLoss(sent: number, received: number): number {
  if (sent <= 0) return 100;
  return round1(Math.max(0, ((sent - received) / sent) * 100));
}

export function parseDefaultGateway(routeOutput: string): string | null {
  for (const line of routeOutput.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === '0.0.0.0' && parts[1] === '0.0.0.0' && /^\d{1,3}(\.\d{1,3}){3}$/.test(parts[2] || '')) return parts[2];
  }
  return null;
}

/** Expand an IPv4 + netmask into the host range of that subnet (capped). */
export function subnetHosts(ip: string, netmask: string): string[] {
  const toInt = (s: string) => s.split('.').reduce((a, o) => ((a << 8) + (Number(o) & 255)) >>> 0, 0);
  const ipI = toInt(ip), maskI = toInt(netmask);
  const network = (ipI & maskI) >>> 0;
  const broadcast = (network | (~maskI >>> 0)) >>> 0;
  const start = network + 1, end = broadcast - 1;
  const count = end - start + 1;
  if (count <= 0 || count > 4096) return [];
  const toStr = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  const hosts: string[] = [];
  for (let n = start; n <= end; n++) hosts.push(toStr(n));
  return hosts;
}

const OUI: Record<string, string> = {
  '00:1B:63': 'Apple', '3C:46:45': 'TP-Link', 'F0:9F:C2': 'Apple', '00:0C:29': 'VMware',
  '8C:3B:AD': 'Apple', 'DC:A9:04': 'Raspberry Pi Trading', 'B8:27:EB': 'Raspberry Pi Foundation',
  '28:6C:07': 'Samsung Electronics', '5C:51:4F': 'Samsung Electronics', '94:65:2D': 'Samsung Electronics',
  'AC:5A:3E': 'Xiaomi', '50:8F:4C': 'Xiaomi', '64:09:80': 'Xiaomi', '34:CE:00': 'Xiaomi Communications',
  '00:25:00': 'Apple', 'F4:5C:89': 'Apple', 'A4:83:E7': 'Apple', '7C:6D:62': 'Apple',
  '18:B4:30': 'Google', 'F8:8F:CA': 'Google Nest', '54:60:09': 'Google', 'A8:BD:27': 'Google Fiber',
  '50:3E:AA': 'Amazon Technologies', '68:54:FD': 'Amazon Technologies', '84:D6:69': 'Amazon',
  '00:17:C5': 'Apple', '60:45:CB': 'Honor Device', 'C0:E4:34': 'Huawei', '00:E0:FC': 'Huawei',
  '48:5B:39': 'TP-Link', '50:C7:BF': 'TP-Link', 'E8:6E:1F': 'TP-Link', '14:14:4B': 'TP-Link',
  '84:90:32': 'OnePlus', '6C:6E:64': 'OnePlus', '24:5A:5E': 'OnePlus',
  '08:9B:4B': 'Redmi', '30:BB:7A': 'Redmi', '64:B4:A6': 'Apple', 'B0:DC:EF': 'Intel',
  '3C:7C:3F': 'ASUSTek', 'D8:32:E3': 'Unknown vendor (locally administered MAC)', 'A0:FF:0C': 'Unknown vendor',
  'DE:17:A2': 'Locally administered / randomised MAC', '0E:D6:B6': 'Locally administered / randomised MAC',
  'E4:5F:01': 'Raspberry Pi Trading', 'DC:A6:32': 'Raspberry Pi Trading', '2C:CF:67': 'Espressif (IoT)',
  '7C:DF:A1': 'Espressif (IoT)', 'AC:67:B2': 'Espressif (IoT)', '24:6F:28': 'Espressif (IoT)',
  '00:90:4C': 'Epiphan / misc', 'CC:2D:21': 'Meta Platforms', 'A4:C3:F0': 'Realtek Semiconductor',
};

export function vendorForMac(mac: string): string | null {
  if (!mac) return null;
  const prefix = mac.toUpperCase().slice(0, 8);
  if (OUI[prefix]) return OUI[prefix];
  const firstOctet = parseInt(mac.split(':')[0], 16);
  if ((firstOctet & 0x02) === 0x02) return 'Locally administered / randomised MAC';
  return null; // unknown — we do not guess
}

/** RSSI (dBm) -> signal quality 0..100. -50 excellent, -90 unusable. */
export function rssiToQuality(rssiDbm: number): number {
  const q = ((rssiDbm + 90) / 40) * 100;
  return Math.round(Math.max(0, Math.min(100, q)));
}

export interface ScoreComponent { name: string; score: number | null; weight: number; detail: string; }
export interface HealthScore { score: number | null; components: ScoreComponent[]; unavailable: string[]; }

function latencyScore(avg: number | null, warn: number, bad: number): number | null {
  if (avg === null) return null;
  if (avg <= warn) return 100;
  if (avg >= bad) return 0;
  return Math.round(100 * (1 - (avg - warn) / (bad - warn)));
}

/** Weighted health score over AVAILABLE components only; unavailable are named, never invented. */
export function computeHealthScore(input: {
  rssiDbm: number | null; signalPercent: number | null;
  gatewayAvgMs: number | null; gatewayLoss: number | null;
  externalAvgMs: number | null; externalLoss: number | null; jitterMs: number | null;
}): HealthScore {
  const components: ScoreComponent[] = [];
  const signal = input.rssiDbm !== null ? rssiToQuality(input.rssiDbm)
    : input.signalPercent !== null ? Math.round(input.signalPercent) : null;
  components.push({ name: 'Wi-Fi signal', score: signal, weight: 25, detail: input.rssiDbm !== null ? `${input.rssiDbm} dBm` : input.signalPercent !== null ? `${input.signalPercent}%` : 'Unavailable' });
  components.push({ name: 'Gateway latency', score: latencyScore(input.gatewayAvgMs, 5, 100), weight: 20, detail: input.gatewayAvgMs !== null ? `${input.gatewayAvgMs} ms avg` : 'Unavailable' });
  components.push({ name: 'Internet latency', score: latencyScore(input.externalAvgMs, 20, 300), weight: 20, detail: input.externalAvgMs !== null ? `${input.externalAvgMs} ms avg` : 'Unavailable' });
  const loss = input.externalLoss ?? input.gatewayLoss;
  components.push({ name: 'Packet loss', score: loss === null ? null : Math.max(0, Math.round(100 - loss * 10)), weight: 20, detail: loss !== null ? `${loss}%` : 'Unavailable' });
  components.push({ name: 'Jitter', score: input.jitterMs === null ? null : Math.max(0, Math.round(100 - input.jitterMs * 4)), weight: 15, detail: input.jitterMs !== null ? `${input.jitterMs} ms` : 'Unavailable' });
  const avail = components.filter(c => c.score !== null);
  if (!avail.length) return { score: null, components, unavailable: components.map(c => c.name) };
  const wSum = avail.reduce((a, c) => a + c.weight, 0);
  const score = Math.round(avail.reduce((a, c) => a + (c.score! * c.weight), 0) / wSum);
  return { score, components, unavailable: components.filter(c => c.score === null).map(c => c.name) };
}

export function ipToInt(ip: string): number {
  return ip.split('.').reduce((a, o) => ((a << 8) + (Number(o) & 255)) >>> 0, 0);
}
