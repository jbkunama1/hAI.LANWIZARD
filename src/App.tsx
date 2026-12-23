import React, { useCallback, useEffect, useState } from 'react';
import {
  Compass,
  Cpu,
  LayoutGrid,
  Lock,
  LogOut,
  Plus,
  Radar,
  Settings,
  Wrench,
} from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AppearanceControls } from './components/AppearanceControls';
import { CardModal } from './components/CardModal';
import { DevicesView } from './components/DevicesView';
import { DiscoveryView } from './components/DiscoveryView';
import { GroupModal } from './components/GroupModal';
import { PortalView } from './components/PortalView';
import { EnvBanner, ProfilesPanel, ScanEta } from './components/ScanExtras';
import { ScannerView } from './components/ScannerView';
import { ToolsView } from './components/ToolsView';
import { apiRequest, getAuthToken, setAuthToken } from './lib/api';
import type {
  ActiveTab,
  AuthState,
  DiscoveryHost,
  DiscoveryStatus,
  LanSettings,
  PaletteId,
  PortalCard,
  PortalStateResponse,
  PortalSuggestion,
  ScanRow,
  ScanStatus,
  ServiceRow,
  ThemeMode,
} from './types';

const APPEARANCE_KEY = 'lanscan-appearance';

function loadSavedAppearance(): { palette: PaletteId; mode: ThemeMode } {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { palette?: string; mode?: string };
      const p: PaletteId = ['ocean', 'forest', 'sunset', 'violet'].includes(parsed.palette || '')
        ? (parsed.palette as PaletteId)
        : 'ocean';
      const m: ThemeMode = parsed.mode === 'light' ? 'light' : 'dark';
      return { palette: p, mode: m };
    }
  } catch {
    // ignore storage errors
  }
  return { palette: 'ocean', mode: 'dark' };
}

