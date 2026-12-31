import { useEffect, useMemo, useState } from 'react';
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend, Cell } from 'recharts';
import { motion } from 'framer-motion';
import { Gauge, ShieldCheck, Download, FileDown, FileText, RefreshCw, Bot, Send, AlertTriangle, CheckCircle2, Info, Bell } from 'lucide-react';
import { api, fmtClock, fmtTime, UNAVAILABLE, type SampleRow, type Settings as SettingsT, type Snapshot as Snap, type SpeedRow } from '../lib';
import { Badge, Card, Empty, Stat, V, severityColor } from '../components/ui';
import { fmtDuration } from './pages1';

const axisStyle = { fontSize: 11, fill: '#8ea3c0' };
const gridStroke = 'rgba(56,189,248,0.09)';
const tipStyle = { background: '#0b1526', border: '1px solid rgba(56,189,248,.3)', borderRadius: 10, fontSize: 12 };

function useHistory(limit = 720) {
  const [rows, setRows] = useState<SampleRow[]>([]);
  useEffect(() => {
    const load = () => api.history(limit).then(setRows).catch(() => {});
    load(); const t = setInterval(load, 15000); return () => clearInterval(t);
  }, []);
  return rows;
}

/* ---------------- Wi-Fi Analytics ---------------- */
export function WifiPage({ snap }: { snap: Snap | null }) {
  const rows = useHistory(720);
  const [channels, setChannels] = useState<{ networks: any[]; note?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const loadChannels = () => { setLoading(true); api.channels().then(setChannels).catch(() => setChannels({ networks: [], note: 'Scan failed (Unavailable).' })).finally(() => setLoading(false)); };
  useEffect(() => { loadChannels(); }, []);
  const stats = useMemo(() => {
    const rssi = rows.map(r => r.rssi_dbm).filter((x): x is number => x !== null);
    if (!rssi.length) return null;
    const avg = rssi.reduce((a, b) => a + b, 0) / rssi.length;
    const variance = rssi.reduce((a, b) => a + (b - avg) ** 2, 0) / rssi.length;
    return { avg: Math.round(avg * 10) / 10, min: Math.min(...rssi), max: Math.max(...rssi), sd: Math.round(Math.sqrt(variance) * 10) / 10, count: rssi.length };
  }, [rows]);
  const byChannel = useMemo(() => {
    const m = new Map<number, number>();
    for (const n of channels?.networks ?? []) if (n.channel) m.set(n.channel, (m.get(n.channel) || 0) + 1);
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([ch, count]) => ({ channel: `ch ${ch}`, count, current: ch === snap?.wifi.channel }));
  }, [channels, snap?.wifi.channel]);
  const ssids = useMemo(() => [...new Set(rows.map(r => r.ssid).filter(Boolean))], [rows]);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Stat label="Current RSSI" value={<V v={snap?.wifi.rssiDbm} suffix=" dBm" />} />
        <Stat label="Average RSSI" value={<V v={stats?.avg} suffix=" dBm" />} sub={stats ? `${stats.count} samples` : undefined} />
        <Stat label="Fluctuation (σ)" value={<V v={stats?.sd} suffix=" dB" />} sub="std. deviation — stability indicator" />
        <Stat label="Range" value={stats ? `${stats.min} … ${stats.max}` : UNAVAILABLE} />
        <Stat label="Channel / Band" value={snap?.wifi.channel !== null && snap?.wifi.channel !== undefined ? `${snap.wifi.channel}` : UNAVAILABLE} sub={snap?.wifi.band ?? UNAVAILABLE} />
        <Stat label="Standard" value={snap?.wifi.radioType ?? UNAVAILABLE} sub={snap?.wifi.authentication ?? undefined} />
      </div>

      <Card title="Signal Strength Over Time">
        {rows.length ? (
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={rows.map(r => ({ t: fmtClock(r.ts), RSSI: r.rssi_dbm }))} margin={{ top: 5, right: 12, left: -18 }}>
              <CartesianGrid stroke={gridStroke} /> <XAxis dataKey="t" tick={axisStyle} interval={Math.max(0, Math.floor(rows.length / 10))} />
              <YAxis tick={axisStyle} domain={[-95, -30]} unit=" dB" /> <Tooltip contentStyle={tipStyle} />
              <Line type="monotone" dataKey="RSSI" stroke="#22d3ee" dot={false} connectNulls strokeWidth={1.8} />
            </LineChart>
          </ResponsiveContainer>
        ) : <Empty text="Collecting signal samples…" />}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Channel Distribution — Nearby Access Points" right={<button className="btn btn-ghost !py-1.5" onClick={loadChannels} disabled={loading}><RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Rescan</button>}>
          {byChannel.length ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={byChannel} margin={{ top: 5, right: 12, left: -22 }}>
                <CartesianGrid stroke={gridStroke} /> <XAxis dataKey="channel" tick={axisStyle} /> <YAxis tick={axisStyle} allowDecimals={false} />
                <Tooltip contentStyle={tipStyle} />
                <Bar dataKey="count" name="APs on channel">{byChannel.map((d, i) => <Cell key={i} fill={d.current ? '#f59e0b' : '#0ea5e9'} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty text={channels?.note || 'No nearby networks returned by the adapter (Unavailable).'} />}
          <p className="text-xs mt-2" style={{ color: 'var(--muted)' }}>Actual <span className="font-mono">netsh wlan show networks</span> scan results. The amber bar is your current channel. AP counts per channel indicate co-channel use — NETRIX does not claim measured interference from overlap alone.</p>
          {!!channels?.networks?.length && (
            <div className="overflow-auto max-h-[200px] mt-3"><table><thead><tr><th>SSID</th><th>BSSID</th><th>Signal</th><th>Channel</th><th>Band</th></tr></thead>
              <tbody>{channels.networks.slice(0, 30).map((n: any, i: number) => <tr key={i} className={n.bssid?.toLowerCase() === snap?.wifi.bssid?.toLowerCase() ? 'text-amber-300' : ''}><td>{n.ssid ?? '(hidden)'}</td><td className="font-mono text-xs">{n.bssid}</td><td>{n.signalPercent !== null && n.signalPercent !== undefined ? `${n.signalPercent}%` : UNAVAILABLE}</td><td>{n.channel ?? UNAVAILABLE}</td><td>{n.band ?? UNAVAILABLE}</td></tr>)}</tbody></table></div>
          )}
        </Card>

        <Card title="Saved Network Comparison (from NETRIX history)">
          {ssids.length ? (
            <div className="overflow-auto"><table><thead><tr><th>SSID</th><th>Samples</th><th>Avg RSSI</th><th>Last seen</th></tr></thead>
              <tbody>{ssids.map(ssid => {
                const mine = rows.filter(r => r.ssid === ssid);
                const v = mine.map(r => r.rssi_dbm).filter((x): x is number => x !== null);
                return <tr key={ssid as string}><td>{ssid}{ssid === snap?.wifi.ssid ? ' ● current' : ''}</td><td>{mine.length}</td><td>{v.length ? `${Math.round(v.reduce((a, b) => a + b, 0) / v.length)} dBm` : UNAVAILABLE}</td><td className="text-xs">{fmtTime(mine[mine.length - 1].ts)}</td></tr>;
              })}</tbody></table></div>
          ) : <Empty text="No historical SSIDs recorded yet." />}
          <p className="text-xs mt-3" style={{ color: 'var(--muted)' }}>Weak-signal episodes (&lt; −70 dBm) are also flagged by the alert engine and stored in Alerts history.</p>
        </Card>
      </div>
    </div>
  );
}

/* ---------------- Speed Test ---------------- */
export function SpeedPage() {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<SpeedRow[]>([]);
  const load = () => api.speedTests().then(setHistory).catch(() => {});
  useEffect(() => { load(); }, []);
  const run = async () => {
    setRunning(true); setError(''); setResult(null);
    try { const r = await api.speedTest(); setResult(r); load(); }
    catch (e: any) { setError(e.message); }
    finally { setRunning(false); }
  };
  return (
    <div className="space-y-4">
      <Card title="Internet Speed Test">
        <div className="flex flex-col md:flex-row gap-6 items-center">
          <button onClick={run} disabled={running} className="btn !rounded-full !w-40 !h-40 !text-base flex-col !gap-1 shrink-0" style={{ background: running ? 'linear-gradient(135deg,#155e75,#0e7490)' : 'conic-gradient(from 210deg,#0369a1,#0891b2,#22d3ee,#0369a1)' }}>
            <Gauge size={26} /> {running ? 'Testing…' : 'Start Test'}
          </button>
          <div className="flex-1 w-full space-y-3">
            {running && <motion.p animate={{ opacity: [0.5, 1, 0.5] }} transition={{ repeat: Infinity, duration: 1.2 }} className="text-cyan-300 text-sm">Measuring latency, then 10 MB download and 5 MB upload against a Cloudflare edge server…</motion.p>}
            {error && <p className="text-red-400 text-sm">{error} — the test server may be unreachable; no values were fabricated.</p>}
            {result ? (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 w-full">
                <Stat label="Download" value={`${result.downloadMbps ?? UNAVAILABLE} Mbps`} tone="#22d3ee" />
                <Stat label="Upload" value={`${result.uploadMbps ?? UNAVAILABLE} Mbps`} tone="#38bdf8" />
                <Stat label="Latency" value={result.latencyMs !== null && result.latencyMs !== undefined ? `${result.latencyMs} ms` : UNAVAILABLE} />
                <Stat label="Jitter" value={result.jitterMs !== null && result.jitterMs !== undefined ? `${result.jitterMs} ms` : UNAVAILABLE} />
              </div>
            ) : <p className="text-sm" style={{ color: 'var(--muted)' }}>Real transfer measurement to <span className="font-mono">speed.cloudflare.com</span> (10 MB down / 5 MB up). Results depend on CDN routing, server load and your ISP plan; identical repeat tests will vary.</p>}
            {result?.note && <p className="text-xs" style={{ color: 'var(--muted)' }}>{result.note}</p>}
          </div>
        </div>
      </Card>
      <Card title="History & Comparisons">
        {history.length ? (
          <div className="overflow-auto"><table><thead><tr><th>When</th><th>Download</th><th>Upload</th><th>Latency</th><th>Jitter</th><th>Δ vs previous</th></tr></thead>
            <tbody>{history.map((h, i) => {
              const prev = history[i + 1];
              const delta = prev && h.download_mbps !== null && prev.download_mbps !== null ? Math.round(((h.download_mbps - prev.download_mbps) / prev.download_mbps) * 100) : null;
              return <tr key={h.id}><td className="text-xs">{fmtTime(h.ts)}</td><td className="font-semibold">{h.download_mbps ?? UNAVAILABLE} Mbps</td><td>{h.upload_mbps ?? UNAVAILABLE}</td><td>{h.latency_ms ?? UNAVAILABLE} ms</td><td>{h.jitter_ms ?? UNAVAILABLE} ms</td><td>{delta === null ? '—' : <span style={{ color: delta >= 0 ? '#34d399' : '#f87171' }}>{delta > 0 ? '+' : ''}{delta}%</span>}</td></tr>;
            })}</tbody></table></div>
        ) : <Empty text="No completed speed tests yet." />}
      </Card>
    </div>
  );
}

/* ---------------- Security ---------------- */
export function SecurityPage() {
  const [data, setData] = useState<{ findings: any[]; generatedAt: number; scope: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const load = () => { setLoading(true); api.security().then(setData).catch(() => {}).finally(() => setLoading(false)); };
  useEffect(() => { load(); }, []);
  const icon = (s: string) => s === 'critical' || s === 'warning' ? <AlertTriangle size={18} style={{ color: severityColor(s) }} /> : s === 'ok' ? <CheckCircle2 size={18} className="text-emerald-400" /> : <Info size={18} className="text-sky-400" />;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <button className="btn" onClick={load} disabled={loading}><ShieldCheck size={15} /> {loading ? 'Auditing…' : 'Run Audit'}</button>
        {data && <span className="text-xs" style={{ color: 'var(--muted)' }}>Generated {fmtTime(data.generatedAt)}</span>}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {(data?.findings ?? []).map((f, i) => (
          <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
            <Card>
              <div className="flex gap-3">
                <div className="mt-0.5">{icon(f.severity)}</div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap"><h4 className="font-semibold text-sm">{f.title}</h4><Badge text={f.severity} color={severityColor(f.severity)} /></div>
                  <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>{f.detail}</p>
                  <p className="text-sm mt-2"><span className="text-cyan-300 font-semibold">Recommendation: </span>{f.recommendation}</p>
                </div>
              </div>
            </Card>
          </motion.div>
        ))}
        {!data && <Empty text="Run the audit to assess encryption, gateway and newly detected devices." />}
      </div>
      {data && <p className="text-xs card p-3" style={{ color: 'var(--muted)' }}><strong className="text-slate-300">Scope & limits:</strong> {data.scope}</p>}
    </div>
  );
}

/* ---------------- History / Reports ---------------- */
export function HistoryPage() {
  const [days, setDays] = useState(7);
  const [report, setReport] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [speeds, setSpeeds] = useState<SpeedRow[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  useEffect(() => {
    api.report(days).then(setReport).catch(() => {});
    api.history(2000).then(r => setRows(r.filter(x => x.ts >= Date.now() - days * 86400000))).catch(() => {});
    api.speedTests().then(setSpeeds).catch(() => {});
    api.alerts().then(a => setAlerts(a.filter((x: any) => x.ts >= Date.now() - days * 86400000))).catch(() => {});
  }, [days]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center">
        {[1, 7, 30].map(d => <button key={d} className={`btn ${days === d ? '' : 'btn-ghost'}`} onClick={() => setDays(d)}>{d === 1 ? 'Daily' : d === 7 ? 'Weekly' : 'Monthly'}</button>)}
        <span className="flex-1" />
        <a className="btn btn-ghost" href={api.report(days, 'csv')}><Download size={14} /> CSV export</a>
        <a className="btn btn-ghost" href={api.report(days, 'pdf')}><FileDown size={14} /> PDF export</a>
      </div>
      {report && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <Stat label="Samples" value={report.samples} />
          <Stat label="Avg RSSI" value={<V v={report.avgRssiDbm} suffix=" dBm" />} />
          <Stat label="Avg Latency" value={<V v={report.avgExternalLatencyMs} suffix=" ms" />} />
          <Stat label="Avg Packet Loss" value={<V v={report.avgPacketLossPct} suffix="%" />} />
          <Stat label="Outages" value={report.outages} tone={report.outages ? '#fbbf24' : undefined} />
          <Stat label="Alerts" value={report.alerts} />
        </div>
      )}
      <Card title={`Connectivity history — last ${days} day(s)`}>
        {rows.length ? (
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={rows.map(r => ({ t: fmtClock(r.ts), RSSI: r.rssi_dbm, Latency: r.ext_avg }))} margin={{ top: 5, right: 12, left: -12 }}>
              <CartesianGrid stroke={gridStroke} /> <XAxis dataKey="t" tick={axisStyle} interval={Math.max(0, Math.floor(rows.length / 10))} />
              <YAxis tick={axisStyle} /> <Tooltip contentStyle={tipStyle} /> <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="RSSI" stroke="#22d3ee" dot={false} connectNulls name="RSSI dBm" />
              <Line type="monotone" dataKey="Latency" stroke="#a78bfa" dot={false} connectNulls name="Internet latency ms" />
            </LineChart>
          </ResponsiveContainer>
        ) : <Empty text="No samples in this window yet (retention may have pruned older data)." />}
      </Card>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Speed Tests in window">
          {speeds.filter(s => s.ts >= Date.now() - days * 86400000).length ? (
            <div className="overflow-auto max-h-[280px]"><table><thead><tr><th>When</th><th>Down</th><th>Up</th><th>Ping</th></tr></thead>
              <tbody>{speeds.filter(s => s.ts >= Date.now() - days * 86400000).map(s => <tr key={s.id}><td className="text-xs">{fmtTime(s.ts)}</td><td>{s.download_mbps ?? UNAVAILABLE}</td><td>{s.upload_mbps ?? UNAVAILABLE}</td><td>{s.latency_ms ?? UNAVAILABLE} ms</td></tr>)}</tbody></table></div>
          ) : <Empty text="No speed tests in this window." />}
        </Card>
        <Card title="Alerts in window">
          {alerts.length ? (
            <div className="overflow-auto max-h-[280px]"><table><thead><tr><th>Time</th><th>Severity</th><th>Alert</th></tr></thead>
              <tbody>{alerts.map(a => <tr key={a.id}><td className="text-xs">{fmtTime(a.ts)}</td><td><Badge text={a.severity} color={severityColor(a.severity)} /></td><td>{a.title}</td></tr>)}</tbody></table></div>
          ) : <Empty text="No alerts in this window." />}
        </Card>
      </div>
      <p className="text-xs flex items-center gap-2" style={{ color: 'var(--muted)' }}><FileText size={13} /> All history persists in a local SQLite database and survives restarts. Retention is configurable in Settings.</p>
    </div>
  );
}

/* ---------------- Settings ---------------- */
export function SettingsPage() {
  const [s, setS] = useState<SettingsT | null>(null);
  const [ifaces, setIfaces] = useState<any[]>([]);
  const [saved, setSaved] = useState('');
  useEffect(() => { api.settings().then(setS).catch(() => {}); api.interfaces().then(d => setIfaces(d.interfaces)).catch(() => {}); }, []);
  if (!s) return <Empty text="Loading settings…" />;
  const set = (k: keyof SettingsT, v: any) => setS(prev => prev ? { ...prev, [k]: v } : prev);
  const save = async () => { try { const r = await api.saveSettings(s); setS(r); setSaved('Saved ✓ — monitoring interval and thresholds apply immediately.'); setTimeout(() => setSaved(''), 4000); } catch (e: any) { setSaved(e.message); } };
  return (
    <div className="space-y-4 max-w-3xl">
      <Card title="Monitoring">
        <Field label="Monitoring interval (seconds, 2–60)"><input type="number" min={2} max={60} value={s.intervalSec} onChange={e => set('intervalSec', Number(e.target.value))} className="w-full" /></Field>
        <Field label="Network interface"><select value={s.interfaceName} onChange={e => set('interfaceName', e.target.value)} className="w-full">
          <option value="">Auto-detect primary interface</option>
          {ifaces.filter(i => i.ipv4).map(i => <option key={i.name} value={i.name}>{i.name} — {i.ipv4}</option>)}
        </select></Field>
        <Toggle label="Automatic device discovery (every 5 minutes)" checked={s.autoDiscovery} onChange={v => set('autoDiscovery', v)} />
        <Toggle label="Notifications (alert banners)" checked={s.notifications} onChange={v => set('notifications', v)} />
      </Card>
      <Card title="Alert Thresholds">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Field label="Weak signal below (dBm)"><input type="number" value={s.weakSignalDbm} onChange={e => set('weakSignalDbm', Number(e.target.value))} className="w-full" /></Field>
          <Field label="High latency above (ms)"><input type="number" value={s.highLatencyMs} onChange={e => set('highLatencyMs', Number(e.target.value))} className="w-full" /></Field>
          <Field label="Packet loss above (%)"><input type="number" step="0.5" value={s.packetLossPct} onChange={e => set('packetLossPct', Number(e.target.value))} className="w-full" /></Field>
        </div>
      </Card>
      <Card title="Appearance & Data">
        <Field label="Theme"><select value={s.theme} onChange={e => set('theme', e.target.value)} className="w-full"><option value="dark">Dark (deep navy)</option><option value="light">Light</option></select></Field>
        <Field label="Data retention (days, 1–365)"><input type="number" min={1} max={365} value={s.retentionDays} onChange={e => set('retentionDays', Number(e.target.value))} className="w-full" /></Field>
        <p className="text-xs" style={{ color: 'var(--muted)' }}>Older samples, alerts and speed tests are pruned on save. Device records are kept while devices remain known.</p>
      </Card>
      <div className="flex items-center gap-3"><button className="btn" onClick={save}>Save settings</button>{saved && <span className="text-sm text-cyan-300">{saved}</span>}</div>
      <p className="text-xs" style={{ color: 'var(--muted)' }}>Startup-on-boot is an OS/Electron packaging concern (enable it from the installer); NETRIX itself stores no credentials and performs no remote scans.</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="mb-4"><label>{label}</label>{children}</div>;
}
function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between py-2">
      <span className="text-sm">{label}</span>
      <button onClick={() => onChange(!checked)} className="w-11 h-6 rounded-full relative transition" style={{ background: checked ? '#0891b2' : 'rgba(100,116,139,.4)' }}>
        <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all" style={{ left: checked ? 22 : 2 }} />
      </button>
    </div>
  );
}

