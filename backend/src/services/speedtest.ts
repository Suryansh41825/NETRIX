import https from 'node:https';

/**
 * Real throughput measurement against Cloudflare's public speed-test endpoints
 * (https://speed.cloudflare.com/__down and /__up — the same endpoints the
 * Cloudflare speed test uses). Nothing is estimated locally.
 */
export interface SpeedProgress { phase: 'latency' | 'download' | 'upload' | 'done' | 'error'; downloadMbps?: number | null; uploadMbps?: number | null; latencyMs?: number | null; jitterMs?: number | null; error?: string; }

function fetchBuffer(url: string, bytes: number, timeoutMs = 20000): Promise<{ mbps: number; bytes: number; ms: number }> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    let received = 0;
    const req = https.get(`${url}?bytes=${bytes}&r=${Math.random()}`, { timeout: timeoutMs }, res => {
      if (res.statusCode && res.statusCode >= 400) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
      res.on('data', (chunk: Buffer) => { received += chunk.length; });
      res.on('end', () => {
        const ms = Date.now() - start;
        resolve({ mbps: ms > 0 ? (received * 8) / (ms / 1000) / 1e6 : 0, bytes: received, ms });
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
  });
}

function uploadBuffer(bytes: number, timeoutMs = 20000): Promise<{ mbps: number; ms: number }> {
  return new Promise((resolve, reject) => {
    const payload = Buffer.alloc(bytes, 97);
    const start = Date.now();
    const req = https.request('https://speed.cloudflare.com/__up', { method: 'POST', timeout: timeoutMs, headers: { 'Content-Length': String(bytes), 'Content-Type': 'application/octet-stream' } }, res => {
      res.resume();
      res.on('end', () => {
        const ms = Date.now() - start;
        if (res.statusCode && res.statusCode >= 400) return reject(new Error(`HTTP ${res.statusCode}`));
        resolve({ mbps: ms > 0 ? (bytes * 8) / (ms / 1000) / 1e6 : 0, ms });
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.end(payload);
  });
}

async function latencyProbe(): Promise<{ latencyMs: number | null; jitterMs: number | null }> {
  const samples: number[] = [];
  for (let i = 0; i < 5; i++) {
    const start = Date.now();
    try {
      await new Promise<void>((resolve, reject) => {
        const req = https.get(`https://speed.cloudflare.com/__down?bytes=0&r=${Math.random()}`, { timeout: 8000 }, res => { res.resume(); res.on('end', resolve); });
        req.on('error', reject); req.on('timeout', () => req.destroy(new Error('t')));
      });
      samples.push(Date.now() - start);
    } catch { /* failed probes simply don't count */ }
  }
  if (!samples.length) return { latencyMs: null, jitterMs: null };
  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  let acc = 0; for (let i = 1; i < samples.length; i++) acc += Math.abs(samples[i] - samples[i - 1]);
  return { latencyMs: median, jitterMs: samples.length > 1 ? Math.round((acc / (samples.length - 1)) * 10) / 10 : null };
}

export async function runSpeedTest(onProgress: (p: SpeedProgress) => void) {
  try {
    onProgress({ phase: 'latency' });
    const { latencyMs, jitterMs } = await latencyProbe();
    onProgress({ phase: 'download', latencyMs, jitterMs });
    const dl = await fetchBuffer('https://speed.cloudflare.com/__down', 10_000_000);
    const downloadMbps = Math.round(dl.mbps * 100) / 100;
    onProgress({ phase: 'upload', downloadMbps, latencyMs, jitterMs });
    const ul = await uploadBuffer(5_000_000);
    const uploadMbps = Math.round(ul.mbps * 100) / 100;
    const result = { phase: 'done' as const, downloadMbps, uploadMbps, latencyMs, jitterMs };
    onProgress(result);
    return { ...result, server: 'speed.cloudflare.com (Cloudflare)', note: '10 MB download / 5 MB upload transfer to Cloudflare edge; results vary with server load and CDN routing.' };
  } catch (e: any) {
    onProgress({ phase: 'error', error: e?.message || 'Speed test failed — server unreachable' });
    throw e;
  }
}
