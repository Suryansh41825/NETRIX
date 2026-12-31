/** Windows measurement layer. Every value comes from a real OS command; failures degrade to "Unavailable", never fabricated data. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { networkInterfaces } from 'node:os';
import { reverse } from 'node:dns/promises';
import {
  parseNetshInterfaces, parseNetshNetworks, parseArp, parsePing, parseDefaultGateway,
  subnetHosts, vendorForMac, type WifiInfo, type NearbyAp, type PingResult, type ArpEntry,
} from './parsers.js';

const exec = promisify(execFile);
const isWin = process.platform === 'win32';

async function run(file: string, args: string[], timeoutMs = 15000): Promise<string> {
  const { stdout } = await exec(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  return stdout;
}

export async function getWifi(): Promise<WifiInfo> {
  if (!isWin) return { interfaceName: null, state: null, ssid: null, bssid: null, band: null, channel: null, radioType: null, authentication: null, cipher: null, receiveMbps: null, transmitMbps: null, signalPercent: null, rssiDbm: null, available: false };
  try { return parseNetshInterfaces(await run('netsh', ['wlan', 'show', 'interfaces'], 12000)); }
  catch { return parseNetshInterfaces(''); }
}

export async function getNearbyNetworks(): Promise<NearbyAp[]> {
  if (!isWin) return [];
  try { return parseNetshNetworks(await run('netsh', ['wlan', 'show', 'networks', 'mode=bssid'], 25000)); }
  catch { return []; }
}

export interface LocalInterface { name: string; ipv4: string | null; netmask: string | null; mac: string | null; internal: boolean; }
export function getLocalInterfaces(): LocalInterface[] {
  const out: LocalInterface[] = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    if (!addrs) continue;
    const v4 = addrs.find(a => a.family === 'IPv4' && !a.internal);
    const any = addrs[0];
    out.push({
      name, ipv4: v4?.address ?? null, netmask: v4?.netmask ?? null,
      mac: v4?.mac && v4.mac !== '00:00:00:00:00:00' ? v4.mac.toLowerCase() : any?.mac?.toLowerCase() ?? null,
      internal: !!v4?.internal,
    });
  }
  return out;
}

export function pickPrimaryInterface(preferred?: string): LocalInterface | null {
  const ifaces = getLocalInterfaces().filter(i => i.ipv4 && !i.internal && !/loopback|vmware|virtualbox|hyper-v|docker|wsl/i.test(i.name));
  if (preferred) { const p = ifaces.find(i => i.name === preferred); if (p) return p; }
  return ifaces[0] ?? getLocalInterfaces().find(i => i.ipv4) ?? null;
}

export async function getGateway(preferredIfaceIp?: string): Promise<string | null> {
  if (!isWin) return null;
  try {
    const out = await run('route', ['print', '-4'], 10000);
    const lines = out.split(/\r?\n/).filter(l => l.includes('0.0.0.0'));
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (preferredIfaceIp && parts[3] === preferredIfaceIp && /^\d/.test(parts[2] || '')) return parts[2];
    }
    return parseDefaultGateway(out);
  } catch { return null; }
}

export async function pingHost(target: string, count = 4, timeoutMs = 1200): Promise<PingResult> {
  if (!target) return parsePing('', target);
  try {
    const out = isWin
      ? await run('ping', ['-n', String(count), '-w', String(timeoutMs), target], timeoutMs * count + 4000)
      : await run('ping', ['-c', String(count), '-W', String(Math.ceil(timeoutMs / 1000)), target], timeoutMs * count + 4000);
    return parsePing(out, target);
  } catch (e: any) {
    // ping exits non-zero on total loss but still prints stats
    const out = e?.stdout ?? '';
    if (out) return parsePing(out, target);
    return { target, reachable: false, sent: count, received: 0, packetLossPercent: 100, latenciesMs: [], minMs: null, maxMs: null, avgMs: null, jitterMs: null };
  }
}

export async function getArpTable(): Promise<ArpEntry[]> {
  try { return parseArp(await run(isWin ? 'arp' : 'arp', isWin ? ['-a'] : ['-a'], 10000)); }
  catch { return []; }
}

export async function reverseDns(ip: string, timeoutMs = 600): Promise<string | null> {
  try {
    const res = await Promise.race([
      reverse(ip),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs)),
    ]) as string[];
    const h = res?.[0];
    return h ? h.replace(/\.$/, '') : null;
  } catch { return null; }
}

export interface DiscoveredHost { ip: string; mac: string | null; vendor: string | null; hostname: string | null; }

/**
 * Authorized-subnet discovery only: ICMP sweep of the local interface's own subnet
 * (bounded concurrency), merged with the ARP cache. Never scans beyond that subnet.
 */
export async function sweepSubnet(iface: LocalInterface, onProgress?: (done: number, total: number) => void): Promise<DiscoveredHost[]> {
  if (!iface.ipv4 || !iface.netmask) return [];
  const hosts = subnetHosts(iface.ipv4, iface.netmask).filter(h => h !== iface.ipv4);
  const live = new Set<string>();
  let idx = 0, done = 0;
  const CONCURRENCY = 24;
  async function worker() {
    while (idx < hosts.length) {
      const host = hosts[idx++];
      const r = await pingHost(host, 1, 450);
      if (r.reachable) live.add(host);
      done++; onProgress?.(done, hosts.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, hosts.length) }, worker));
  // ARP cache reveals MACs (incl. hosts that answered the sweep)
  const arp = await getArpTable();
  const byIp = new Map<string, ArpEntry>();
  for (const e of arp) byIp.set(e.ip, e);
  const ips = new Set<string>([...live, ...byIp.keys()].filter(ip => hosts.includes(ip) || byIp.has(ip)));
  // Only retain IPs inside our subnet
  const subnetSet = new Set(hosts);
  const dnsLookups = [...ips].filter(ip => subnetSet.has(ip)).slice(0, 300);
  const results = await Promise.all(dnsLookups.map(async ip => {
    const mac = byIp.get(ip)?.mac ?? null;
    return { ip, mac, vendor: mac ? vendorForMac(mac) : null, hostname: await reverseDns(ip) } as DiscoveredHost;
  }));
  return results.sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }));
}

export async function dnsResolutionTest(hostname = 'example.com'): Promise<{ hostname: string; ok: boolean; addresses: string[]; ms: number | null }> {
  const start = Date.now();
  try {
    const { lookup } = await import('node:dns/promises');
    const res = await lookup(hostname, { all: true });
    return { hostname, ok: true, addresses: res.map(r => r.address), ms: Date.now() - start };
  } catch { return { hostname, ok: false, addresses: [], ms: null }; }
}
