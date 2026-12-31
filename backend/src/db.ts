import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

// Loaded via createRequire: Vite (used by Vitest) does not yet know the `node:sqlite`
// builtin on Node 26 and would rewrite it to a bare `sqlite` specifier. The compiled
// backend runs this identically under plain Node.
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as any;

export interface Settings {
  intervalSec: number; retentionDays: number;
  weakSignalDbm: number; highLatencyMs: number; packetLossPct: number;
  interfaceName: string; theme: string; notifications: boolean; autoDiscovery: boolean;
}
export const DEFAULT_SETTINGS: Settings = {
  intervalSec: 5, retentionDays: 30, weakSignalDbm: -70, highLatencyMs: 150, packetLossPct: 5,
  interfaceName: '', theme: 'dark', notifications: true, autoDiscovery: true,
};

export class NetrixDb {
  db: any;
  constructor(path?: string) {
    const file = path ?? join(process.env.NETRIX_DATA_DIR || join(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'data'), 'netrix.db');
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode=WAL;');
    this.migrate();
  }
  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS samples (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL,
        ssid TEXT, bssid TEXT, rssi_dbm REAL, signal_pct REAL, channel INTEGER, band TEXT,
        rx_mbps REAL, tx_mbps REAL, gw_avg REAL, gw_loss REAL, gw_jitter REAL,
        ext_avg REAL, ext_loss REAL, ext_jitter REAL, internet INTEGER, health INTEGER
      );
      CREATE TABLE IF NOT EXISTS devices (
        ip TEXT PRIMARY KEY, mac TEXT, hostname TEXT, vendor TEXT,
        first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL,
        seen_count INTEGER NOT NULL DEFAULT 1, is_local INTEGER DEFAULT 0, is_gateway INTEGER DEFAULT 0, reachable INTEGER DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS device_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, ip TEXT, mac TEXT, kind TEXT, detail TEXT
      );
      CREATE TABLE IF NOT EXISTS speed_tests (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL,
        download_mbps REAL, upload_mbps REAL, latency_ms REAL, jitter_ms REAL, server TEXT, note TEXT
      );
      CREATE TABLE IF NOT EXISTS outages (
        id INTEGER PRIMARY KEY AUTOINCREMENT, started INTEGER NOT NULL, ended INTEGER, kind TEXT, detail TEXT
      );
      CREATE TABLE IF NOT EXISTS alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL,
        severity TEXT, kind TEXT, title TEXT, detail TEXT, dedup_key TEXT
      );
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
    `);
  }
  getSettings(): Settings {
    const row = this.db.prepare("SELECT v FROM kv WHERE k='settings'").get();
    if (!row) return { ...DEFAULT_SETTINGS };
    try { return { ...DEFAULT_SETTINGS, ...JSON.parse(row.v) }; } catch { return { ...DEFAULT_SETTINGS }; }
  }
  setSettings(s: Partial<Settings>) {
    const merged = { ...this.getSettings(), ...s };
    this.db.prepare("INSERT INTO kv(k,v) VALUES('settings',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(JSON.stringify(merged));
    return merged;
  }
  insertSample(s: any) {
    this.db.prepare(`INSERT INTO samples(ts,ssid,bssid,rssi_dbm,signal_pct,channel,band,rx_mbps,tx_mbps,gw_avg,gw_loss,gw_jitter,ext_avg,ext_loss,ext_jitter,internet,health)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(s.ts, s.ssid ?? null, s.bssid ?? null, s.rssi_dbm ?? null, s.signal_pct ?? null, s.channel ?? null, s.band ?? null,
        s.rx_mbps ?? null, s.tx_mbps ?? null, s.gw_avg ?? null, s.gw_loss ?? null, s.gw_jitter ?? null,
        s.ext_avg ?? null, s.ext_loss ?? null, s.ext_jitter ?? null, s.internet ? 1 : 0, s.health ?? null);
  }
  recentSamples(limit = 180) { return this.db.prepare('SELECT * FROM samples ORDER BY ts DESC LIMIT ?').all(limit).reverse(); }
  avgSignalSince(ts: number) {
    const r = this.db.prepare('SELECT AVG(rssi_dbm) a, AVG(signal_pct) s, COUNT(*) c FROM samples WHERE ts>=? AND rssi_dbm IS NOT NULL').get(ts);
    return r?.c ? { avgRssi: Math.round(r.a), avgSignal: Math.round(r.s), count: r.c } : null;
  }
  upsertDevice(d: { ip: string; mac: string | null; hostname: string | null; vendor: string | null; is_local?: number; is_gateway?: number }, now = Date.now()): { isNew: boolean } {
    const existing = this.db.prepare('SELECT * FROM devices WHERE ip=?').get(d.ip);
    if (!existing) {
      this.db.prepare(`INSERT INTO devices(ip,mac,hostname,vendor,first_seen,last_seen,seen_count,is_local,is_gateway,reachable) VALUES(?,?,?,?,?,?,1,?,?,1)`)
        .run(d.ip, d.mac, d.hostname, d.vendor, now, now, d.is_local ?? 0, d.is_gateway ?? 0);
      this.db.prepare('INSERT INTO device_events(ts,ip,mac,kind,detail) VALUES(?,?,?,?,?)').run(now, d.ip, d.mac, 'first_seen', 'Device detected for the first time');
      return { isNew: true };
    }
    this.db.prepare(`UPDATE devices SET mac=?, hostname=COALESCE(?,hostname), vendor=COALESCE(?,vendor), last_seen=?, seen_count=seen_count+1, is_local=?, is_gateway=?, reachable=1 WHERE ip=?`)
      .run(d.mac ?? existing.mac, d.hostname, d.vendor, now, d.is_local ?? existing.is_local ?? 0, d.is_gateway ?? existing.is_gateway ?? 0, d.ip);
    return { isNew: false };
  }
  markUnreachableExcept(liveIps: string[], now = Date.now()) {
    const rows = this.db.prepare('SELECT ip FROM devices WHERE reachable=1').all();
    const live = new Set(liveIps);
    for (const r of rows) if (!live.has(r.ip)) {
      this.db.prepare('UPDATE devices SET reachable=0 WHERE ip=?').run(r.ip);
      this.db.prepare('INSERT INTO device_events(ts,ip,kind,detail) VALUES(?,?,?,?)').run(now, r.ip, 'unreachable', 'No longer responding on the local subnet');
    }
  }
  devices() { return this.db.prepare('SELECT * FROM devices ORDER BY is_gateway DESC, is_local DESC, ip').all(); }
  deviceEvents(limit = 100) { return this.db.prepare('SELECT * FROM device_events ORDER BY ts DESC LIMIT ?').all(limit); }
  insertSpeedTest(t: any) {
    const r = this.db.prepare('INSERT INTO speed_tests(ts,download_mbps,upload_mbps,latency_ms,jitter_ms,server,note) VALUES(?,?,?,?,?,?,?)')
      .run(t.ts, t.download_mbps ?? null, t.upload_mbps ?? null, t.latency_ms ?? null, t.jitter_ms ?? null, t.server ?? null, t.note ?? null);
    return Number(r.lastInsertRowid);
  }
  speedTests(limit = 50) { return this.db.prepare('SELECT * FROM speed_tests ORDER BY ts DESC LIMIT ?').all(limit); }
  startOutage(kind: string, detail: string, now = Date.now()) {
    const open = this.db.prepare('SELECT id FROM outages WHERE ended IS NULL AND kind=?').get(kind);
    if (open) return Number(open.id);
    const r = this.db.prepare('INSERT INTO outages(started,kind,detail) VALUES(?,?,?)').run(now, kind, detail);
    return Number(r.lastInsertRowid);
  }
  endOutages(kind: string, now = Date.now()) {
    this.db.prepare('UPDATE outages SET ended=? WHERE ended IS NULL AND kind=?').run(now, kind);
  }
  outages(limit = 50) { return this.db.prepare('SELECT * FROM outages ORDER BY started DESC LIMIT ?').all(limit); }
  /** Deduplicated alert: returns null if same dedup_key fired within windowMs. */
  addAlert(a: { severity: string; kind: string; title: string; detail: string; dedup_key: string }, windowMs = 10 * 60 * 1000, now = Date.now()) {
    const recent = this.db.prepare('SELECT id FROM alerts WHERE dedup_key=? AND ts>?').get(a.dedup_key, now - windowMs);
    if (recent) return null;
    const r = this.db.prepare('INSERT INTO alerts(ts,severity,kind,title,detail,dedup_key) VALUES(?,?,?,?,?,?)')
      .run(now, a.severity, a.kind, a.title, a.detail, a.dedup_key);
    return Number(r.lastInsertRowid);
  }
  alerts(limit = 100) { return this.db.prepare('SELECT * FROM alerts ORDER BY ts DESC LIMIT ?').all(limit); }
  prune(retentionDays: number) {
    const cutoff = Date.now() - retentionDays * 86400 * 1000;
    for (const t of ['samples', 'speed_tests', 'alerts', 'device_events']) {
      try { this.db.prepare(`DELETE FROM ${t} WHERE ts < ?`).run(cutoff); } catch { /* outages uses started */ }
    }
    this.db.prepare('DELETE FROM outages WHERE started < ? AND ended IS NOT NULL').run(cutoff);
  }
  stats() {
    const c = (t: string) => this.db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
    return { samples: c('samples'), devices: c('devices'), speedTests: c('speed_tests'), outages: c('outages'), alerts: c('alerts') };
  }
  close() { this.db.close(); }
}
