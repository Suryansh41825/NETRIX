import express from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NetrixDb } from './db.js';
import { Monitor, type Snapshot } from './services/monitor.js';
import { getWifi, getNearbyNetworks, getLocalInterfaces, pickPrimaryInterface, pingHost } from './net/windows.js';
import { computeHealthScore } from './net/parsers.js';
import { runSpeedTest, type SpeedProgress } from './services/speedtest.js';
import { securityAudit } from './services/security.js';
import { answerQuestion } from './services/assistant.js';
import { textPdf } from './services/pdf.js';

export function createApp(db = new NetrixDb(process.env.NETRIX_DB_PATH || undefined)) {
  const app = express();
  const monitor = new Monitor(db);
  (app as any).monitor = monitor;
  (app as any).db = db;
  let speedRunning = false;
  let channelScanAt = 0;
  let channelCache: any[] = [];

  app.use(cors({ origin: ['http://127.0.0.1:25840', 'http://localhost:25840', 'http://127.0.0.1:5173', 'http://localhost:5173'] }));
  app.use(express.json({ limit: '64kb' }));

  const sendClients = new Set<any>();
  monitor.subscribe((event, payload) => {
    const msg = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of sendClients) { try { res.write(msg); } catch { /* closed */ } }
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true, product: 'NETRIX', ts: Date.now() }));

  app.get('/api/stream', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': connected\n\n');
    if (monitor.current) res.write(`event: snapshot\ndata: ${JSON.stringify(monitor.current)}\n\n`);
    sendClients.add(res);
    const hb = setInterval(() => { try { res.write(': hb\n\n'); } catch { /* */ } }, 20000);
    req.on('close', () => { clearInterval(hb); sendClients.delete(res); });
  });

  app.get('/api/snapshot', async (_req, res) => {
    if (monitor.current) return res.json(monitor.current);
    try { res.json(await monitor.tick()); } catch { res.status(503).json({ error: 'No measurement available from OS networking APIs' }); }
  });

  app.get('/api/wifi', async (_req, res) => res.json(await getWifi().catch(() => null)));
  app.get('/api/interfaces', (_req, res) => res.json({ interfaces: getLocalInterfaces(), primary: pickPrimaryInterface(db.getSettings().interfaceName || undefined) }));

  app.get('/api/health/history', (req, res) => {
    const limit = Math.min(2000, Math.max(1, Number(req.query.limit) || 360));
    res.json(db.recentSamples(limit));
  });

  app.post('/api/ping', async (req, res) => {
    const target = String(req.body?.target || '8.8.8.8');
    if (!/^[a-zA-Z0-9.\-:]+$/.test(target) || target.length > 253) return res.status(400).json({ error: 'Invalid target' });
    res.json(await pingHost(target, Math.min(10, Math.max(1, Number(req.body?.count) || 4))));
  });

  app.get('/api/devices', (_req, res) => res.json({ devices: db.devices(), events: db.deviceEvents(80), lastScanAt: monitor.lastScanAt, scanning: monitor.isScanning(), progress: monitor.scanProgress }));
  app.post('/api/devices/rescan', async (_req, res) => {
    const r = await monitor.scanDevices();
    res.json({ ok: true, count: r.hosts.length, newIps: r.newIps, at: monitor.lastScanAt });
  });
  app.get('/api/scan-status', (_req, res) => res.json({ scanning: monitor.isScanning(), progress: monitor.scanProgress, lastScanAt: monitor.lastScanAt }));

  app.get('/api/wifi/channels', async (_req, res) => {
    if (Date.now() - channelScanAt < 30000 && channelCache.length) return res.json({ networks: channelCache, cachedAt: channelScanAt });
    const networks = await getNearbyNetworks();
    channelCache = networks; channelScanAt = Date.now();
    res.json({ networks, cachedAt: channelScanAt, note: networks.length ? 'From netsh wlan scan (adapter-reported). Channel overlap indicates possible co-channel use, not measured interference.' : 'Unavailable — adapter/Windows returned no nearby networks (location permission or driver may block scans).' });
  });

  app.post('/api/speedtest', async (req, res) => {
    if (speedRunning) return res.status(409).json({ error: 'A speed test is already running' });
    speedRunning = true;
    const progress: SpeedProgress[] = [{ phase: 'latency' }];
    try {
      const result: any = await runSpeedTest(p => { progress[progress.length - 1] = p; });
      const id = db.insertSpeedTest({ ts: Date.now(), download_mbps: result.downloadMbps, upload_mbps: result.uploadMbps, latency_ms: result.latencyMs, jitter_ms: result.jitterMs, server: result.server, note: result.note });
      res.json({ id, ...result });
    } catch (e: any) {
      res.status(502).json({ error: `Speed test failed: ${e?.message || 'server unreachable'}`, progress });
    } finally { speedRunning = false; }
  });
  app.get('/api/speedtests', (_req, res) => res.json(db.speedTests(50)));

  app.get('/api/alerts', (req, res) => res.json(db.alerts(Math.min(500, Number(req.query.limit) || 100))));
  app.get('/api/outages', (_req, res) => res.json(db.outages(50)));

  app.get('/api/security', (_req, res) => res.json(securityAudit(monitor.current, db)));

  app.post('/api/assistant', (req, res) => {
    const question = String(req.body?.question || '').slice(0, 500);
    if (!question.trim()) return res.status(400).json({ error: 'Question is required' });
    res.json(answerQuestion(question, monitor.current, db));
  });

  app.get('/api/settings', (_req, res) => res.json(db.getSettings()));
  app.put('/api/settings', (req, res) => {
    const allowed = ['intervalSec', 'retentionDays', 'weakSignalDbm', 'highLatencyMs', 'packetLossPct', 'interfaceName', 'theme', 'notifications', 'autoDiscovery'];
    const patch: any = {};
    for (const k of allowed) if (k in req.body) patch[k] = req.body[k];
    if (patch.intervalSec !== undefined) patch.intervalSec = Math.min(60, Math.max(2, Number(patch.intervalSec) || 5));
    if (patch.retentionDays !== undefined) patch.retentionDays = Math.min(365, Math.max(1, Number(patch.retentionDays) || 30));
    const saved = db.setSettings(patch);
    db.prune(saved.retentionDays);
    monitor.restartTimer();
    res.json(saved);
  });

  app.get('/api/report', (req, res) => {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 1));
    const since = Date.now() - days * 86400 * 1000;
    const samples = db.recentSamples(5000).filter((s: any) => s.ts >= since);
    const agg = (key: string) => {
      const v = samples.map((s: any) => s[key]).filter((x: any) => x !== null && x !== undefined);
      return v.length ? Math.round((v.reduce((a: number, b: number) => a + b, 0) / v.length) * 10) / 10 : 'Unavailable';
    };
    const report = { days, generatedAt: new Date().toISOString(), samples: samples.length, avgRssiDbm: agg('rssi_dbm'), avgExternalLatencyMs: agg('ext_avg'), avgPacketLossPct: agg('ext_loss'), outages: db.outages(500).filter((o: any) => o.started >= since).length, alerts: db.alerts(500).filter((a: any) => a.ts >= since).length, devicesKnown: db.devices().length };
    if (req.query.format === 'csv') {
      const header = 'ts,iso,ssid,rssi_dbm,signal_pct,channel,band,gw_avg_ms,gw_loss_pct,ext_avg_ms,ext_loss_pct,ext_jitter_ms,internet,health\n';
      const rows = samples.map((s: any) => [s.ts, new Date(s.ts).toISOString(), `"${(s.ssid || '').replace(/"/g, '""')}"`, s.rssi_dbm ?? '', s.signal_pct ?? '', s.channel ?? '', s.band ?? '', s.gw_avg ?? '', s.gw_loss ?? '', s.ext_avg ?? '', s.ext_loss ?? '', s.ext_jitter ?? '', s.internet, s.health ?? ''].join(',')).join('\n');
      res.setHeader('Content-Type', 'text/csv').setHeader('Content-Disposition', `attachment; filename="netrix-report-${days}d.csv"`);
      return res.send(header + rows);
    }
    if (req.query.format === 'pdf') {
      const lines = [
        `Generated: ${report.generatedAt}  Window: ${days} day(s)  Samples: ${report.samples}`,
        `Average RSSI: ${report.avgRssiDbm} dBm`,
        `Average internet latency: ${report.avgExternalLatencyMs} ms`,
        `Average packet loss: ${report.avgPacketLossPct}%`,
        `Outages in window: ${report.outages}`,
        `Alerts in window: ${report.alerts}`,
        `Devices known: ${report.devicesKnown}`,
        '',
        'Note: All values are measurements recorded by NETRIX on this machine. Unavailable means the OS did not provide the value.',
      ];
      res.setHeader('Content-Type', 'application/pdf').setHeader('Content-Disposition', `attachment; filename="netrix-report-${days}d.pdf"`);
      return res.send(textPdf(`NETRIX ${days}-day network report`, lines));
    }
    res.json(report);
  });

  app.get('/api/stats', (_req, res) => res.json({ db: db.stats(), monitorStartedAt: (monitor.current as Snapshot | null)?.uptimeSince ?? null }));

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // Serve built frontend when packaged (Electron / production)
  const here = dirname(fileURLToPath(import.meta.url));
  const distCandidates = [join(here, '..', '..', 'frontend', 'dist'), join(here, '..', 'frontend', 'dist')];
  const dist = distCandidates.find(p => existsSync(join(p, 'index.html')));
  if (dist) {
    app.use(express.static(dist));
    app.get('*', (_req, res) => res.sendFile(join(dist, 'index.html')));
  }
  return { app, monitor, db };
}
