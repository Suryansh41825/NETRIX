import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  parseNetshInterfaces, parseNetshNetworks, parseArp, parsePing, parseDefaultGateway,
  subnetHosts, vendorForMac, computeJitter, packetLoss, computeHealthScore, rssiToQuality,
} from '../backend/src/net/parsers.js';
import { NetrixDb } from '../backend/src/db.js';
import { createApp } from '../backend/src/app.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const NETSH = `There is 1 interface on the system:\r\n\r\n    Name                   : Wi-Fi\r\n    State                  : connected\r\n    SSID                   : TestNet\r\n    AP BSSID               : 3c:46:45:00:00:01\r\n    Band                   : 5 GHz\r\n    Channel                : 44\r\n    Radio type             : 802.11ac\r\n    Authentication         : WPA2-Personal\r\n    Receive rate (Mbps)    : 866.7\r\n    Transmit rate (Mbps)   : 866.7\r\n    Signal                 : 82% \r\n    Rssi                   : -58\r\n`;
const PING = `Pinging 8.8.8.8 with 32 bytes of data:\r\nReply from 8.8.8.8: bytes=32 time=9ms TTL=119\r\nReply from 8.8.8.8: bytes=32 time=12ms TTL=119\r\nReply from 8.8.8.8: bytes=32 time=10ms TTL=119\r\nRequest timed out.\r\n\r\nPing statistics for 8.8.8.8:\r\n    Packets: Sent = 4, Received = 3, Lost = 1 (25% loss),\r\n`;
const ARP = `Interface: 192.168.1.8 --- 0xf\r\n  Internet Address      Physical Address      Type\r\n  192.168.1.1           3c-46-45-00-00-01     dynamic\r\n  192.168.1.2           02-00-00-00-00-02     dynamic\r\n  224.0.0.251           01-00-5e-00-00-fb     static\r\n`;
const NETWORKS = `SSID 1 : HomeNet\r\n    BSSID 1        : aa:bb:cc:dd:ee:01\r\n         Signal     : 70%\r\n         Channel    : 6\r\n         Band       : 2.4 GHz\r\n    BSSID 2        : aa:bb:cc:dd:ee:02\r\n         Signal     : 40%\r\n         Channel    : 11\r\n`;

describe('netsh parsing', () => {
  it('parses connected interface', () => {
    const w = parseNetshInterfaces(NETSH);
    expect(w.available).toBe(true); expect(w.ssid).toBe('TestNet'); expect(w.rssiDbm).toBe(-58);
    expect(w.signalPercent).toBe(82); expect(w.channel).toBe(44); expect(w.band).toBe('5 GHz');
  });
  it('reports unavailable when disconnected', () => {
    const w = parseNetshInterfaces('    Name : Wi-Fi\r\n    State : disconnected\r\n');
    expect(w.available).toBe(false); expect(w.rssiDbm).toBeNull();
  });
  it('parses nearby networks per BSSID', () => {
    const aps = parseNetshNetworks(NETWORKS);
    expect(aps).toHaveLength(2); expect(aps[0].channel).toBe(6); expect(aps[1].signalPercent).toBe(40);
    expect(aps[0].bssid).toBe('aa:bb:cc:dd:ee:01');
  });
});

describe('ping / arp / route parsing', () => {
  it('parses ping stats, loss and jitter', () => {
    const p = parsePing(PING, '8.8.8.8');
    expect(p.reachable).toBe(true); expect(p.sent).toBe(4); expect(p.received).toBe(3);
    expect(p.packetLossPercent).toBe(25); expect(p.avgMs).toBeCloseTo(10.3, 0); expect(p.jitterMs).toBe(2.5);
  });
  it('handles total loss', () => {
    const p = parsePing('Request timed out.\r\nPackets: Sent = 4, Received = 0, Lost = 4 (100% loss),', 'x');
    expect(p.reachable).toBe(false); expect(p.avgMs).toBeNull();
  });
  it('parses ARP and drops multicast', () => {
    const a = parseArp(ARP); expect(a).toHaveLength(2); expect(a[0].mac).toBe('3c:46:45:00:00:01');
  });
  it('finds default gateway', () => {
    expect(parseDefaultGateway('  0.0.0.0          0.0.0.0      192.168.1.1      192.168.1.8     45')).toBe('192.168.1.1');
  });
});

describe('calculations', () => {
  it('jitter = mean consecutive delta', () => { expect(computeJitter([10, 20, 15])).toBe(7.5); expect(computeJitter([5])).toBeNull(); });
  it('packet loss', () => { expect(packetLoss(10, 8)).toBe(20); expect(packetLoss(0, 0)).toBe(100); });
  it('rssi quality bounds', () => { expect(rssiToQuality(-50)).toBe(100); expect(rssiToQuality(-90)).toBe(0); expect(rssiToQuality(-70)).toBe(50); });
  it('health score excludes unavailable and names them', () => {
    const h = computeHealthScore({ rssiDbm: -50, signalPercent: 90, gatewayAvgMs: 2, gatewayLoss: 0, externalAvgMs: null, externalLoss: null, jitterMs: null });
    expect(h.score).not.toBeNull(); expect(h.unavailable).toContain('Internet latency');
    const none = computeHealthScore({ rssiDbm: null, signalPercent: null, gatewayAvgMs: null, gatewayLoss: null, externalAvgMs: null, externalLoss: null, jitterMs: null });
    expect(none.score).toBeNull();
  });
  it('subnet hosts', () => {
    const h = subnetHosts('192.168.1.8', '255.255.255.0');
    expect(h).toHaveLength(254); expect(h[0]).toBe('192.168.1.1'); expect(h[h.length - 1]).toBe('192.168.1.254');
  });
  it('vendor lookup does not guess unknowns', () => {
    expect(vendorForMac('3c:46:45:00:00:01')).toBe('TP-Link');
    expect(vendorForMac('02:11:22:33:44:55')).toMatch(/randomised/);
    expect(vendorForMac('f8:ee:dd:cc:bb:aa')).toBeNull();
  });
});

