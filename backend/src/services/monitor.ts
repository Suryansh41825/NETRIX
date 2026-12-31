import type { NetrixDb } from '../db.js';
import { getWifi, getArpTable, pingHost, pickPrimaryInterface, getGateway, sweepSubnet, dnsResolutionTest, type DiscoveredHost } from '../net/windows.js';
import { computeHealthScore, vendorForMac, type PingResult, type WifiInfo } from '../net/parsers.js';

export interface Snapshot {
  ts: number;
  wifi: WifiInfo;
  gateway: string | null;
  gatewayPing: PingResult | null;
  externalPing: PingResult | null;
  internet: boolean;
  dns: { ok: boolean; ms: number | null } | null;
  localIp: string | null; interfaceName: string | null; localMac: string | null;
  health: ReturnType<typeof computeHealthScore>;
  uptimeSince: number;
}

export type Listener = (event: string, payload: unknown) => void;

export class Monitor {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private scanning = false;
  private listeners = new Set<Listener>();
  current: Snapshot | null = null;
  discovered: DiscoveredHost[] = [];
  scanProgress: { done: number; total: number; active: boolean } = { done: 0, total: 0, active: false };
  lastScanAt: number | null = null;
  private startedAt = Date.now();
  private externalHost = process.env.NETRIX_EXTERNAL_HOST || '8.8.8.8';

  constructor(private db: NetrixDb) {}

  subscribe(fn: Listener) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit(event: string, payload: unknown) { for (const fn of this.listeners) { try { fn(event, payload); } catch { /* listener gone */ } } }

  async tick(): Promise<Snapshot> {
    const settings = this.db.getSettings();
    const iface = pickPrimaryInterface(settings.interfaceName || undefined);
    const gateway = iface?.ipv4 ? await getGateway(iface.ipv4) : await getGateway();
    const [wifi, gwPing, extPing] = await Promise.all([
      getWifi(),
      gateway ? pingHost(gateway, 4) : Promise.resolve(null),
      pingHost(this.externalHost, 4),
    ]);
    const health = computeHealthScore({
      rssiDbm: wifi.rssiDbm, signalPercent: wifi.signalPercent,
      gatewayAvgMs: gwPing?.avgMs ?? null, gatewayLoss: gwPing?.packetLossPercent ?? null,
      externalAvgMs: extPing?.avgMs ?? null, externalLoss: extPing?.packetLossPercent ?? null,
      jitterMs: extPing?.jitterMs ?? gwPing?.jitterMs ?? null,
    });
    const internet = !!extPing?.reachable;
    const snap: Snapshot = {
      ts: Date.now(), wifi, gateway,
      gatewayPing: gwPing, externalPing: extPing, internet, dns: null,
      localIp: iface?.ipv4 ?? null, interfaceName: iface?.name ?? null, localMac: iface?.mac ?? null,
      health, uptimeSince: this.startedAt,
    };
    if (internet) {
      const dns = await dnsResolutionTest('example.com');
      snap.dns = { ok: dns.ok, ms: dns.ms };
    }
    this.current = snap;
    this.db.insertSample({
      ts: snap.ts, ssid: wifi.ssid, bssid: wifi.bssid, rssi_dbm: wifi.rssiDbm, signal_pct: wifi.signalPercent,
      channel: wifi.channel, band: wifi.band, rx_mbps: wifi.receiveMbps, tx_mbps: wifi.transmitMbps,
      gw_avg: gwPing?.avgMs ?? null, gw_loss: gwPing?.packetLossPercent ?? null, gw_jitter: gwPing?.jitterMs ?? null,
      ext_avg: extPing?.avgMs ?? null, ext_loss: extPing?.packetLossPercent ?? null, ext_jitter: extPing?.jitterMs ?? null,
      internet, health: health.score,
    });
    this.evaluateAlerts(snap, settings);
    this.emit('snapshot', snap);
    return snap;
  }

  private alert(severity: string, kind: string, title: string, detail: string, key: string) {
    const s = this.db.getSettings();
    if (!s.notifications && severity !== 'critical') { /* still recorded, banner suppressed in UI by pref */ }
    const id = this.db.addAlert({ severity, kind, title, detail, dedup_key: key });
    if (id !== null) this.emit('alert', { id, ts: Date.now(), severity, kind, title, detail });
  }

