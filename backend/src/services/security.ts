import type { Snapshot } from './monitor.js';
import type { NetrixDb } from '../db.js';

export interface Finding { severity: string; title: string; detail: string; recommendation: string; }

/**
 * Honest, non-intrusive audit: only observations derivable from the local adapter,
 * gateway ping, DNS and NETRIX's own device history. No router probing.
 */
export function securityAudit(snap: Snapshot | null, db: NetrixDb): { findings: Finding[]; generatedAt: number; scope: string } {
  const findings: Finding[] = [];
  const s = db.getSettings();
  if (!snap) {
    findings.push({ severity: 'info', title: 'No measurement yet', detail: 'NETRIX has not completed a network measurement, so no audit can be performed.', recommendation: 'Wait for the first monitoring cycle to complete.' });
  } else {
    const auth = (snap.wifi.authentication || snap.wifi.state || '').toUpperCase();
    if (!snap.wifi.available) {
      findings.push({ severity: 'warning', title: 'Wi-Fi not connected', detail: 'The wireless adapter reports no active connection, so encryption cannot be assessed.', recommendation: 'Connect to a network and re-run the audit.' });
    } else if (auth.includes('OPEN') || auth.includes('NONE')) {
      findings.push({ severity: 'critical', title: 'Open / unencrypted network', detail: `Adapter reports authentication "${snap.wifi.authentication}". Traffic on an open network is visible to others nearby.`, recommendation: 'Use WPA2/WPA3 with a strong passphrase, or a VPN on open networks.' });
    } else if (auth.includes('WEP')) {
      findings.push({ severity: 'critical', title: 'Weak WEP encryption', detail: 'WEP can be broken in minutes with commodity tools.', recommendation: 'Switch the router to WPA2-AES or WPA3.' });
    } else if (auth.includes('WPA3')) {
      findings.push({ severity: 'ok', title: 'WPA3 encryption in use', detail: `Adapter reports WPA3 ("${snap.wifi.authentication}").`, recommendation: 'No action required.' });
    } else if (auth.includes('WPA2')) {
      findings.push({ severity: 'ok', title: 'WPA2 encryption in use', detail: `Adapter reports WPA2 ("${snap.wifi.authentication}"). WPA2-AES is acceptable; WPA3 transition mode is preferable.`, recommendation: 'Ensure the router firmware is current and the passphrase is long and unique.' });
    } else if (auth) {
      findings.push({ severity: 'info', title: 'Encryption reported by adapter', detail: `Authentication: ${snap.wifi.authentication}.`, recommendation: 'Verify this is WPA2-AES or WPA3 in the router settings.' });
    } else {
      findings.push({ severity: 'info', title: 'Encryption unavailable', detail: 'The adapter did not report authentication details (Unavailable).', recommendation: 'Check the router security settings directly.' });
    }
    if (snap.wifi.rssiDbm !== null && snap.wifi.rssiDbm < s.weakSignalDbm)
      findings.push({ severity: 'info', title: 'Weak signal may affect stability', detail: `RSSI ${snap.wifi.rssiDbm} dBm is below your ${s.weakSignalDbm} dBm threshold.`, recommendation: 'Move closer to the access point or remove obstructions.' });
    if (snap.gateway && snap.gatewayPing?.reachable)
      findings.push({ severity: 'ok', title: 'Gateway reachable', detail: `Router/gateway ${snap.gateway} answered ping (avg ${snap.gatewayPing.avgMs} ms).`, recommendation: 'No action required.' });
    else if (snap.gateway)
      findings.push({ severity: 'warning', title: 'Gateway unreachable', detail: `Router/gateway ${snap.gateway} did not answer ping.`, recommendation: 'Check router power/cables; if on Wi-Fi, confirm you are associated with the correct SSID.' });
    if (snap.dns && !snap.dns.ok && snap.internet)
      findings.push({ severity: 'warning', title: 'DNS resolution failure', detail: 'example.com could not be resolved while IP connectivity works — a DNS problem, not a routing problem.', recommendation: 'Check the configured DNS servers on this adapter.' });
    const weekAgo = Date.now() - 7 * 86400 * 1000;
    const knownRoles = new Map<string, any>(db.devices().map((d: any) => [d.ip, d]));
    const recent = db.deviceEvents(200).filter((e: any) => e.ts > weekAgo && e.kind === 'first_seen' && !(knownRoles.get(e.ip)?.is_local) && !(knownRoles.get(e.ip)?.is_gateway));
    if (recent.length)
      findings.push({ severity: 'info', title: `${recent.length} newly detected device(s) in the last 7 days`, detail: recent.map((e: any) => `${e.ip}${e.mac ? ' (' + e.mac + ')' : ''}`).join(', ') + '. This includes phones/laptops joining normally.', recommendation: 'Review the Connected Devices page; change the Wi-Fi passphrase if you do not recognise a device.' });
    return { findings, generatedAt: Date.now(), scope: 'Local observations only: adapter-reported encryption, gateway/DNS reachability and NETRIX device history. NETRIX does not probe the router remotely and cannot certify router-side vulnerabilities.' };
  }
  return { findings, generatedAt: Date.now(), scope: 'Local observations only.' };
}