/* ---------------- Assistant ---------------- */
export function AssistantPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [thread, setThread] = useState<{ role: string; text: string; basedOn?: string[] }[]>([
    { role: 'assistant', text: 'Hi — I analyse only measurements NETRIX has actually collected on this machine. Ask me why your internet is slow, whether the network is stable, which devices were detected, or what is causing high latency.' },
  ]);
  const ask = async (question: string) => {
    if (!question.trim()) return;
    setThread(t => [...t, { role: 'user', text: question }]); setQ(''); setBusy(true);
    try { const r = await api.assistant(question); setThread(t => [...t, { role: 'assistant', text: r.answer, basedOn: r.basedOn }]); }
    catch (e: any) { setThread(t => [...t, { role: 'assistant', text: `Unavailable: ${e.message}` }]); }
    finally { setBusy(false); }
  };
  if (!open) return null;
  return (
    <motion.div initial={{ x: 380, opacity: 0 }} animate={{ x: 0, opacity: 1 }} className="fixed right-0 top-0 h-full w-[min(400px,92vw)] z-50 flex flex-col shadow-2xl" style={{ background: 'var(--panel-solid)', borderLeft: '1px solid var(--border)' }}>
      <div className="flex items-center gap-2 p-4 border-b" style={{ borderColor: 'var(--border)' }}>
        <Bot className="text-cyan-400" size={20} />
        <div><div className="font-bold text-sm">NETRIX Diagnostic Assistant</div><div className="text-[11px]" style={{ color: 'var(--muted)' }}>Local rule-based analysis · no data leaves this device</div></div>
        <button className="btn btn-ghost ml-auto !px-2.5" onClick={onClose}>✕</button>
      </div>
      <div className="flex-1 overflow-auto p-4 space-y-3">
        {thread.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'text-right' : ''}>
            <div className="inline-block max-w-[92%] text-left text-sm rounded-2xl px-3.5 py-2.5 whitespace-pre-line"
              style={m.role === 'user' ? { background: 'linear-gradient(90deg,#0369a1,#0891b2)', color: '#fff' } : { background: 'rgba(56,189,248,.08)', border: '1px solid var(--border)' }}>
              {m.text}
              {m.basedOn && m.basedOn.length > 0 && <div className="text-[10px] mt-2 opacity-70">Based on: {m.basedOn.join(', ')}</div>}
            </div>
          </div>
        ))}
        {busy && <p className="text-xs text-cyan-300">Analysing collected measurements…</p>}
      </div>
      <div className="p-3 flex flex-wrap gap-1.5 border-t" style={{ borderColor: 'var(--border)' }}>
        {['Why is my Wi-Fi slow?', 'Is my network stable?', 'Which devices were recently detected?', 'What is causing high latency?', 'How can I improve my connection?'].map(s => (
          <button key={s} className="chip hover:border-cyan-400 cursor-pointer" onClick={() => ask(s)}>{s}</button>
        ))}
      </div>
      <div className="p-3 flex gap-2 border-t" style={{ borderColor: 'var(--border)' }}>
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && ask(q)} placeholder="Ask about your network…" className="flex-1" />
        <button className="btn" onClick={() => ask(q)} disabled={busy}><Send size={15} /></button>
      </div>
      <p className="px-3 pb-3 text-[10px] flex items-center gap-1" style={{ color: 'var(--muted)' }}><Bell size={11} /> The assistant never invents measurements — it reports “Unavailable” when data is missing.</p>
    </motion.div>
  );
}
