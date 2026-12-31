import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity, Bot, Bell, ChevronLeft, ChevronRight, Gauge, History, LayoutDashboard,
  Network, Router, Settings as SettingsIcon, ShieldCheck, Gauge as SpeedIcon, Wifi, X, AlertTriangle,
} from 'lucide-react';
import { api, fmtClock, UNAVAILABLE, type AlertRow, type Settings as SettingsT, type Snapshot as Snap } from './lib';
import { Badge, severityColor } from './components/ui';
import { DevicesPage, HealthPage, OverviewPage, TopologyPage } from './pages/pages1';
import { AssistantPanel, HistoryPage, SecurityPage, SettingsPage, SpeedPage, WifiPage } from './pages/pages2';

const NAV = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'health', label: 'Network Health', icon: Activity },
  { id: 'devices', label: 'Connected Devices', icon: Router },
  { id: 'topology', label: 'Network Topology', icon: Network },
  { id: 'wifi', label: 'Wi-Fi Analytics', icon: Wifi },
  { id: 'speed', label: 'Speed Test', icon: SpeedIcon },
  { id: 'security', label: 'Network Security', icon: ShieldCheck },
  { id: 'history', label: 'Historical Reports', icon: History },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
] as const;
type PageId = typeof NAV[number]['id'];