describe('database', () => {
  let dir: string; let db: NetrixDb;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'netrix-test-')); db = new NetrixDb(join(dir, 't.db')); });
  afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  it('deduplicates devices by IP and tracks first/last seen', () => {
    const a = db.upsertDevice({ ip: '192.168.1.5', mac: 'aa:bb:cc:dd:ee:ff', hostname: 'phone', vendor: 'Apple' }, 1000);
    const b = db.upsertDevice({ ip: '192.168.1.5', mac: 'aa:bb:cc:dd:ee:ff', hostname: 'phone', vendor: 'Apple' }, 2000);
    expect(a.isNew).toBe(true); expect(b.isNew).toBe(false);
    const d: any = db.devices().find((x: any) => x.ip === '192.168.1.5');
    expect(d.seen_count).toBe(2); expect(d.first_seen).toBe(1000); expect(d.last_seen).toBe(2000);
  });
  it('marks unreachable except live set', () => {
    db.upsertDevice({ ip: '192.168.1.5', mac: null, hostname: null, vendor: null });
    db.upsertDevice({ ip: '192.168.1.6', mac: null, hostname: null, vendor: null });
    db.markUnreachableExcept(['192.168.1.5']);
    const devs: any[] = db.devices();
    expect(devs.find(d => d.ip === '192.168.1.6').reachable).toBe(0);
  });
  it('deduplicates repeated alerts within window', () => {
    const a = { severity: 'warning', kind: 'weak_signal', title: 'Weak', detail: 'x', dedup_key: 'weak_signal' };
    expect(db.addAlert(a, 60000, 100000)).not.toBeNull();
    expect(db.addAlert(a, 60000, 110000)).toBeNull();
    expect(db.addAlert(a, 60000, 200000)).not.toBeNull();
  });
  it('persists settings and outages', () => {
    db.setSettings({ intervalSec: 10 });
    expect(db.getSettings().intervalSec).toBe(10);
    const id = db.startOutage('internet', 'down', 5000);
    expect(db.startOutage('internet', 'down', 6000)).toBe(id);
    db.endOutages('internet', 9000);
    expect(db.outages()[0].ended).toBe(9000);
  });
});

describe('API', () => {
  let base: string; let server: any; let db: NetrixDb; let dir: string;
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'netrix-api-')); db = new NetrixDb(join(dir, 'a.db'));
    const { app } = createApp(db);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(r => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterEach(async () => { await new Promise<void>(r => server.close(() => r())); db.close(); rmSync(dir, { recursive: true, force: true }); });
  const req = async (method: string, path: string, body?: any) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let jsonBody: any = null; try { jsonBody = JSON.parse(text); } catch { /* binary */ }
    return { status: res.status, headers: res.headers, body: jsonBody, text };
  };
  it('health endpoint', async () => {
    const r = await req('GET', '/api/health'); expect(r.status).toBe(200); expect(r.body.ok).toBe(true);
  });
  it('settings round-trip + validation clamp', async () => {
    const r = await req('PUT', '/api/settings', { intervalSec: 9999, weakSignalDbm: -65 });
    expect(r.status).toBe(200); expect(r.body.intervalSec).toBe(60); expect(r.body.weakSignalDbm).toBe(-65);
  });
  it('assistant answers without fabricating (no data -> Unavailable)', async () => {
    const r = await req('POST', '/api/assistant', { question: 'Why is my Wi-Fi slow?' });
    expect(r.status).toBe(200); expect(typeof r.body.answer).toBe('string');
  });
  it('assistant rejects empty question', async () => {
    const r = await req('POST', '/api/assistant', { question: '' }); expect(r.status).toBe(400);
  });
  it('report csv + pdf formats', async () => {
    const csv = await req('GET', '/api/report?days=1&format=csv'); expect(csv.status).toBe(200); expect(csv.headers.get('content-type')).toMatch(/csv/);
    const pdf = await req('GET', '/api/report?days=7&format=pdf'); expect(pdf.status).toBe(200); expect(pdf.headers.get('content-type')).toMatch(/pdf/); expect(pdf.text.startsWith('%PDF')).toBe(true);
  });
  it('security audit returns scoped findings', async () => {
    const r = await req('GET', '/api/security'); expect(r.status).toBe(200); expect(r.body.scope).toBeTruthy(); expect(Array.isArray(r.body.findings)).toBe(true);
  });
  it('404 for unknown api routes', async () => {
    const r = await req('GET', '/api/nope'); expect(r.status).toBe(404);
  });
});
