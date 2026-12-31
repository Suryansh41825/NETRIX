import { useEffect, useMemo, useRef, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';
import { motion } from 'framer-motion';
import { RefreshCw, Router, MonitorSmartphone, Smartphone, Laptop, Radio, Wifi, Globe, ShieldCheck, ArrowDown, ArrowUp, Timer, Activity } from 'lucide-react';
import { api, fmtClock, fmtTime, UNAVAILABLE, type DeviceRow, type SampleRow, type Snapshot as Snap } from '../lib';
import { Badge, Bar, Card, Empty, Gauge, Stat, V } from '../components/ui';

const axisStyle = { fontSize: 11, fill: '#8ea3c0' };
const gridStroke = 'rgba(56,189,248,0.09)';
const tipStyle = { background: '#0b1526', border: '1px solid rgba(56,189,248,.3)', borderRadius: 10, fontSize: 12 };

function useHistory(limit = 360) {
  const [rows, setRows] = useState<SampleRow[]>([]);
  const [err, setErr] = useState('');
  const load = () => api.history(limit).then(setRows).catch(e => setErr(e.message));
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, []);
  return { rows, err, reload: load };
}

/* ---------------- Overview ---------------- */
export function OverviewPage({ snap }: { snap: Snap | null }) {
  const { rows } = useHistory(120);
  const [speeds, setSpeeds] = useState<any[]>([]);
  const [devCount, setDevCount] = useState<number | null>(null);
  useEffect(() => {
    api.speedTests().then(setSpeeds).catch(() => {});
    api.devices().then(d => setDevCount(d.devices.filter((x: DeviceRow) => x.reachable).length)).catch(() => {});
  }, [snap?.ts]);
  if (!snap) return <Empty text="Waiting for the first real measurement from Windows networking APIs…" />;
  const w = snap.wifi;
  const lastSpeed = speeds[0];
  const gw = snap.gatewayPing, ext = snap.externalPing;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Stat label="Wi-Fi Signal" value={<V v={w.rssiDbm} suffix=" dBm" />} sub={w.signalPercent !== null ? `${w.signalPercent}% adapter-reported` : undefined} tone={w.rssiDbm !== null && w.rssiDbm < -70 ? '#fbbf24' : undefined} />
        <Stat label="Internet" value={snap.internet ? 'Online' : 'Offline'} sub={`gateway ${snap.gateway ?? UNAVAILABLE}`} tone={snap.internet ? '#34d399' : '#f87171'} />
        <Stat label="Ping (internet)" value={<V v={ext?.avgMs} suffix=" ms" />} sub={ext ? `min ${ext.minMs ?? UNAVAILABLE} · max ${ext.maxMs ?? UNAVAILABLE} ms` : undefined} />
        <Stat label="Jitter" value={<V v={ext?.jitterMs ?? gw?.jitterMs} suffix=" ms" />} sub={`packet loss ${ext ? `${ext.packetLossPercent}%` : UNAVAILABLE}`} />
        <Stat label="Link Speed" value={w.receiveMbps !== null ? <>{w.receiveMbps} <span className="text-sm">Mbps</span></> : UNAVAILABLE} sub={w.transmitMbps !== null ? `tx ${w.transmitMbps} Mbps` : undefined} />
        <Stat label="LAN Devices" value={devCount ?? UNAVAILABLE} sub="reachable at last scan" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Connection">
          <div className="space-y-2 text-sm">
            <Row k="Status" v={w.available ? <Badge text={w.state || 'connected'} color="#34d399" /> : <span style={{ color: 'var(--muted)' }}>{UNAVAILABLE} — not connected</span>} />
            <Row k="SSID" v={w.ssid ?? UNAVAILABLE} />
            <Row k="BSSID" v={w.bssid ?? UNAVAILABLE} mono />
            <Row k="Band / Channel" v={w.band || w.channel !== null ? `${w.band ?? UNAVAILABLE} · ch ${w.channel ?? UNAVAILABLE}` : UNAVAILABLE} />
            <Row k="Wi-Fi standard" v={w.radioType ?? UNAVAILABLE} />
            <Row k="Authentication" v={w.authentication ?? UNAVAILABLE} />
            <Row k="Receive / Transmit" v={w.receiveMbps !== null || w.transmitMbps !== null ? `${w.receiveMbps ?? UNAVAILABLE} / ${w.transmitMbps ?? UNAVAILABLE} Mbps` : UNAVAILABLE} />
            <Row k="Local IP" v={snap.localIp ?? UNAVAILABLE} mono />
            <Row k="Gateway" v={snap.gateway ?? UNAVAILABLE} mono />
            <Row k="DNS resolution" v={snap.dns ? (snap.dns.ok ? `OK (${snap.dns.ms} ms)` : 'Failed') : UNAVAILABLE} />
          </div>
          <div className="mt-4">
            <div className="flex justify-between text-xs mb-1" style={{ color: 'var(--muted)' }}><span>Signal quality</span><span>{w.rssiDbm !== null ? `${w.rssiDbm} dBm` : UNAVAILABLE}</span></div>
            <Bar value={w.rssiDbm} max={0} />
            <div className="flex justify-between text-[10px] mt-1" style={{ color: 'var(--muted)' }}><span>-90 weak</span><span>-70 fair</span><span>-50 excellent</span></div>
          </div>
        </Card>

        <Card title="Network Health Score">
          <Gauge score={snap.health.score} />
          <p className="text-xs mt-3 text-center" style={{ color: 'var(--muted)' }}>
            Weighted mean of available components (signal 25 · gateway latency 20 · internet latency 20 · packet loss 20 · jitter 15). Unavailable components are excluded and listed — never estimated.
          </p>
          <div className="mt-3 space-y-2">
            {snap.health.components.map(c => (
              <div key={c.name}>
                <div className="flex justify-between text-xs"><span>{c.name} <span style={{ color: 'var(--muted)' }}>({c.weight})</span></span><span>{c.score === null ? UNAVAILABLE : `${c.score} — ${c.detail}`}</span></div>
                <Bar value={c.score} color={c.score !== null && c.score < 55 ? '#f87171' : '#22d3ee'} />
              </div>
            ))}
          </div>
        </Card>

        <Card title="Latest Speed Test" right={lastSpeed ? <Badge text={fmtClock(lastSpeed.ts)} /> : undefined}>
          {lastSpeed ? (
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2"><ArrowDown size={16} className="text-cyan-400" /><span className="text-2xl font-bold">{lastSpeed.download_mbps ?? UNAVAILABLE}</span><span style={{ color: 'var(--muted)' }}>Mbps down</span></div>
              <div className="flex items-center gap-2"><ArrowUp size={16} className="text-sky-400" /><span className="text-2xl font-bold">{lastSpeed.upload_mbps ?? UNAVAILABLE}</span><span style={{ color: 'var(--muted)' }}>Mbps up</span></div>
              <Row k="Latency" v={lastSpeed.latency_ms !== null && lastSpeed.latency_ms !== undefined ? `${lastSpeed.latency_ms} ms` : UNAVAILABLE} />
              <Row k="Jitter" v={lastSpeed.jitter_ms !== null && lastSpeed.jitter_ms !== undefined ? `${lastSpeed.jitter_ms} ms` : UNAVAILABLE} />
              <Row k="Server" v={lastSpeed.server ?? UNAVAILABLE} />
              <p className="text-xs" style={{ color: 'var(--muted)' }}>{lastSpeed.note}</p>
            </div>
          ) : <Empty text="No speed test yet — run one from the Speed Test page." />}
          <div className="mt-4 pt-3 border-t space-y-2 text-sm" style={{ borderColor: 'var(--border)' }}>
            <Row k="Gateway ping" v={gw ? `${gw.avgMs ?? UNAVAILABLE} ms avg · ${gw.packetLossPercent}% loss` : UNAVAILABLE} />
            <Row k="Internet ping" v={ext ? `${ext.avgMs ?? UNAVAILABLE} ms avg · ${ext.packetLossPercent}% loss` : UNAVAILABLE} />
          </div>
        </Card>
      </div>

      <Card title="Signal & Latency — Recent History" right={<Badge text={`${rows.length} samples`} />}>
        {rows.length ? (
          <ResponsiveContainer width="100%" height={230}>
            <LineChart data={rows.map(r => ({ t: fmtClock(r.ts), rssi: r.rssi_dbm, gw: r.gw_avg, ext: r.ext_avg }))} margin={{ top: 5, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid stroke={gridStroke} /> <XAxis dataKey="t" tick={axisStyle} interval={Math.max(0, Math.floor(rows.length / 8))} /> <YAxis tick={axisStyle} />
              <Tooltip contentStyle={tipStyle} /> <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="rssi" name="RSSI dBm" stroke="#22d3ee" dot={false} connectNulls />
              <Line type="monotone" dataKey="gw" name="Gateway ms" stroke="#38bdf8" dot={false} connectNulls />
              <Line type="monotone" dataKey="ext" name="Internet ms" stroke="#a78bfa" dot={false} connectNulls />
            </LineChart>
          </ResponsiveContainer>
        ) : <Empty text="Collecting samples…" />}
      </Card>
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return <div className="flex justify-between gap-3 py-1"><span style={{ color: 'var(--muted)' }}>{k}</span><span className={mono ? 'font-mono text-[13px]' : 'text-right'}>{v}</span></div>;
}

/* ---------------- Network Health ---------------- */
export function HealthPage({ snap }: { snap: Snap | null }) {
  const { rows } = useHistory(720);
  const [outages, setOutages] = useState<any[]>([]);
  const [target, setTarget] = useState('8.8.8.8');
  const [adhoc, setAdhoc] = useState<any>(null);
  useEffect(() => { api.outages().then(setOutages).catch(() => {}); }, []);
  const stats = useMemo(() => {
    const calc = (key: keyof SampleRow) => {
      const v = rows.map(r => r[key]).filter((x): x is number => typeof x === 'number');
      if (!v.length) return { avg: null as number | null, min: null, max: null };
      return { avg: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10, min: Math.min(...v), max: Math.max(...v) };
    };
    return { gw: calc('gw_avg'), ext: calc('ext_avg'), loss: calc('ext_loss') };
  }, [rows]);
  const uptimeStart = snap?.uptimeSince ?? null;
  const openOutage = outages.find(o => !o.ended);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Stat label="Current Latency" value={<V v={snap?.externalPing?.avgMs} suffix=" ms" />} sub="internet probe" />
        <Stat label="Average" value={<V v={stats.ext.avg} suffix=" ms" />} sub={`${rows.length} samples`} />
        <Stat label="Minimum" value={<V v={stats.ext.min} suffix=" ms" />} />
        <Stat label="Maximum" value={<V v={stats.ext.max} suffix=" ms" />} />
        <Stat label="Packet Loss" value={<V v={stats.loss.avg} suffix="%" />} sub={snap?.externalPing ? `now ${snap.externalPing.packetLossPercent}%` : undefined} tone={(stats.loss.avg ?? 0) > 5 ? '#f87171' : undefined} />
        <Stat label="Session Uptime" value={uptimeStart ? fmtDuration(Date.now() - uptimeStart) : UNAVAILABLE} sub={openOutage ? <span className="text-red-400">outage in progress</span> : 'this NETRIX session'} />
      </div>

      <Card title="Latency — Gateway vs Internet (kept separate)">
        {rows.length ? (
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={rows.map(r => ({ t: fmtClock(r.ts), Gateway: r.gw_avg, Internet: r.ext_avg }))} margin={{ top: 5, right: 12, left: -12 }}>
              <CartesianGrid stroke={gridStroke} /> <XAxis dataKey="t" tick={axisStyle} interval={Math.max(0, Math.floor(rows.length / 10))} /> <YAxis tick={axisStyle} unit="ms" />
              <Tooltip contentStyle={tipStyle} /> <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="Gateway" stroke="#22d3ee" dot={false} connectNulls strokeWidth={1.6} />
              <Line type="monotone" dataKey="Internet" stroke="#a78bfa" dot={false} connectNulls strokeWidth={1.6} />
            </LineChart>
          </ResponsiveContainer>
        ) : <Empty text="Collecting samples…" />}
        <p className="text-xs mt-2" style={{ color: 'var(--muted)' }}>Gateway latency reflects your local link/router; internet latency additionally includes ISP path. Comparing the two isolates where delay originates.</p>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Ad-hoc Ping Test">
          <div className="flex gap-2">
            <input value={target} onChange={e => setTarget(e.target.value)} className="flex-1 font-mono" placeholder="8.8.8.8 or 1.1.1.1" />
            <button className="btn" disabled={!target.trim()} onClick={() => api.ping(target.trim()).then(setAdhoc).catch(e => setAdhoc({ error: e.message }))}><Timer size={15} /> Ping</button>
          </div>
          {adhoc?.error && <p className="text-red-400 text-sm mt-3">{adhoc.error}</p>}
          {adhoc && !adhoc.error && (
            <div className="text-sm mt-3 space-y-1">
              <Row k="Target" v={adhoc.target} mono />
              <Row k="Reachable" v={adhoc.reachable ? 'Yes' : 'No'} />
              <Row k="Avg / Min / Max" v={`${adhoc.avgMs ?? UNAVAILABLE} / ${adhoc.minMs ?? UNAVAILABLE} / ${adhoc.maxMs ?? UNAVAILABLE} ms`} />
              <Row k="Packet loss" v={`${adhoc.packetLossPercent}% (${adhoc.received}/${adhoc.sent})`} />
              <Row k="Jitter" v={adhoc.jitterMs !== null ? `${adhoc.jitterMs} ms` : UNAVAILABLE} />
            </div>
          )}
          <button className="btn btn-ghost mt-4" onClick={() => setTarget(snap?.gateway || '8.8.8.8')}><Router size={14} /> Use gateway ({snap?.gateway ?? UNAVAILABLE})</button>
        </Card>

        <Card title="Outage History">
          {outages.length ? (
            <div className="overflow-auto max-h-[260px]"><table><thead><tr><th>Kind</th><th>Started</th><th>Ended</th><th>Duration</th></tr></thead>
              <tbody>{outages.map(o => <tr key={o.id}><td>{o.kind}</td><td>{fmtTime(o.started)}</td><td>{o.ended ? fmtTime(o.ended) : <Badge text="ongoing" color="#f87171" />}</td><td>{o.ended ? fmtDuration(o.ended - o.started) : '—'}</td></tr>)}</tbody></table></div>
          ) : <Empty text="No outages recorded. An outage is logged when gateway or internet probes stop replying." />}
        </Card>
      </div>
    </div>
  );
}

export function fmtDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${sec}s` : `${sec}s`;
}

/* ---------------- Devices ---------------- */
export function DevicesPage({ snap }: { snap: Snap | null }) {
  const [data, setData] = useState<{ devices: DeviceRow[]; events: any[]; lastScanAt: number | null; scanning: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = () => api.devices().then(setData).catch(e => setMsg(e.message));
  useEffect(() => { load(); const t = setInterval(load, 6000); return () => clearInterval(t); }, []);
  const rescan = async () => { setBusy(true); setMsg(''); try { const r: any = await api.rescan(); setMsg(`Scan complete: ${r.count} host(s) responding${r.newIps?.length ? ` · new: ${r.newIps.join(', ')}` : ''}`); } catch (e: any) { setMsg(e.message); } finally { setBusy(false); load(); } };
  const devices = data?.devices ?? [];
  const reachable = devices.filter(d => d.reachable);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" onClick={rescan} disabled={busy}><RefreshCw size={15} className={busy ? 'animate-spin' : ''} /> {busy ? 'Scanning your subnet…' : 'Rescan network'}</button>
        <Badge text={data?.scanning ? 'scan in progress' : data?.lastScanAt ? `last scan ${fmtClock(data.lastScanAt)}` : 'not scanned yet'} color={data?.scanning ? '#fbbf24' : '#38bdf8'} />
        <span className="text-sm" style={{ color: 'var(--muted)' }}>ICMP sweep + ARP merge, restricted to this machine's subnet only. NETRIX does not claim an exact router client count.</span>
      </div>
      {msg && <p className="text-sm text-cyan-300">{msg}</p>}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Detected (total)" value={devices.length} />
        <Stat label="Reachable now" value={reachable.length} tone="#34d399" />
        <Stat label="Unreachable" value={devices.length - reachable.length} tone="#fbbf24" />
        <Stat label="Gateway" value={snap?.gateway ?? UNAVAILABLE} sub={devices.find(d => d.is_gateway)?.mac ? `MAC ${devices.find(d => d.is_gateway)?.mac}` : undefined} />
      </div>
      <Card title="Devices on this subnet">
        {devices.length ? (
          <div className="overflow-auto"><table><thead><tr><th>Device</th><th>IP</th><th>MAC</th><th>Vendor</th><th>Hostname</th><th>Status</th><th>First seen</th><th>Last seen</th><th>Seen</th></tr></thead>
            <tbody>{devices.map(d => (
              <tr key={d.ip}>
                <td>{d.is_gateway ? <span className="inline-flex items-center gap-1 text-cyan-300"><Router size={15} /> Gateway</span> : d.is_local ? <span className="inline-flex items-center gap-1 text-emerald-300"><MonitorSmartphone size={15} /> This PC</span> : <span className="inline-flex items-center gap-1"><Laptop size={15} /> Device</span>}</td>
                <td className="font-mono">{d.ip}</td><td className="font-mono text-xs">{d.mac ?? UNAVAILABLE}</td>
                <td>{d.vendor ?? UNAVAILABLE}</td><td>{d.hostname ?? UNAVAILABLE}</td>
                <td>{d.reachable ? <Badge text="reachable" color="#34d399" /> : <Badge text="unreachable" color="#fbbf24" />}</td>
                <td className="text-xs">{fmtTime(d.first_seen)}</td><td className="text-xs">{fmtTime(d.last_seen)}</td><td>{d.seen_count}</td>
              </tr>))}</tbody></table></div>
        ) : <Empty text="No devices yet. Run a rescan — discovery sweeps only your local subnet (authorised network)." />}
      </Card>
      {!!data?.events?.length && (
        <Card title="Device History">
          <div className="overflow-auto max-h-[220px]"><table><thead><tr><th>Time</th><th>IP</th><th>Event</th><th>Detail</th></tr></thead>
            <tbody>{data.events.slice(0, 40).map((e: any) => <tr key={e.id}><td className="text-xs">{fmtTime(e.ts)}</td><td className="font-mono">{e.ip}</td><td>{e.kind}</td><td style={{ color: 'var(--muted)' }}>{e.detail}</td></tr>)}</tbody></table></div>
        </Card>
      )}
    </div>
  );
}

/* ---------------- Topology ---------------- */
export function TopologyPage({ snap }: { snap: Snap | null }) {
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [selected, setSelected] = useState<DeviceRow | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const drag = useRef<{ sx: number; sy: number; vx: number; vy: number } | null>(null);
  useEffect(() => {
    const load = () => api.devices().then(d => setDevices(d.devices)).catch(() => {});
    load(); const t = setInterval(load, 8000); return () => clearInterval(t);
  }, []);
  const gateway = devices.find(d => d.is_gateway) ?? null;
  const local = devices.find(d => d.is_local) ?? null;
  const others = devices.filter(d => !d.is_gateway && !d.is_local);
  const W = 920, H = 520, cx = W / 2, cy = 110;
  const pos = (i: number, n: number) => {
    if (n <= 1) return { x: cx, y: 380 };
    const a = Math.PI * (0.15 + 0.7 * (i / (n - 1)));
    return { x: cx + Math.cos(a + Math.PI / 2) * 0 + (i / (n - 1) - 0.5) * (W - 180), y: 340 + Math.sin(i * 1.7) * 40 };
  };
  const Node = ({ x, y, label, sub, icon: Icon, color, onClick, dim }: any) => (
    <g onClick={onClick} style={{ cursor: onClick ? 'pointer' : 'default', opacity: dim ? 0.45 : 1 }}>
      <circle cx={x} cy={y} r={30} fill="rgba(8,20,40,.95)" stroke={color} strokeWidth={2} />
      <foreignObject x={x - 12} y={y - 12} width={24} height={24}><div style={{ color, display: 'flex', justifyContent: 'center' }}><Icon size={22} /></div></foreignObject>
      <text x={x} y={y + 48} textAnchor="middle" fill="#e2e8f0" fontSize={12} fontWeight={600}>{label}</text>
      <text x={x} y={y + 63} textAnchor="middle" fill="#8ea3c0" fontSize={10}>{sub}</text>
    </g>
  );
  const localPos = { x: cx - 210, y: 300 };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center">
        <button className="btn btn-ghost" onClick={() => setView(v => ({ ...v, k: Math.min(2.5, v.k * 1.2) }))}>Zoom in</button>
        <button className="btn btn-ghost" onClick={() => setView(v => ({ ...v, k: Math.max(0.4, v.k / 1.2) }))}>Zoom out</button>
        <button className="btn btn-ghost" onClick={() => setView({ x: 0, y: 0, k: 1 })}>Fit to screen</button>
        <span className="text-xs" style={{ color: 'var(--muted)' }}>Drag to pan · scroll-free zoom buttons · click a node to inspect. Links are inferred (all devices share the gateway), not verified physical links.</span>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
        <Card className="xl:col-span-3 !p-2">
          <div className="overflow-hidden rounded-xl" style={{ background: 'radial-gradient(600px 300px at 50% 0%, rgba(56,189,248,.08), transparent)' }}>
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ cursor: 'grab' }}
              onMouseDown={e => { drag.current = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; }}
              onMouseMove={e => { if (drag.current) setView(v => ({ ...v, x: drag.current!.vx + (e.clientX - drag.current!.sx), y: drag.current!.vy + (e.clientY - drag.current!.sy) })); }}
              onMouseUp={() => { drag.current = null; }} onMouseLeave={() => { drag.current = null; }}>
              <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
                {others.map((d, i) => { const p = pos(i, others.length); return <line key={`e-${d.ip}`} x1={cx} y1={cy} x2={p.x} y2={p.y} stroke={d.reachable ? 'rgba(56,189,248,.45)' : 'rgba(100,116,139,.3)'} strokeWidth={1.5} strokeDasharray={d.reachable ? '' : '5 5'} />; })}
                <line x1={cx} y1={cy} x2={localPos.x} y2={localPos.y} stroke="#34d399" strokeWidth={2} />
                {others.map((d, i) => { const p = pos(i, others.length); return <Node key={d.ip} x={p.x} y={p.y} label={d.hostname || d.ip} sub={d.vendor || d.ip} icon={Smartphone} color={d.reachable ? '#38bdf8' : '#64748b'} dim={!d.reachable} onClick={() => setSelected(d)} />; })}
                <Node x={cx} y={cy} label="Router / Gateway" sub={snap?.gateway || gateway?.ip || UNAVAILABLE} icon={Router} color="#22d3ee" onClick={() => gateway && setSelected(gateway)} />
                <Node x={localPos.x} y={localPos.y} label="This computer" sub={snap?.localIp || local?.ip || UNAVAILABLE} icon={MonitorSmartphone} color="#34d399" onClick={() => local && setSelected(local)} />
                {others.length === 0 && <text x={cx} y={430} textAnchor="middle" fill="#8ea3c0" fontSize={13}>No other devices detected yet — run a rescan on the Devices page.</text>}
              </g>
            </svg>
          </div>
        </Card>
        <Card title="Inspector">
          {selected ? (
            <div className="text-sm space-y-1">
              <Row k="IP" v={selected.ip} mono /><Row k="MAC" v={selected.mac ?? UNAVAILABLE} mono />
              <Row k="Vendor" v={selected.vendor ?? UNAVAILABLE} /><Row k="Hostname" v={selected.hostname ?? UNAVAILABLE} />
              <Row k="Role" v={selected.is_gateway ? 'Gateway' : selected.is_local ? 'This computer' : 'LAN device'} />
              <Row k="Status" v={selected.reachable ? 'Reachable' : 'Unreachable at last scan'} />
              <Row k="First seen" v={fmtTime(selected.first_seen)} /><Row k="Last seen" v={fmtTime(selected.last_seen)} />
              <Row k="Times seen" v={selected.seen_count} />
            </div>
          ) : <Empty text="Click a device node to inspect it." />}
          <div className="mt-4 pt-3 border-t text-xs space-y-1" style={{ borderColor: 'var(--border)', color: 'var(--muted)' }}>
            <p className="flex items-center gap-2"><Globe size={13} /> Internet via {snap?.gateway ?? UNAVAILABLE}</p>
            <p className="flex items-center gap-2"><Wifi size={13} /> {snap?.wifi.ssid ?? UNAVAILABLE} · {snap?.wifi.rssiDbm !== null && snap?.wifi.rssiDbm !== undefined ? `${snap.wifi.rssiDbm} dBm` : UNAVAILABLE}</p>
            <p className="flex items-center gap-2"><ShieldCheck size={13} /> Discovery restricted to your authorised subnet</p>
            <p className="flex items-center gap-2"><Activity size={13} /> {devices.filter(d => d.reachable).length} reachable node(s)</p>
            <p className="flex items-center gap-2"><Radio size={13} /> {snap?.wifi.band ?? UNAVAILABLE} channel {snap?.wifi.channel ?? UNAVAILABLE}</p>
          </div>
        </Card>
      </div>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} />
    </div>
  );
}
