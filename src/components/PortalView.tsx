import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  FolderCog,
  Grid2x2,
  LayoutGrid,
  LayoutPanelTop,
  List,
  Pencil,
  Pin,
  Plus,
  Radar,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { extractHostPort, formatRelativeDe, safeHref } from '../lib/api';
import type { PortalCard, PortalGroup, PortalStateResponse, PortalSuggestion } from '../types';
import { ServiceIcon } from './ServiceIcon';

export type PortalViewMode = 'cards' | 'grid' | 'tiles' | 'list' | 'compact' | 'detail' | 'bento';

const VIEW_MODE_STORAGE_KEY = 'lanportal-view-mode';

const ALL_VIEW_MODES: PortalViewMode[] = ['cards', 'grid', 'tiles', 'list', 'compact', 'detail', 'bento'];

function loadSavedViewMode(): PortalViewMode {
  try {
    const saved = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (saved && (ALL_VIEW_MODES as string[]).includes(saved)) {
      return saved as PortalViewMode;
    }
  } catch {
    // ignore storage errors
  }
  return 'cards';
}

interface PortalViewProps {
  portalState: PortalStateResponse;
  totalServices: number;
  loading: boolean;
  onOpenNewCard: () => void;
  onEditCard: (card: PortalCard) => void;
  onTogglePin: (card: PortalCard) => Promise<void>;
  onPromoteSuggestion: (s: PortalSuggestion) => Promise<void>;
  onDismissSuggestion: (s: PortalSuggestion) => Promise<void>;
  onResetDismissed: () => Promise<void>;
  onOpenGroups: () => void;
  onJumpToScanHost: (ip: string) => void;
  onJumpToScanner: () => void;
}

const VIEW_OPTIONS: Array<{ id: PortalViewMode; label: string; shortLabel: string; hint: string }> = [
  { id: 'cards', label: 'Karten', shortLabel: 'Karten', hint: 'Große Karten, bis 4 Spalten' },
  { id: 'grid', label: 'Grid', shortLabel: 'Grid', hint: 'Karten im 3-Spalten-Raster' },
  { id: 'tiles', label: 'App-Kacheln', shortLabel: 'Kacheln', hint: 'Launcher-Kacheln' },
  { id: 'list', label: 'Liste', shortLabel: 'Liste', hint: 'Zeilen mit Details' },
  { id: 'compact', label: 'Kompakt', shortLabel: 'Kompakt', hint: 'Dichte Einzeiler im Raster' },
  { id: 'detail', label: '3 Zeilen', shortLabel: '3 Zeilen', hint: 'Titel, Beschreibung und Adresse je Eintrag' },
  { id: 'bento', label: 'Bento-Fokus', shortLabel: 'Bento', hint: 'Favoriten groß hervorgehoben' },
];