  private evaluateAlerts(snap: Snapshot, s = this.db.getSettings()) {
    const w = snap.wifi;
    if (!w.available) this.alert('critical', 'wifi_disconnect', 'Wi-Fi disconnected', 'The wireless adapter reports no active connection.', 'wifi_down');
    else if (w.rssiDbm !== null && w.rssiDbm < s.weakSignalDbm)
      this.alert('warning', 'weak_signal', 'Weak Wi-Fi signal', `RSSI is ${w.rssiDbm} dBm (threshold ${s.weakSignalDbm} dBm) on ${w.ssid ?? 'current network'}.`, 'weak_signal');
    if (snap.externalPing && snap.externalPing.avgMs !== null && snap.externalPing.avgMs > s.highLatencyMs)
      this.alert('warning', 'high_latency', 'High internet latency', `Average latency to ${this.externalHost} is ${snap.externalPing.avgMs} ms (threshold ${s.highLatencyMs} ms).`, 'high_latency');
    if (snap.externalPing && snap.externalPing.packetLossPercent > s.packetLossPct)
      this.alert('warning', 'packet_loss', 'Packet loss detected', `${snap.externalPing.packetLossPercent}% loss to ${this.externalHost} (threshold ${s.packetLossPct}%).`, 'packet_loss');
    if (!snap.internet) {
      this.db.startOutage('internet', 'External ping unreachable');
      this.alert('critical', 'internet_outage', 'Internet outage', `No replies from ${this.externalHost}. Gateway ${snap.gateway ?? 'unknown'} ${snap.gatewayPing?.reachable ? 'is reachable — issue is upstream of the router.' : 'is also unreachable.'}`, 'internet_outage');
    } else {
      this.db.endOutages('internet');
      if (snap.externalPing && snap.externalPing.packetLossPercent > 0 && (snap.externalPing.jitterMs ?? 0) > 30)
        this.alert('warning', 'instability', 'Network instability', `Jitter of ${snap.externalPing.jitterMs} ms with packet loss suggests an unstable link.`, 'instability');
    }
    if (snap.gateway && snap.gatewayPing && !snap.gatewayPing.reachable) {
      this.db.startOutage('gateway', `Gateway ${snap.gateway} unreachable`);
      this.alert('critical', 'gateway_down', 'Gateway unreachable', `Router/gateway ${snap.gateway} did not reply to ping.`, 'gateway_down');
    } else this.db.endOutages('gateway');
  }

  async scanDevices(): Promise<{ hosts: DiscoveredHost[]; newIps: string[] }> {
    if (this.scanning) return { hosts: this.discovered, newIps: [] };
    this.scanning = true;
    this.scanProgress = { done: 0, total: 0, active: true };
    try {
      const settings = this.db.getSettings();
      const iface = pickPrimaryInterface(settings.interfaceName || undefined);
      const gateway = iface?.ipv4 ? await getGateway(iface.ipv4) : await getGateway();
      let hosts: DiscoveredHost[] = [];
      if (iface?.ipv4 && iface.netmask) {
        hosts = await sweepSubnet(iface, (done, total) => {
          this.scanProgress = { done, total, active: true };
          this.emit('scan-progress', this.scanProgress);
        });
      } else {
        // Fallback: ARP cache only, clearly labelled as such by caller via reachable flags
        const arp = await getArpTable();
        hosts = arp.map(e => ({ ip: e.ip, mac: e.mac, vendor: vendorForMac(e.mac), hostname: null }));
      }
      const now = Date.now();
      const newIps: string[] = [];
      for (const h of hosts) {
        const isGateway = gateway === h.ip ? 1 : 0;
        const isLocal = iface?.ipv4 === h.ip ? 1 : 0;
        const localBssidMac = this.current?.wifi.bssid?.toLowerCase();
        const { isNew } = this.db.upsertDevice({ ip: h.ip, mac: h.mac, hostname: h.hostname, vendor: h.vendor, is_local: isLocal, is_gateway: isGateway }, now);
        if (isNew && !isLocal && !isGateway) {
          newIps.push(h.ip);
          this.alert('info', 'new_device', 'New device detected', `${h.ip} (${h.vendor ?? h.mac ?? 'unknown vendor'}) appeared on your network.`, `new_device_${h.ip}`);
        }
        void localBssidMac;
      }
      // Ensure gateway + self are present even if sweep missed them
      if (gateway) this.db.upsertDevice({ ip: gateway, mac: hosts.find(h => h.ip === gateway)?.mac ?? (await getArpTable()).find(e => e.ip === gateway)?.mac ?? null, hostname: null, vendor: hosts.find(h => h.ip === gateway)?.vendor ?? null, is_gateway: 1 }, now);
      if (iface?.ipv4) this.db.upsertDevice({ ip: iface.ipv4, mac: iface.mac, hostname: null, vendor: iface.mac ? vendorForMac(iface.mac) : null, is_local: 1 }, now);
      this.db.markUnreachableExcept([...hosts.map(h => h.ip), ...(gateway ? [gateway] : []), ...(iface?.ipv4 ? [iface.ipv4] : [])], now);
      this.discovered = hosts;
      this.lastScanAt = now;
      this.emit('devices', { hosts, at: now });
      return { hosts, newIps };
    } finally {
      this.scanning = false;
      this.scanProgress = { done: 0, total: 0, active: false };
      this.emit('scan-progress', this.scanProgress);
    }
  }

  start() {
    if (this.timer) return;
    const loop = async () => {
      if (this.running) return;
      this.running = true;
      try { await this.tick(); } catch (e) { console.error('[monitor] tick failed', e); }
      finally { this.running = false; }
    };
    void loop();
    if (this.db.getSettings().autoDiscovery) setTimeout(() => { void this.scanDevices().catch(e => console.error('[scan]', e)); }, 4000);
    const schedule = () => {
      this.timer = setTimeout(async () => { await loop(); schedule(); }, Math.max(2, this.db.getSettings().intervalSec) * 1000);
    };
    schedule();
    // Periodic re-discovery every 5 minutes
    setInterval(() => { if (this.db.getSettings().autoDiscovery) void this.scanDevices().catch(() => {}); }, 5 * 60 * 1000);
  }
  restartTimer() { /* next scheduled tick reads fresh settings */ }
  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; }
  isScanning() { return this.scanning; }
}