export default function App() {
  const initialAppearance = loadSavedAppearance();
  const [palette, setPalette] = useState<PaletteId>(initialAppearance.palette);
  const [mode, setMode] = useState<ThemeMode>(initialAppearance.mode);
  const [activeTab, setActiveTab] = useState<ActiveTab>('portal');

  const [authState, setAuthState] = useState<AuthState>({
    required: false,
    source: 'none',
    authenticated: true,
  });
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');

  const [portalState, setPortalState] = useState<PortalStateResponse>({
    groups: [],
    cards: [],
    suggestions: [],
    dismissed_count: 0,
  });
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [scans, setScans] = useState<ScanRow[]>([]);
  const [scanStatus, setScanStatus] = useState<ScanStatus>({
    running: false,
    scan_id: null,
    done: 0,
    total: 0,
    found: 0,
    error: '',
    targets: '',
    ports: '',
  });
  const [discoveryHosts, setDiscoveryHosts] = useState<DiscoveryHost[]>([]);
  const [discoveryStatus, setDiscoveryStatus] = useState<DiscoveryStatus>({
    running: false,
    run_id: null,
    done: 0,
    total: 0,
    responded: 0,
    range_text: '192.168.178.0-255',
  });
  const [settings, setSettings] = useState<LanSettings>({
    targets: '192.168.178.0/24',
    ports: '22,80,443,3000,5001,5055,8006,8080,8082,8083,8096,8123,8443,9443',
    timeout: 1.0,
    workers: 64,
    http: true,
    theme: 'ocean',
  });

  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<PortalCard | null>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [prefillScanHost, setPrefillScanHost] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 3600);
    return () => clearTimeout(id);
  }, [toast]);

  // Sync 8-theme attributes & Tailwind .dark class
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.palette = palette;
    root.dataset.theme = mode;
    root.classList.toggle('dark', mode === 'dark');
    try {
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ palette, mode }));
    } catch {
      // ignore storage errors
    }
  }, [palette, mode]);

  const loadAll = useCallback(async () => {
    try {
      const auth = await apiRequest<AuthState>('/api/auth/state');
      setAuthState(auth);
      if (auth.required && !auth.authenticated) {
        setLoading(false);
        return;
      }
      const [pState, svcRows, scanRows, sStatus, dHosts, dStatus, cfg] = await Promise.all([
        apiRequest<PortalStateResponse>('/api/portal/state'),
        apiRequest<ServiceRow[]>('/api/services'),
        apiRequest<ScanRow[]>('/api/scans'),
        apiRequest<ScanStatus>('/api/status'),
        apiRequest<DiscoveryHost[]>('/api/discovery/hosts'),
        apiRequest<DiscoveryStatus>('/api/discovery'),
        apiRequest<LanSettings>('/api/settings'),
      ]);
      setPortalState(pState);
      setServices(svcRows);
      setScans(scanRows);
      setScanStatus(sStatus);
      setDiscoveryHosts(dHosts);
      setDiscoveryStatus(dStatus);
      setSettings(cfg);
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Poll active scan or discovery job until finished
  useEffect(() => {
    if (!scanStatus.running && !discoveryStatus.running) return;
    const timer = setInterval(async () => {
      try {
        const [sStatus, dStatus] = await Promise.all([
          apiRequest<ScanStatus>('/api/status'),
          apiRequest<DiscoveryStatus>('/api/discovery'),
        ]);
        setScanStatus(sStatus);
        setDiscoveryStatus(dStatus);
        if (!sStatus.running && !dStatus.running) {
          await loadAll();
          notify('Netzwerk-Lauf abgeschlossen – neue Funde wurden aktualisiert.');
        }
      } catch {
        // ignore transient poll errors
      }
    }, 500);
    return () => clearInterval(timer);
  }, [scanStatus.running, discoveryStatus.running, loadAll, notify]);

  // Tastenkürzel: / Suche, R Aktualisieren, T Theme
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '/') {
        const s = document.querySelector<HTMLInputElement>('input[type=search]');
        if (s) {
          e.preventDefault();
          s.focus();
        }
      } else if (e.key === 'r' || e.key === 'R') {
        void loadAll();
      } else if (e.key === 't' || e.key === 'T') {
        setMode((m) => (m === 'dark' ? 'light' : 'dark'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loadAll]);

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoginError('');
    try {
      const res = await apiRequest<{ ok: boolean; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ password: loginPassword }),
      });
      setAuthToken(res.token);
      setLoginPassword('');
      await loadAll();
    } catch (err) {
      setLoginError((err as Error).message);
    }
  }

  async function handleLogout() {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    await loadAll();
  }

  // ---- Portal Actions ----
  async function handleSaveCard(payload: {
    id?: number;
    title: string;
    url: string;
    subtitle: string;
    group_id: number | null;
    icon: string;
    is_pinned: boolean;
    sort_order: number;
    notes: string;
  }) {
    if (payload.id) {
      await apiRequest(`/api/portal/cards/${payload.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      notify(`"${payload.title}" aktualisiert.`);
    } else {
      await apiRequest('/api/portal/cards', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      notify(`"${payload.title}" angelegt.`);
    }
    await loadAll();
  }

  async function handleDeleteCard(id: number) {
    await apiRequest(`/api/portal/cards/${id}`, { method: 'DELETE' });
    notify('Portal-Karte entfernt.');
    await loadAll();
  }

  async function handleTogglePin(card: PortalCard) {
    await apiRequest(`/api/portal/cards/${card.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        title: card.title,
        url: card.url,
        subtitle: card.subtitle,
        group_id: card.group_id,
        icon: card.icon,
        is_pinned: !card.is_pinned,
        sort_order: card.sort_order,
        notes: card.notes,
      }),
    });
    await loadAll();
  }

  async function handlePromoteSuggestion(s: PortalSuggestion) {
    await apiRequest('/api/portal/promote', {
      method: 'POST',
      body: JSON.stringify({ ip: s.ip, port: s.port }),
    });
    notify(`"${s.suggested_title}" als Portal-Karte übernommen.`);
    await loadAll();
  }

  async function handleDismissSuggestion(s: PortalSuggestion) {
    await apiRequest('/api/portal/dismiss', {
      method: 'POST',
      body: JSON.stringify({ ip: s.ip, port: s.port }),
    });
    await loadAll();
  }

  async function handleResetDismissed() {
    await apiRequest('/api/portal/dismiss/reset', { method: 'POST', body: '{}' });
    notify('Ignorierte Vorschläge wiederhergestellt.');
    await loadAll();
  }

  async function handleCreateGroup(name: string, icon: string) {
    await apiRequest('/api/portal/groups', {
      method: 'POST',
      body: JSON.stringify({ name, icon }),
    });
    notify(`Gruppe "${name}" angelegt.`);
    await loadAll();
  }

  async function handleDeleteGroup(id: number) {
    await apiRequest(`/api/portal/groups/${id}`, { method: 'DELETE' });
    notify('Gruppe gelöscht.');
    await loadAll();
  }

  // ---- Scanner & Discovery Actions ----
  async function handleStartScan(targets: string, ports: string) {
    await apiRequest('/api/scan', {
      method: 'POST',
      body: JSON.stringify({ targets, ports }),
    });
    const status = await apiRequest<ScanStatus>('/api/status');
    setScanStatus(status);
    notify(`Portscan gestartet für ${targets}.`);
  }

  async function handleStopScan() {
    await apiRequest('/api/stop', { method: 'POST', body: '{}' });
    notify('Scan wird gestoppt…');
  }

  async function handlePromoteFromScanner(ip: string, port: number) {
    await apiRequest('/api/portal/promote', {
      method: 'POST',
      body: JSON.stringify({ ip, port }),
    });
    notify(`Dienst ${ip}:${port} ins Portal übernommen.`);
    await loadAll();
  }

  async function handleSaveHostMeta(ip: string, name: string, tags: string, notes: string) {
    await apiRequest('/api/host', {
      method: 'POST',
      body: JSON.stringify({ ip, name, tags, notes }),
    });
    notify(`Host ${ip} gespeichert.`);
    await loadAll();
  }

  async function handleExportCsv() {
    try {
      const headers = new Headers();
      const token = getAuthToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
      const res = await fetch('/api/export.csv', { headers });
      if (!res.ok) throw new Error('CSV-Export fehlgeschlagen.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'lan-index.csv';
      a.click();
      URL.revokeObjectURL(url);
      notify('LAN-Index als CSV heruntergeladen.');
    } catch (err) {
      notify((err as Error).message);
    }
  }

  async function handleStartDiscovery(rangeText: string) {
    await apiRequest('/api/discovery', {
      method: 'POST',
      body: JSON.stringify({ range_text: rangeText }),
    });
    const status = await apiRequest<DiscoveryStatus>('/api/discovery');
    setDiscoveryStatus(status);
    notify(`Host-Discovery gestartet für ${rangeText}.`);
  }

  async function handleStopDiscovery() {
    await apiRequest('/api/discovery/stop', { method: 'POST', body: '{}' });
    notify('Discovery wird gestoppt…');
  }

  function jumpToScanHost(ip: string) {
    setPrefillScanHost(ip);
    setActiveTab('scanner');
  }

  // ---- Login Screen falls Passwortschutz aktiv ----
  if (authState.required && !authState.authenticated) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--bg)] px-4 py-8">
        <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <div className="mb-5 flex items-center justify-between">
            <span className="text-lg font-bold tracking-tight text-[var(--text)]">hAI.LANPortal</span>
            <AppearanceControls
              palette={palette}
              mode={mode}
              onPaletteChange={setPalette}
              onModeToggle={() => setMode((m) => (m === 'dark' ? 'light' : 'dark'))}
            />
          </div>
          <div className="mb-4 flex items-center gap-2 text-sm text-[var(--text-muted)]">
            <Lock className="h-4 w-4 text-[var(--accent)]" />
            <span>Administrator-Anmeldung</span>
          </div>
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <input
              type="password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              required
              autoComplete="current-password"
              placeholder="Passwort eingeben"
              className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            {loginError && (
              <p role="alert" className="text-xs text-[var(--status-err)]">
                {loginError}
              </p>
            )}
            <button
              type="submit"
              className="h-11 w-full rounded-xl bg-[var(--accent)] text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
            >
              Anmelden
            </button>
          </form>
        </div>
      </div>
    );
  }

  const NAV_ITEMS: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'portal', label: 'Portal', icon: <LayoutGrid className="h-5 w-5" /> },
    { id: 'scanner', label: 'Scanner', icon: <Radar className="h-5 w-5" /> },
    { id: 'discovery', label: 'Discovery', icon: <Compass className="h-5 w-5" /> },
    { id: 'devices', label: 'Geräte', icon: <Cpu className="h-5 w-5" /> },
    { id: 'tools', label: 'Tools', icon: <Wrench className="h-5 w-5" /> },
    { id: 'admin', label: 'Admin', icon: <Settings className="h-5 w-5" /> },
  ];

  // Archivierte (nicht mehr erreichbare) Funde zählen nicht zum aktiven Index
  const archivedCount = services.filter((s) => s.status_delta === 'stale').length;
  const activeServiceCount = services.length - archivedCount;

  const pageMeta: Record<ActiveTab, { title: string; summary: string }> = {
    portal: {
      title: 'LAN-Portal',
      summary: `${portalState.cards.length} Karten · ${portalState.groups.length} Gruppen · ${portalState.suggestions.length} neue Scan-Funde`,
    },
    scanner: {
      title: 'LANSCAN Port-Index',
      summary: `${activeServiceCount} erreichbare Dienste · ${archivedCount} im Archiv · ${scans.length} gespeicherte Läufe`,
    },
    discovery: {
      title: 'Host-Discovery',
      summary: `${discoveryHosts.filter((h) => h.responded).length} aktive Hosts · Bereich ${discoveryStatus.range_text}`,
    },
    devices: {
      title: 'Geräte',
      summary: 'Online-Monitor · Typen und Labels · Verlauf · Alarme',
    },
    tools: {
      title: 'Werkzeuge',
      summary: 'DNS · Subnetz · Ping · Export · Metriken',
    },
    admin: {
      title: 'Administration',
      summary: 'Standardwerte · Netzwerk-Erkennung · Backup · Daten bereinigen',
    },
  };

  function handlePrimaryAction() {
    if (activeTab === 'portal') {
      setEditingCard(null);
      setCardModalOpen(true);
    } else if (activeTab === 'scanner') {
      setPrefillScanHost(settings.targets);
    } else if (activeTab === 'discovery') {
      handleStartDiscovery(discoveryStatus.range_text || '192.168.178.0-255');
    } else {
      setActiveTab('portal');
    }
  }

  const primaryActionLabel =
    activeTab === 'portal'
      ? 'Neue Karte'
      : activeTab === 'scanner'
        ? 'Schnell-Scan'
        : activeTab === 'discovery'
          ? 'Hosts suchen'
          : 'Zum Portal';

  return (
    <div className="min-h-dvh text-[var(--text)]">
      {/* Strikter 3-Zonen Desktop Header / Kompakter 56px Mobile Header mit Glas-Effekt */}
      <header
        className="sticky top-0 z-30 border-b border-[var(--border)] backdrop-blur-xl"
        style={{ backgroundColor: 'var(--header-bg)' }}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:h-16 sm:px-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('portal')}
            className="font-display inline-flex items-center gap-2.5 text-left text-base font-bold tracking-tight text-[var(--text)] whitespace-nowrap shrink-0 sm:text-lg"
          >
            <span
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm"
              aria-hidden="true"
            >
              <LayoutGrid className="h-4 w-4" />
            </span>
            hAI.LANPortal
          </button>

          {/* Zone 2: einzeilige Nav-Links (Desktop) */}
          <nav className="hidden items-center gap-6 md:flex" aria-label="Hauptnavigation">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-[var(--text)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[17px] h-0.5 rounded-full bg-[var(--accent)]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 kontextuelle Primäraktion */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handlePrimaryAction}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-fg)] shadow-sm transition-all duration-150 hover:bg-[var(--accent-hover)] active:scale-[0.98] whitespace-nowrap shrink-0 sm:px-4 sm:text-sm"
            >
              {activeTab === 'portal' && <Plus className="h-4 w-4" />}
              {primaryActionLabel}
            </button>
          </div>
        </div>
      </header>

      {/* Hauptbereich */}
      <main className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6 md:pb-14 md:pt-8">
        {/* Workspace Sub-Header: Seitentitel, ungerahmte Metadaten & 8-Theme-Swatches */}
        <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
              {pageMeta[activeTab].title}
            </h1>
            <p className="font-mono-tabular mt-1 text-xs text-[var(--text-muted)]">
              {pageMeta[activeTab].summary}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <AppearanceControls
              palette={palette}
              mode={mode}
              onPaletteChange={setPalette}
              onModeToggle={() => setMode((m) => (m === 'dark' ? 'light' : 'dark'))}
            />
            {authState.required && (
              <button
                type="button"
                onClick={handleLogout}
                title="Abmelden"
                aria-label="Abmelden"
                className="surface-card flex h-10 w-10 items-center justify-center rounded-2xl text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Status-Toast */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 rounded-2xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-4 py-3 text-xs font-medium text-[var(--text)] backdrop-blur-sm"
          >
            {toast}
          </div>
        )}

        {(activeTab === 'scanner' || activeTab === 'discovery' || activeTab === 'devices') && <EnvBanner />}

        {/* Aktive Ansicht */}
        {activeTab === 'portal' && (
          <PortalView
            portalState={portalState}
            totalServices={activeServiceCount}
            loading={loading}
            onOpenNewCard={() => {
              setEditingCard(null);
              setCardModalOpen(true);
            }}
            onEditCard={(card) => {
              setEditingCard(card);
              setCardModalOpen(true);
            }}
            onTogglePin={handleTogglePin}
            onPromoteSuggestion={handlePromoteSuggestion}
            onDismissSuggestion={handleDismissSuggestion}
            onResetDismissed={handleResetDismissed}
            onOpenGroups={() => setGroupModalOpen(true)}
            onJumpToScanHost={jumpToScanHost}
            onJumpToScanner={() => setActiveTab('scanner')}
          />
        )}

        {activeTab === 'scanner' && (
          <>
            <ProfilesPanel running={scanStatus.running} onStart={handleStartScan} />
            <ScanEta status={scanStatus} scans={scans} />
            <ScannerView
              services={services}
              scans={scans}
              scanStatus={scanStatus}
              settings={settings}
              prefillHost={prefillScanHost}
              onConsumePrefill={() => setPrefillScanHost(null)}
              onStartScan={handleStartScan}
              onStopScan={handleStopScan}
              onPromoteService={handlePromoteFromScanner}
              onSaveHostMeta={handleSaveHostMeta}
              onExportCsv={handleExportCsv}
            />
          </>
        )}

        {activeTab === 'discovery' && (
          <DiscoveryView
            hosts={discoveryHosts}
            status={discoveryStatus}
            onStartDiscovery={handleStartDiscovery}
            onStopDiscovery={handleStopDiscovery}
            onJumpToPortscan={jumpToScanHost}
          />
        )}

        {activeTab === 'devices' && <DevicesView />}

        {activeTab === 'tools' && <ToolsView />}

        {activeTab === 'admin' && (
          <AdminView
            settings={settings}
            onSaveSettings={async (next) => {
              await apiRequest('/api/settings', {
                method: 'POST',
                body: JSON.stringify(next),
              });
              setSettings(next);
              notify('LANSCAN-Einstellungen gespeichert.');
            }}
            onRestoreBackup={async (json) => {
              const res = await apiRequest<{ ok: boolean; imported: number }>('/api/portal/restore', {
                method: 'POST',
                body: JSON.stringify(json),
              });
              await loadAll();
              return res.imported;
            }}
            onNotify={notify}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar (Thumb Zone, Glas-Optik, 64px inkl. safe-area) */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border)] backdrop-blur-xl pb-safe md:hidden"
        style={{ backgroundColor: 'var(--header-bg)' }}
      >
        <div className="grid h-14 grid-cols-6 items-center">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {active && (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-[var(--accent)]" />
                )}
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      <CardModal
        open={cardModalOpen}
        card={editingCard}
        groups={portalState.groups}
        onClose={() => setCardModalOpen(false)}
        onSave={handleSaveCard}
        onDelete={handleDeleteCard}
      />

      <GroupModal
        open={groupModalOpen}
        groups={portalState.groups}
        onClose={() => setGroupModalOpen(false)}
        onCreate={handleCreateGroup}
        onDelete={handleDeleteGroup}
      />
    </div>
  );
}