export function PortalView({
  portalState,
  totalServices,
  loading,
  onOpenNewCard,
  onEditCard,
  onTogglePin,
  onPromoteSuggestion,
  onDismissSuggestion,
  onResetDismissed,
  onOpenGroups,
  onJumpToScanHost,
  onJumpToScanner,
}: PortalViewProps) {
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<PortalViewMode>(loadSavedViewMode);
  const [suggestionsOpen, setSuggestionsOpen] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  const { groups, cards, suggestions, dismissed_count } = portalState;
  const pinnedCount = useMemo(() => cards.filter((c) => c.is_pinned).length, [cards]);

  const groupMap = useMemo(() => {
    const m = new Map<number, PortalGroup>();
    for (const g of groups) m.set(g.id, g);
    return m;
  }, [groups]);

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cards.filter((c) => {
      if (activeFilter === 'pinned' && !c.is_pinned) return false;
      if (activeFilter !== 'all' && activeFilter !== 'pinned') {
        if (String(c.group_id ?? 'ungrouped') !== activeFilter) return false;
      }
      if (!q) return true;
      const gName = c.group_id ? groupMap.get(c.group_id)?.name ?? '' : '';
      return `${c.title} ${c.subtitle} ${c.url} ${c.source_ip} ${c.source_port ?? ''} ${c.notes} ${gName}`
        .toLowerCase()
        .includes(q);
    });
  }, [cards, activeFilter, search, groupMap]);

  const pinnedCards = useMemo(
    () => (activeFilter === 'all' && !search.trim() ? filteredCards.filter((c) => c.is_pinned) : []),
    [filteredCards, activeFilter, search]
  );

  const groupedSections = useMemo(() => {
    const bucket = new Map<string, { label: string; icon: string; order: number; items: PortalCard[] }>();
    const list =
      activeFilter === 'all' && !search.trim() && viewMode !== 'bento'
        ? filteredCards.filter((c) => !c.is_pinned)
        : filteredCards;

    for (const card of list) {
      const grp = card.group_id ? groupMap.get(card.group_id) : undefined;
      const key = grp ? String(grp.id) : 'ungrouped';
      if (!bucket.has(key)) {
        bucket.set(key, {
          label: grp ? grp.name : 'Allgemein',
          icon: grp ? grp.icon : 'layers',
          order: grp ? grp.sort_order : 999,
          items: [],
        });
      }
      bucket.get(key)!.items.push(card);
    }

    return Array.from(bucket.values()).sort((a, b) => a.order - b.order);
  }, [filteredCards, activeFilter, search, groupMap, viewMode]);

  function getCardMetaLine(card: PortalCard, compact = false): string {
    const parts: string[] = [];
    if (card.source_ip) {
      parts.push(`${card.source_ip}${card.source_port ? `:${card.source_port}` : ''}`);
    } else {
      parts.push(extractHostPort(card.url));
    }
    if (!compact && card.live_http_status) {
      parts.push(`HTTP ${card.live_http_status}`);
    }
    if (!compact && card.live_last_seen) {
      parts.push(formatRelativeDe(card.live_last_seen));
    }
    return parts.join(' · ');
  }

  function renderViewIcon(id: PortalViewMode) {
    switch (id) {
      case 'cards':
        return <LayoutGrid className="h-4 w-4" />;
      case 'tiles':
        return <Grid2x2 className="h-4 w-4" />;
      case 'list':
        return <List className="h-4 w-4" />;
      case 'bento':
        return <LayoutPanelTop className="h-4 w-4" />;
      default:
        return null;
    }
  }

  // 1. Standard Komfort-Karte (Mobile-first + Desktop)
  function renderStandardCard(card: PortalCard) {
    return (
      <article
        key={card.id}
        className="surface-card surface-card-interactive group relative flex flex-col justify-between rounded-3xl p-4 sm:p-5"
      >
        <div className="flex items-start gap-3.5">
          <a
            href={safeHref(card.url)}
            target="_blank"
            rel="noopener noreferrer"
            className="icon-tile flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-[var(--accent)] transition-transform duration-150 group-hover:scale-[1.04]"
            aria-label={`${card.title} öffnen`}
          >
            <ServiceIcon name={card.icon} className="h-5 w-5" />
          </a>

          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <a
                href={safeHref(card.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-display min-w-0 flex-1 text-[16px] font-semibold leading-snug tracking-tight text-[var(--text)] transition-colors hover:text-[var(--accent)]"
              >
                <span className="line-clamp-1">{card.title}</span>
              </a>
              <a
                href={safeHref(card.url)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${card.title} in neuem Tab öffnen`}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] transition-all duration-150 hover:bg-[var(--bg)] hover:text-[var(--accent)] group-hover:text-[var(--accent)]"
              >
                <ArrowUpRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </a>
            </div>
            <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-[var(--text-muted)]">
              {card.subtitle || card.notes || card.url}
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
          <span className="font-mono-tabular truncate text-[12px] text-[var(--text-muted)]">
            {getCardMetaLine(card)}
          </span>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => onTogglePin(card)}
              title={card.is_pinned ? 'Favorit lösen' : 'Als Favorit anpinnen'}
              aria-label={card.is_pinned ? `${card.title} lösen` : `${card.title} anpinnen`}
              className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                card.is_pinned
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]'
              }`}
            >
              <Pin className="h-4 w-4" />
            </button>

            {card.source_ip && (
              <button
                type="button"
                onClick={() => onJumpToScanHost(card.source_ip)}
                title={`${card.source_ip} in LANSCAN scannen`}
                aria-label={`${card.source_ip} scannen`}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--accent)]"
              >
                <Radar className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onEditCard(card)}
              title="Karte bearbeiten"
              aria-label={`${card.title} bearbeiten`}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)]"
            >
              <Pencil className="h-4 w-4" />
            </button>
          </div>
        </div>
      </article>
    );
  }

  // 2. App-Kacheln (Mobile Homescreen / Launcher-Style)
  function renderTileCard(card: PortalCard) {
    return (
      <article
        key={card.id}
        className="surface-card surface-card-interactive group relative flex flex-col items-center rounded-3xl p-4 text-center"
      >
        <div className="absolute right-2 top-2 flex items-center">
          <button
            type="button"
            onClick={() => onEditCard(card)}
            aria-label={`${card.title} bearbeiten`}
            title="Bearbeiten"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] opacity-80 transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)] sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onTogglePin(card)}
          aria-label={card.is_pinned ? `${card.title} lösen` : `${card.title} anpinnen`}
          title={card.is_pinned ? 'Angepinnt' : 'Anpinnen'}
          className={`absolute left-2 top-2 flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
            card.is_pinned
              ? 'text-[var(--accent)]'
              : 'text-[var(--text-muted)] opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:text-[var(--text)]'
          }`}
        >
          <Pin className="h-3.5 w-3.5" />
        </button>

        <a
          href={safeHref(card.url)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-full flex-col items-center pt-4 pb-1"
        >
          <span className="icon-tile flex h-14 w-14 items-center justify-center rounded-2xl text-[var(--accent)] transition-transform duration-150 group-hover:scale-105">
            <ServiceIcon name={card.icon} className="h-6 w-6" />
          </span>
          <span className="font-display mt-3 line-clamp-1 w-full text-[15px] font-semibold tracking-tight text-[var(--text)] group-hover:text-[var(--accent)]">
            {card.title}
          </span>
          <span className="font-mono-tabular mt-1 line-clamp-1 w-full text-[11px] text-[var(--text-muted)]">
            {getCardMetaLine(card, true)}
          </span>
        </a>
      </article>
    );
  }

  // 3. Mobile Tap-Liste (kompakte Zeilen mit voller Breite & 68px Höhe)
  function renderListGroup(items: PortalCard[]) {
    return (
      <div className="surface-card divide-y divide-[var(--border)] overflow-hidden rounded-3xl">
        {items.map((card) => (
          <div
            key={card.id}
            className="group flex min-h-[68px] items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-hover)] sm:px-5"
          >
            <a
              href={safeHref(card.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-w-0 flex-1 items-center gap-3.5"
            >
              <span className="icon-tile flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[var(--accent)]">
                <ServiceIcon name={card.icon} className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-display truncate text-[15px] font-semibold tracking-tight text-[var(--text)] group-hover:text-[var(--accent)]">
                    {card.title}
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--accent)]" />
                </div>
                <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                  {card.subtitle || card.notes || card.url}
                </p>
                <p className="font-mono-tabular mt-0.5 truncate text-[11px] text-[var(--text-muted)]/85">
                  {getCardMetaLine(card)}
                </p>
              </div>
            </a>

            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => onTogglePin(card)}
                aria-label={card.is_pinned ? `${card.title} lösen` : `${card.title} anpinnen`}
                className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                  card.is_pinned
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]'
                }`}
              >
                <Pin className="h-4 w-4" />
              </button>
              {card.source_ip && (
                <button
                  type="button"
                  onClick={() => onJumpToScanHost(card.source_ip)}
                  aria-label={`${card.source_ip} scannen`}
                  className="hidden h-11 w-11 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--accent)] sm:flex"
                >
                  <Radar className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onEditCard(card)}
                aria-label={`${card.title} bearbeiten`}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)]"
              >
                <Pencil className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  }

  // 3b. Kompakt: dichte Einzeiler im Raster
  function renderCompactCard(card: PortalCard) {
    return (
      <div
        key={card.id}
        className="surface-card group flex items-center justify-between gap-2 rounded-xl px-3 py-2 transition-colors hover:bg-[var(--surface-hover)]"
      >
        <a
          href={safeHref(card.url)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-w-0 flex-1 items-center gap-2.5"
        >
          <span className="icon-tile flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--accent)]">
            <ServiceIcon name={card.icon} className="h-4 w-4" />
          </span>
          <span className="truncate text-sm font-semibold text-[var(--text)] group-hover:text-[var(--accent)]">
            {card.title}
          </span>
          <span className="font-mono-tabular hidden truncate text-[11px] text-[var(--text-muted)] sm:inline">
            {getCardMetaLine(card, true)}
          </span>
        </a>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => onTogglePin(card)}
            aria-label={card.is_pinned ? `${card.title} lösen` : `${card.title} anpinnen`}
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
              card.is_pinned
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]'
            }`}
          >
            <Pin className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onEditCard(card)}
            aria-label={`${card.title} bearbeiten`}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)]"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  // 3c. Drei Zeilen je Eintrag: Titel, Beschreibung, Adresse mit Status
  function renderDetailCard(card: PortalCard) {
    return (
      <article
        key={card.id}
        className="surface-card group flex items-start justify-between gap-3 rounded-2xl p-4 transition-colors hover:bg-[var(--surface-hover)]"
      >
        <a
          href={safeHref(card.url)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-w-0 flex-1 items-start gap-3"
        >
          <span className="icon-tile flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--accent)]">
            <ServiceIcon name={card.icon} className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="truncate text-sm font-semibold text-[var(--text)] group-hover:text-[var(--accent)]">
              {card.title}
            </p>
            <p className="truncate text-xs text-[var(--text-muted)]">
              {card.subtitle || card.notes || card.url}
            </p>
            <p className="font-mono-tabular truncate text-[11px] text-[var(--text-muted)]/85">
              {getCardMetaLine(card)}
            </p>
          </div>
        </a>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => onTogglePin(card)}
            aria-label={card.is_pinned ? `${card.title} lösen` : `${card.title} anpinnen`}
            className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
              card.is_pinned
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]'
            }`}
          >
            <Pin className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onEditCard(card)}
            aria-label={`${card.title} bearbeiten`}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)]"
          >
            <Pencil className="h-4 w-4" />
          </button>
        </div>
      </article>
    );
  }

  // 4. Bento-Fokus Ansicht (Favoriten prominent hervorgehoben, übrige kompakt drumherum)
  function renderBentoGrid(items: PortalCard[]) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((card) => {
          const featured = Boolean(card.is_pinned);
          const groupLabel = card.group_id ? groupMap.get(card.group_id)?.name : 'Allgemein';
          return (
            <article
              key={card.id}
              className={`surface-card surface-card-interactive group relative flex flex-col justify-between rounded-3xl p-5 ${
                featured ? 'sm:col-span-2' : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <a
                      href={safeHref(card.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`icon-tile flex shrink-0 items-center justify-center rounded-2xl text-[var(--accent)] transition-transform duration-150 group-hover:scale-105 ${
                        featured ? 'h-14 w-14' : 'h-11 w-11'
                      }`}
                    >
                      <ServiceIcon name={card.icon} className={featured ? 'h-6 w-6' : 'h-5 w-5'} />
                    </a>
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-[var(--text-muted)]">
                        {groupLabel}
                        {featured ? ' · Favorit' : ''}
                      </p>
                      <a
                        href={safeHref(card.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`font-display block truncate font-semibold tracking-tight text-[var(--text)] group-hover:text-[var(--accent)] ${
                          featured ? 'text-lg' : 'text-[15px]'
                        }`}
                      >
                        {card.title}
                      </a>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => onTogglePin(card)}
                      aria-label={card.is_pinned ? `${card.title} lösen` : `${card.title} anpinnen`}
                      className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
                        featured
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditCard(card)}
                      aria-label={`${card.title} bearbeiten`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <p className={`mt-3 text-[13px] leading-relaxed text-[var(--text-muted)] ${featured ? 'line-clamp-2' : 'line-clamp-1'}`}>
                  {card.subtitle || card.notes || card.url}
                </p>

                {featured && card.notes && card.subtitle && (
                  <p className="mt-1.5 line-clamp-1 text-xs text-[var(--text-muted)]/80">
                    {card.notes}
                  </p>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                <span className="font-mono-tabular truncate text-xs text-[var(--text-muted)]">
                  {getCardMetaLine(card)}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {card.source_ip && (
                    <button
                      type="button"
                      onClick={() => onJumpToScanHost(card.source_ip)}
                      aria-label={`${card.source_ip} scannen`}
                      className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--accent)]"
                    >
                      <Radar className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <a
                    href={safeHref(card.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex h-9 items-center gap-1 rounded-xl px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      featured
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]'
                        : 'border border-[var(--border)] text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                    }`}
                  >
                    Öffnen
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    );
  }

  function renderCollection(items: PortalCard[]) {
    if (viewMode === 'list') return renderListGroup(items);
    if (viewMode === 'tiles') {
      return (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {items.map(renderTileCard)}
        </div>
      );
    }
    if (viewMode === 'grid') {
      return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map(renderStandardCard)}
        </div>
      );
    }
    if (viewMode === 'compact') {
      return (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {items.map(renderCompactCard)}
        </div>
      );
    }
    if (viewMode === 'detail') {
      return (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {items.map(renderDetailCard)}
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {items.map(renderStandardCard)}
      </div>
    );
  }

  return (
    <div className="space-y-6 sm:space-y-7">
      {/* Kompakte architektonische KPI-Leiste */}
      <section
        aria-label="Netzwerk-Kennzahlen"
        className="surface-card grid grid-cols-2 divide-x divide-y divide-[var(--border)] overflow-hidden rounded-3xl sm:grid-cols-4 sm:divide-y-0"
      >
        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-[var(--text-muted)]">Portal-Karten</p>
          <p className="font-mono-tabular mt-1 text-2xl font-semibold tracking-tight text-[var(--text)]">
            {cards.length}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{pinnedCount} angepinnt</p>
        </div>

        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-[var(--text-muted)]">Kategorien</p>
          <p className="font-mono-tabular mt-1 text-2xl font-semibold tracking-tight text-[var(--text)]">
            {groups.length}
          </p>
          <button
            type="button"
            onClick={onOpenGroups}
            className="mt-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
          >
            Gruppen verwalten
          </button>
        </div>

        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-[var(--text-muted)]">Neue Scan-Funde</p>
          <p className="font-mono-tabular mt-1 text-2xl font-semibold tracking-tight text-[var(--accent)]">
            {suggestions.length}
          </p>
          <button
            type="button"
            onClick={() => setSuggestionsOpen(true)}
            className="mt-0.5 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            {suggestions.length > 0 ? 'Vorschläge ansehen' : 'Alles einsortiert'}
          </button>
        </div>

        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-[var(--text-muted)]">LANSCAN-Index</p>
          <p className="font-mono-tabular mt-1 text-2xl font-semibold tracking-tight text-[var(--text)]">
            {totalServices}
          </p>
          <button
            type="button"
            onClick={onJumpToScanner}
            className="mt-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
          >
            Scanner öffnen →
          </button>
        </div>
      </section>

      {/* Einklappbare Vorschlagsleiste für neue LANSCAN-Funde */}
      {(suggestions.length > 0 || dismissed_count > 0) && (
        <section
          aria-label="Neue Scan-Funde aus LANSCAN"
          className="surface-card overflow-hidden rounded-3xl"
        >
          <button
            type="button"
            onClick={() => setSuggestionsOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--surface-hover)] sm:px-5"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              {suggestionsOpen ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              )}
              <div className="min-w-0">
                <span className="font-display text-sm font-semibold text-[var(--text)]">
                  Neue Funde aus LANSCAN ({suggestions.length})
                </span>
                <span className="ml-2.5 hidden text-xs text-[var(--text-muted)] sm:inline">
                  {suggestions.length > 0
                    ? 'Mit einem Klick ins Portal übernehmen'
                    : 'Alle erkannten Dienste sind einsortiert'}
                </span>
              </div>
            </div>

            {dismissed_count > 0 && (
              <span className="font-mono-tabular shrink-0 text-xs text-[var(--text-muted)]">
                {dismissed_count} ignoriert
              </span>
            )}
          </button>

          {suggestionsOpen && (
            <div className="border-t border-[var(--border)] bg-[var(--surface-subtle)]/55 px-4 pb-3 pt-1 sm:px-5">
              {suggestions.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs text-[var(--text-muted)]">
                  <span>Aktuell keine offenen Vorschläge.</span>
                  {dismissed_count > 0 && (
                    <button
                      type="button"
                      onClick={onResetDismissed}
                      className="inline-flex min-h-[36px] items-center gap-1.5 font-medium text-[var(--accent)] hover:underline"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Ignorierte wiederherstellen
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {suggestions.map((s) => {
                    const key = `${s.ip}:${s.port}`;
                    const isBusy = busyKey === key;
                    return (
                      <div
                        key={key}
                        className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="icon-tile flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--accent)]">
                            <ServiceIcon name={s.suggested_icon} className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[var(--text)]">
                              {s.suggested_title}
                            </p>
                            <p className="font-mono-tabular truncate text-xs text-[var(--text-muted)]">
                              {s.ip}:{s.port} · {s.suggested_group}
                              {s.http_status ? ` · HTTP ${s.http_status}` : ` · ${s.service.toUpperCase()}`}
                              {s.server ? ` · ${s.server}` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyKey(key);
                              try {
                                await onPromoteSuggestion(s);
                              } finally {
                                setBusyKey(null);
                              }
                            }}
                            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50 whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Als Karte
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyKey(key);
                              try {
                                await onDismissSuggestion(s);
                              } finally {
                                setBusyKey(null);
                              }
                            }}
                            aria-label={`${s.suggested_title} ignorieren`}
                            className="inline-flex h-10 items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] disabled:opacity-50"
                          >
                            <X className="h-3.5 w-3.5" />
                            Ignorieren
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {suggestions.length > 0 && dismissed_count > 0 && (
                <div className="mt-1 border-t border-[var(--border)] pt-2">
                  <button
                    type="button"
                    onClick={onResetDismissed}
                    className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {dismissed_count} ignorierte Vorschläge wieder einblenden
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Suche, Gruppen & Ansichten-Umschalter */}
      <section className="space-y-3" aria-label="Suche, Kategorien und Ansicht">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Dienst, IP-Adresse, Port oder Notiz filtern…"
              aria-label="Portal-Karten durchsuchen"
              className="surface-card h-12 w-full rounded-2xl pl-11 pr-4 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            {/* 7 auswählbare Ansichten */}
            <div
              className="surface-card flex flex-1 flex-wrap rounded-2xl p-1 lg:flex-none"
              role="radiogroup"
              aria-label="Ansicht wählen"
            >
              {VIEW_OPTIONS.map((opt) => {
                const active = viewMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setViewMode(opt.id)}
                    title={`${opt.label}: ${opt.hint}`}
                    className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap sm:px-3.5 ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {renderViewIcon(opt.id)}
                    <span>{opt.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onOpenGroups}
              title="Gruppen verwalten"
              aria-label="Gruppen verwalten"
              className="surface-card inline-flex h-12 min-w-[48px] items-center justify-center gap-2 rounded-2xl px-3.5 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)] whitespace-nowrap shrink-0"
            >
              <FolderCog className="h-4 w-4 text-[var(--accent)]" />
              <span className="hidden sm:inline">Gruppen</span>
            </button>
          </div>
        </div>

        {/* Kategorie-Tabs */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Kategorien"
        >
          {[
            { id: 'all', label: `Alle (${cards.length})` },
            { id: 'pinned', label: `Favoriten (${pinnedCount})` },
            ...groups.map((g) => ({
              id: String(g.id),
              label: `${g.name} (${cards.filter((c) => c.group_id === g.id).length})`,
            })),
          ].map((tab) => {
            const active = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveFilter(tab.id)}
                className={`h-10 rounded-xl px-3.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Ladezustand / Leerzustand / Ausgewählte Ansicht */}
      {loading && cards.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="surface-card h-40 animate-pulse rounded-3xl" />
          ))}
        </div>
      ) : filteredCards.length === 0 ? (
        <section className="surface-card rounded-3xl px-6 py-14 text-center">
          <p className="font-display text-lg font-semibold text-[var(--text)]">
            Keine Portal-Karten gefunden
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--text-muted)]">
            {search.trim()
              ? 'Passe deinen Suchbegriff oder den Gruppenfilter an.'
              : 'Übernehme erkannte Dienste aus LANSCAN oder lege deine erste eigene Dienst-Karte an.'}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {search.trim() && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setActiveFilter('all');
                }}
                className="h-11 rounded-xl border border-[var(--border)] px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
              >
                Filter zurücksetzen
              </button>
            )}
            <button
              type="button"
              onClick={onOpenNewCard}
              className="h-11 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
            >
              Neue Karte anlegen
            </button>
          </div>
        </section>
      ) : viewMode === 'bento' ? (
        <section aria-label="Bento-Übersicht">
          {renderBentoGrid(filteredCards)}
        </section>
      ) : (
        <div className="space-y-8">
          {pinnedCards.length > 0 && (
            <section aria-label="Favoriten">
              <div className="mb-3.5 flex items-baseline justify-between border-b border-[var(--border)] pb-2">
                <h2 className="font-display text-base font-semibold tracking-tight text-[var(--text)]">
                  Favoriten
                </h2>
                <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                  {pinnedCards.length} angepinnt
                </span>
              </div>
              {renderCollection(pinnedCards)}
            </section>
          )}

          {groupedSections.map((sec) => (
            <section key={sec.label} aria-label={sec.label}>
              <div className="mb-3.5 flex items-baseline justify-between border-b border-[var(--border)] pb-2">
                <h2 className="font-display text-base font-semibold tracking-tight text-[var(--text)]">
                  {sec.label}
                </h2>
                <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                  {sec.items.length} {sec.items.length === 1 ? 'Dienst' : 'Dienste'}
                </span>
              </div>
              {renderCollection(sec.items)}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
