import {
  Activity,
  Cpu,
  Database,
  Folder,
  Globe,
  HardDrive,
  Home,
  Layers,
  Lock,
  Radio,
  Router,
  Server,
  Shield,
  Terminal,
  Tv,
  Wrench,
} from 'lucide-react';

export const ICON_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'server', label: 'Server' },
  { id: 'router', label: 'Router / Netz' },
  { id: 'home', label: 'Smart Home' },
  { id: 'shield', label: 'DNS / Schutz' },
  { id: 'hard-drive', label: 'NAS / Speicher' },
  { id: 'cpu', label: 'KI / Compute' },
  { id: 'tv', label: 'Medien' },
  { id: 'globe', label: 'Web-App' },
  { id: 'layers', label: 'Container' },
  { id: 'lock', label: 'Tresor / Auth' },
  { id: 'terminal', label: 'Terminal / SSH' },
  { id: 'database', label: 'Datenbank' },
  { id: 'folder', label: 'Dateien' },
  { id: 'activity', label: 'Monitoring' },
  { id: 'radio', label: 'IoT / Funk' },
  { id: 'wrench', label: 'Werkzeug' },
];

export function ServiceIcon({ name, className = 'w-5 h-5' }: { name: string; className?: string }) {
  switch (name) {
    case 'server':
      return <Server className={className} />;
    case 'router':
      return <Router className={className} />;
    case 'home':
      return <Home className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'hard-drive':
      return <HardDrive className={className} />;
    case 'cpu':
      return <Cpu className={className} />;
    case 'tv':
      return <Tv className={className} />;
    case 'layers':
      return <Layers className={className} />;
    case 'lock':
      return <Lock className={className} />;
    case 'terminal':
      return <Terminal className={className} />;
    case 'database':
      return <Database className={className} />;
    case 'folder':
      return <Folder className={className} />;
    case 'activity':
      return <Activity className={className} />;
    case 'radio':
      return <Radio className={className} />;
    case 'wrench':
      return <Wrench className={className} />;
    default:
      return <Globe className={className} />;
  }
}
