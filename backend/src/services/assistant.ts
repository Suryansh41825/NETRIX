import type { NetrixDb } from '../db.js';
import type { Snapshot } from './monitor.js';

const fmt = (n: number | null | undefined) => (n === null || n === undefined ? 'Unavailable' : String(n));

/**
 * Local, rule-based diagnostic assistant. It only reasons over measurements already
 * collected by NETRIX and says "Unavailable" instead of guessing. No data leaves the device.
 */
export function answerQuestion(question: string, snap: Snapshot | null, db: NetrixDb): { answer: string; basedOn: string[] } {
  const q = question.toLowerCase();
  const basedOn: string[] = [];
  const hourAgo = Date.now() - 3600 * 1000;
  const recent = db.recentSamples(120);
  const avg = (key: string) => {
    const vals = recent.map((r: any) => r[key]).filter((v: any) => v !== null && v !== undefined);
    return vals.length ? Math.round((vals.reduce((a: number, b: number) => a + b, 0) / vals.length) * 10) / 10 : null;
  };
  const signalAvg = db.avgSignalSince(hourAgo);
  const lines: string[] = [];

  if (snap) {
    basedOn.push('current Wi-Fi snapshot', 'gateway & internet ping');
    if (q.includes('slow') || q.includes('speed') || q.includes('improve')) {
      lines.push(`Current measurements: Wi-Fi RSSI ${fmt(snap.wifi.rssiDbm)} dBm${snap.wifi.signalPercent !== null ? ` (${snap.wifi.signalPercent}% signal)` : ''}, link ${fmt(snap.wifi.receiveMbps)} Mbps down / ${fmt(snap.wifi.transmitMbps)} Mbps up, gateway latency ${fmt(snap.gatewayPing?.avgMs)} ms, internet latency ${fmt(snap.externalPing?.avgMs)} ms, packet loss ${fmt(snap.externalPing?.packetLossPercent)}%, jitter ${fmt(snap.externalPing?.jitterMs)} ms.`);
      const causes: string[] = [];
      if (snap.wifi.rssiDbm !== null && snap.wifi.rssiDbm < -70) causes.push(`your signal is weak (${snap.wifi.rssiDbm} dBm) — move closer to the router or reduce obstructions`);
      if ((snap.gatewayPing?.avgMs ?? 0) > 10) causes.push(`gateway latency is elevated (${snap.gatewayPing?.avgMs} ms), pointing to a local Wi-Fi/link problem rather than the ISP`);
      else if ((snap.externalPing?.avgMs ?? 0) > 150) causes.push(`internet latency is high (${snap.externalPing?.avgMs} ms) while the gateway is fine — the bottleneck is likely upstream (ISP/path), not your Wi-Fi`);
      if ((snap.externalPing?.packetLossPercent ?? 0) > 2) causes.push(`packet loss of ${snap.externalPing?.packetLossPercent}% causes retransmissions that feel like slowness`);
      if (signalAvg) lines.push(`Signal over the last hour averaged ${signalAvg.avgRssi} dBm across ${signalAvg.count} samples.`);
      lines.push(causes.length ? `Likely contributors: ${causes.join('; ')}.` : 'No single degraded measurement stands out right now; if slowness is intermittent, run a Speed Test and check Historical Reports for patterns.');
      lines.push('Suggested steps: (1) re-run the speed test, (2) check channel congestion in Wi-Fi Analytics, (3) reboot the router, (4) test wired/Ethernet to isolate Wi-Fi vs ISP.');
    } else if (q.includes('stable') || q.includes('stability')) {
      const outages = db.outages(20).filter((o: any) => o.started > hourAgo * 0 + (Date.now() - 7 * 86400000));
      const openOutage = outages.find((o: any) => !o.ended);
      lines.push(`Recent averages (last ${recent.length} samples): internet latency ${fmt(avg('ext_avg'))} ms, packet loss ${fmt(avg('ext_loss'))}%, jitter ${fmt(avg('ext_jitter'))} ms.`);
      lines.push(openOutage ? `There is an ongoing ${openOutage.kind} outage started at ${new Date(openOutage.started).toLocaleTimeString()}.` : 'No outage is currently open.');
      lines.push((avg('ext_loss') ?? 0) > 2 || (avg('ext_jitter') ?? 0) > 30 ? 'Loss/jitter levels suggest instability — see Network Health alerts.' : 'Loss/jitter are within normal ranges in the sampled window.');
    } else if (q.includes('device') || q.includes('connected') || q.includes('who')) {
      const devs = db.devices();
      const live = devs.filter((d: any) => d.reachable);
      basedOn.push('device discovery history');
      lines.push(`NETRIX has recorded ${devs.length} device(s) on this subnet in total, ${live.length} reachable at last scan.`);
      for (const d of live.slice(0, 15)) lines.push(`• ${d.ip}${d.is_gateway ? ' — gateway/router' : ''}${d.is_local ? ' — this computer' : ''}${d.vendor ? ` — ${d.vendor}` : ''}${d.hostname ? ` — ${d.hostname}` : ''}`);
      lines.push('Note: NETRIX reports devices it detected via ICMP/ARP on your subnet; it does not claim an exact router client count.');
    } else if (q.includes('latency') || q.includes('ping') || q.includes('high')) {
      lines.push(`Gateway (${snap.gateway ?? 'Unavailable'}): avg ${fmt(snap.gatewayPing?.avgMs)} ms, loss ${fmt(snap.gatewayPing?.packetLossPercent)}%.`);
      lines.push(`Internet (external probe): avg ${fmt(snap.externalPing?.avgMs)} ms, loss ${fmt(snap.externalPing?.packetLossPercent)}%, jitter ${fmt(snap.externalPing?.jitterMs)} ms.`);
      if ((snap.gatewayPing?.avgMs ?? 0) > 10 && (snap.externalPing?.avgMs ?? 0) > 10) lines.push('Both hops are elevated — the cause is probably local (Wi-Fi signal/interference or router load).');
      else if ((snap.externalPing?.avgMs ?? 0) > 150) lines.push('Local hop is fine but internet latency is high — the cause is likely ISP/path congestion or distance to the probe server.');
      else lines.push('Latency looks normal in the current snapshot; brief spikes may appear in the Network Health chart.');
    } else if (q.includes('signal') || q.includes('wifi') || q.includes('wi-fi') || q.includes('rssi')) {
      lines.push(`SSID ${snap.wifi.ssid ?? 'Unavailable'}, BSSID ${snap.wifi.bssid ?? 'Unavailable'}, band ${snap.wifi.band ?? 'Unavailable'}, channel ${fmt(snap.wifi.channel)}, radio ${snap.wifi.radioType ?? 'Unavailable'}, RSSI ${fmt(snap.wifi.rssiDbm)} dBm.`);
      if (signalAvg) lines.push(`Average RSSI over the last hour: ${signalAvg.avgRssi} dBm (${signalAvg.count} samples) — compare with the current value to judge fluctuation.`);
    } else {
      lines.push(`Current health score: ${snap.health.score ?? 'Unavailable'}/100.`);
      for (const c of snap.health.components) lines.push(`• ${c.name}: ${c.score ?? 'Unavailable'} — ${c.detail}`);
      lines.push('Ask about slowness, stability, latency, devices, or improving your connection for a focused answer.');
    }
    if (snap.health.unavailable.length) lines.push(`Unavailable measurements: ${snap.health.unavailable.join(', ')}.`);
  } else {
    lines.push('No live measurement is available yet. NETRIX could not contact the OS networking APIs, so I cannot analyse your connection — measurements will appear as "Unavailable" rather than invented values.');
  }
  return { answer: lines.join('\n'), basedOn };
}
