export type PaletteId = 'ocean' | 'forest' | 'sunset' | 'violet';
export type ThemeMode = 'dark' | 'light';
export type ActiveTab = 'portal' | 'scanner' | 'discovery' | 'devices' | 'tools' | 'admin';

export interface PortalGroup {
  id: number;
  name: string;
  icon: string;
  sort_order: number;
  collapsed: number;
}

export interface PortalCard {
  id: number;
  title: string;
  url: string;
  subtitle: string;
  group_id: number | null;
  icon: string;
  source_ip: string;
  source_port: number | null;
  is_pinned: number;
  sort_order: number;
  notes: string;
  created_at: string;
  updated_at: string;
  live_http_status: number | null;
  live_last_seen: string | null;
  live_title: string | null;
  live_service: string | null;
  live_delta: string | null;
  host_name: string | null;
}

export interface PortalSuggestion {
  ip: string;
  port: number;
  service: string;
  url: string;
  title: string;
  http_status: number | null;
  server: string;
  first_seen: string;
  last_seen: string;
  status_delta: string;
  host_name: string;
  suggested_title: string;
  suggested_url: string;
  suggested_group: string;
  suggested_icon: string;
}

export interface PortalStateResponse {
  groups: PortalGroup[];
  cards: PortalCard[];
  suggestions: PortalSuggestion[];
  dismissed_count: number;
}

export interface ServiceRow {
  ip: string;
  port: number;
  service: string;
  url: string;
  title: string;
  http_status: number | null;
  server: string;
  first_seen: string;
  last_seen: string;
  scan_id: number | null;
  status_delta: string;
  host_name: string;
  host_tags: string;
  host_notes: string;
  portal_card_id: number | null;
}

export interface ScanRow {
  id: number;
  started: string;
  finished: string | null;
  targets: string;
  ports: string;
  state: string;
  error: string;
  found: number;
}

export interface ScanStatus {
  running: boolean;
  scan_id: number | null;
  done: number;
  total: number;
  found: number;
  error: string;
  targets: string;
  ports: string;
}

export interface DiscoveryHost {
  ip: string;
  first_seen: string;
  last_seen: string;
  last_checked: string;
  last_run: number | null;
  evidence: string;
  probe_port: number | null;
  responded: number;
  host_name: string;
  open_ports: number;
}

export interface DiscoveryStatus {
  running: boolean;
  run_id: number | null;
  done: number;
  total: number;
  responded: number;
  range_text: string;
}

export interface LanSettings {
  targets: string;
  ports: string;
  timeout: number;
  workers: number;
  http: boolean;
  theme: 'ocean' | 'dark' | 'light';
  arp?: boolean;
  reverse_dns?: boolean;
  discovery_ports?: string;
}

export interface AdminInfo {
  counts: {
    services: number;
    scans: number;
    discovery_hosts: number;
    hosts: number;
    cards: number;
  };
  demo: { hosts: number; cards: number; services: number };
  arp: { readable: boolean; entries: number };
  interfaces: Array<{ name: string; address: string }>;
  busy: boolean;
}

export interface AuthState {
  required: boolean;
  source: 'env' | 'db' | 'none';
  authenticated: boolean;
}

export interface DockerBundleFile {
  relPath: string;
  label: string;
  description: string;
  content: string;
}

export interface DeviceRow {
  ip: string;
  kind: string;
  label: string;
  mac: string;
  vendor: string;
  known: number;
  watch: number;
  online: number;
  first_seen: string;
  last_seen: string;
  last_change: string;
  host_name: string;
  host_tags: string;
  open_ports: number;
}

export interface HostEvent {
  ip: string;
  ts: string;
  kind: string;
}

export interface MonitorState {
  last_run: string;
  duration_ms: number;
  checked: number;
  online: number;
  busy: boolean;
  settings: {
    monitor_enabled: boolean;
    monitor_interval: number;
    retention_hours: number;
    monitor_ports: string;
  };
}

export interface ScanProfile {
  id: number;
  name: string;
  targets: string;
  ports: string;
}

export interface EnvCheck {
  ok: boolean;
  interfaces: Array<{ name: string; address: string; allowed: boolean }>;
  arp: { readable: boolean; entries: number };
  warnings: string[];
}