export default function App() {
  const [page, setPage] = useState<PageId>('overview');
  const [collapsed, setCollapsed] = useState(false);
  const [snap, setSnap] = useState<Snap | null>(null);
  const [live, setLive] = useState(false);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [showAlerts, setShowAlerts] = useState(false);
  const [assistant, setAssistant] = useState(false);
  const [settings, setSettings] = useState<SettingsT | null>(null);
  const [toast, setToast] = useState<AlertRow | null>(null);
  const seenAlertIds = useRef<Set<number>>(new Set());

  useEffect(() => {
    document.documentElement.dataset.theme = settings?.theme === 'light' ? 'light' : 'dark';
  }, [settings?.theme]);

  useEffect(() => {
    api.settings().then(setSettings).catch(() => {});
    api.snapshot().then(setSnap).catch(() => {});
    api.alerts().then(a => { setAlerts(a); a.forEach(x => seenAlertIds.current.add(x.id)); }).catch(() => {});
    const es = new EventSource('/api/stream');
    es.addEventListener('snapshot', e => { setLive(true); try { setSnap(JSON.parse((e as MessageEvent).data)); } catch { /* */ } });
    es.addEventListener('alert', e => {
      try {
        const a = JSON.parse((e as MessageEvent).data);
        if (!seenAlertIds.current.has(a.id)) {
          seenAlertIds.current.add(a.id);
          setAlerts(prev => [a, ...prev].slice(0, 100));
          api.settings().then(s => { if (s.notifications) { setToast(a); setTimeout(() => setToast(null), 6000); } }).catch(() => {});
        }
      } catch { /* */ }
    });
    es.onerror = () => setLive(false);
    const poll = setInterval(() => { if (!live) api.snapshot().then(setSnap).catch(() => {}); }, 5000);
    return () => { es.close(); clearInterval(poll); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unreadCritical = alerts.filter(a => a.severity === 'critical').length;
  const status = !snap ? { text: 'Measuring…', color: '#94a3b8' }
    : !snap.wifi.available ? { text: 'Wi-Fi disconnected', color: '#f87171' }
    : !snap.internet ? { text: 'Internet outage', color: '#f87171' }
    : (snap.health.score ?? 0) < 55 ? { text: 'Degraded', color: '#fbbf24' }
    : { text: 'Operational', color: '#34d399' };

  const renderPage = () => {
    switch (page) {
      case 'overview': return <OverviewPage snap={snap} />;
      case 'health': return <HealthPage snap={snap} />;
      case 'devices': return <DevicesPage snap={snap} />;
      case 'topology': return <TopologyPage snap={snap} />;
      case 'wifi': return <WifiPage snap={snap} />;
      case 'speed': return <SpeedPage />;
      case 'security': return <SecurityPage />;
      case 'history': return <HistoryPage />;
      case 'settings': return <SettingsPage />;
    }
  };

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className={`sticky top-0 h-screen shrink-0 flex flex-col border-r transition-all ${collapsed ? 'w-[68px]' : 'w-[232px]'}`} style={{ borderColor: 'var(--border)', background: 'rgba(7,13,26,.75)', backdropFilter: 'blur(10px)' }}>
        <div className="flex items-center gap-2.5 px-4 h-16 border-b" style={{ borderColor: 'var(--border)' }}>
          <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'linear-gradient(135deg,#0369a1,#22d3ee)' }}>
            <Activity size={19} className="text-white" />
          </div>
          {!collapsed && <div><div className="font-extrabold tracking-[0.18em] text-[15px] leading-none">NETRIX</div><div className="text-[9px] tracking-widest mt-0.5" style={{ color: 'var(--muted)' }}>NETWORK INTELLIGENCE</div></div>}
          <button className="ml-auto text-slate-400 hover:text-cyan-300" onClick={() => setCollapsed(c => !c)} title={collapsed ? 'Expand' : 'Collapse'}>{collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}</button>
        </div>
        <nav className="flex-1 py-3 px-2 space-y-1 overflow-y-auto">
          {NAV.map(n => {
            const Icon = n.icon; const active = page === n.id;
            return (
              <button key={n.id} onClick={() => setPage(n.id)} title={n.label}
                className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition relative"
                style={active ? { background: 'linear-gradient(90deg, rgba(3,105,161,.55), rgba(8,145,178,.25))', color: '#fff', border: '1px solid rgba(56,189,248,.35)' } : { color: 'var(--muted)', border: '1px solid transparent' }}>
                <Icon size={18} className="shrink-0" style={{ color: active ? '#22d3ee' : undefined }} />
                {!collapsed && <span className="truncate">{n.label}</span>}
                {n.id === 'health' && !collapsed && snap && <span className="ml-auto"><Badge text={snap.externalPing?.avgMs !== null && snap.externalPing?.avgMs !== undefined ? `${snap.externalPing.avgMs}ms` : UNAVAILABLE} color="#38bdf8" /></span>}
              </button>
            );
          })}
        </nav>
        {!collapsed && (
          <div className="p-3 m-2 rounded-xl text-xs space-y-1" style={{ background: 'rgba(8,20,40,.8)', border: '1px solid var(--border)', color: 'var(--muted)' }}>
            <div className="flex justify-between"><span>Signal</span><span className="text-slate-200 font-semibold">{snap?.wifi.rssiDbm !== null && snap?.wifi.rssiDbm !== undefined ? `${snap.wifi.rssiDbm} dBm` : UNAVAILABLE}</span></div>
            <div className="flex justify-between"><span>Health</span><span className="text-slate-200 font-semibold">{snap?.health.score ?? UNAVAILABLE}</span></div>
            <div className="flex justify-between"><span>SSID</span><span className="text-slate-200 font-semibold truncate max-w-[120px]">{snap?.wifi.ssid ?? UNAVAILABLE}</span></div>
          </div>
        )}
      </aside>

      {/* Main */}
      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-40 h-16 flex items-center gap-3 px-4 md:px-6 border-b" style={{ borderColor: 'var(--border)', background: 'rgba(5,10,22,.78)', backdropFilter: 'blur(12px)' }}>
          <div>
            <h1 className="font-bold text-base leading-tight">{NAV.find(n => n.id === page)?.label}</h1>
            <p className="text-[11px]" style={{ color: 'var(--muted)' }}>{snap ? `Updated ${fmtClock(snap.ts)} · ${live ? 'live SSE stream' : 'polling fallback'}` : 'Waiting for first measurement…'}</p>
          </div>
          <span className="flex-1" />
          <span className="chip hidden md:inline-flex items-center gap-1.5" style={{ color: status.color, borderColor: status.color + '55' }}>
            <span className="w-2 h-2 rounded-full live-dot" style={{ background: status.color }} />{status.text}
          </span>
          {snap?.wifi.ssid && <Badge text={snap.wifi.ssid} color="#22d3ee" />}
          <button className="btn btn-ghost !px-3 relative" onClick={() => setShowAlerts(s => !s)} title="Notification centre">
            <Bell size={16} />{unreadCritical > 0 && <span className="absolute -top-1.5 -right-1.5 text-[10px] font-bold text-white rounded-full px-1.5 py-0.5" style={{ background: '#dc2626' }}>{unreadCritical}</span>}
          </button>
          <button className="btn !px-3" onClick={() => setAssistant(a => !a)}><Bot size={16} /><span className="hidden sm:inline">Assistant</span></button>
        </header>

        <main className="p-4 md:p-6 max-w-[1440px] mx-auto">
          <AnimatePresence mode="wait">
            <motion.div key={page} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
              {renderPage()}
            </motion.div>
          </AnimatePresence>
          <footer className="text-center text-[11px] mt-8 pb-4" style={{ color: 'var(--muted)' }}>
            NETRIX measures this machine with Windows APIs (netsh · ping · ARP · route). Values that Windows does not provide are shown as “Unavailable” — never estimated.
          </footer>
        </main>
      </div>

      {/* Alerts drawer */}
      <AnimatePresence>
        {showAlerts && (
          <motion.div initial={{ x: 360, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 360, opacity: 0 }} className="fixed right-0 top-0 h-full w-[min(360px,92vw)] z-50 flex flex-col shadow-2xl" style={{ background: 'var(--panel-solid)', borderLeft: '1px solid var(--border)' }}>
            <div className="flex items-center gap-2 p-4 border-b" style={{ borderColor: 'var(--border)' }}><Bell size={18} className="text-cyan-400" /><span className="font-bold text-sm">Notification Centre</span><button className="btn btn-ghost ml-auto !px-2.5" onClick={() => setShowAlerts(false)}><X size={15} /></button></div>
            <div className="flex-1 overflow-auto p-3 space-y-2">
              {alerts.length ? alerts.map(a => (
                <div key={a.id} className="rounded-xl p-3 text-sm" style={{ border: '1px solid var(--border)', background: 'rgba(56,189,248,.05)' }}>
                  <div className="flex items-center gap-2"><AlertTriangle size={14} style={{ color: severityColor(a.severity) }} /><span className="font-semibold flex-1">{a.title}</span><Badge text={a.severity} color={severityColor(a.severity)} /></div>
                  <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>{a.detail}</p>
                  <p className="mt-1 text-[10px]" style={{ color: 'var(--muted)' }}>{fmtClock(a.ts)} · {a.kind}</p>
                </div>
              )) : <p className="text-sm text-center py-8" style={{ color: 'var(--muted)' }}>No alerts yet. Threshold breaches (weak signal, latency, loss, outages, new devices) appear here, deduplicated per incident.</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.button initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }} onClick={() => { setToast(null); setShowAlerts(true); }}
            className="fixed bottom-5 right-5 z-[60] card p-3.5 text-left max-w-sm flex gap-2.5 items-start">
            <AlertTriangle size={18} style={{ color: severityColor(toast.severity) }} className="mt-0.5 shrink-0" />
            <span><span className="block text-sm font-semibold">{toast.title}</span><span className="block text-xs mt-0.5" style={{ color: 'var(--muted)' }}>{toast.detail}</span></span>
          </motion.button>
        )}
      </AnimatePresence>

      <AssistantPanel open={assistant} onClose={() => setAssistant(false)} />
    </div>
  );
}
