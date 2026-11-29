'use strict';
(() => {
  const csrf = document.querySelector('meta[name="csrf-token"]')?.content || '';
  const statsEl = document.getElementById('portalStats');
  const msgEl = document.getElementById('portalMessage');
  const searchEl = document.getElementById('portalSearch');
  const filtersEl = document.getElementById('groupFilters');
  const contentEl = document.getElementById('portalContent');
  const sugPanel = document.getElementById('suggestionsPanel');
  const sugHeading = document.getElementById('suggestionsHeading');
  const sugSub = document.getElementById('suggestionsSub');
  const sugList = document.getElementById('suggestionsList');
  const dismissedFooter = document.getElementById('dismissedFooter');
  const dialog = document.getElementById('cardDialog');
  const form = document.getElementById('cardForm');
  const groupSelect = document.getElementById('cardGroupSelect');
  const deleteBtn = document.getElementById('btnDeleteCard');

  const viewSwitcherEl = document.getElementById('viewSwitcher');

  let state = { groups: [], cards: [], suggestions: [], dismissed_count: 0 };
  let activeFilter = 'all';
  let query = '';
  let viewMode = 'cards';
  try {
    const savedMode = localStorage.getItem('lanportal-view-mode');
    if (['cards', 'tiles', 'list', 'bento'].includes(savedMode)) viewMode = savedMode;
  } catch (e) {}

  function syncViewButtons() {
    if (!viewSwitcherEl) return;
    viewSwitcherEl.querySelectorAll('button[data-mode]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.mode === viewMode);
    });
  }

  if (viewSwitcherEl) {
    viewSwitcherEl.querySelectorAll('button[data-mode]').forEach((btn) => {
      btn.onclick = () => {
        viewMode = btn.dataset.mode;
        try { localStorage.setItem('lanportal-view-mode', viewMode); } catch (e) {}
        syncViewButtons();
        renderCards();
      };
    });
    syncViewButtons();
  }

  function showMessage(text) {
    if (!msgEl) return;
    msgEl.textContent = text;
    if (text) setTimeout(() => { if (msgEl.textContent === text) msgEl.textContent = ''; }, 3500);
  }

  async function api(url, opts = {}) {
    const headers = Object.assign({ 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, opts.headers || {});
    const res = await fetch(url, Object.assign({}, opts, { headers }));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Anfrage fehlgeschlagen');
    return data;
  }

  function safeUrl(raw) {
    try {
      const u = new URL(raw);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '#';
    } catch {
      return '#';
    }
  }

  function renderFilters() {
    filtersEl.textContent = '';
    const items = [
      { id: 'all', label: 'Alle' },
      { id: 'pinned', label: 'Favoriten' },
      ...state.groups.map((g) => ({ id: String(g.id), label: g.name })),
    ];
    items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.label;
      if (activeFilter === item.id) btn.className = 'is-active';
      btn.onclick = () => { activeFilter = item.id; renderFilters(); renderCards(); };
      filtersEl.appendChild(btn);
    });
  }

  function renderSuggestions() {
    sugList.textContent = '';
    const count = state.suggestions.length;
    sugHeading.textContent = `Neue Funde aus LANSCAN (${count})`;
    sugSub.textContent = count > 0 ? 'Per Klick als Portal-Karte übernehmen' : 'Alle erkannten Dienste sind einsortiert';
    dismissedFooter.classList.toggle('hidden', state.dismissed_count === 0);

    if (count === 0) {
      sugPanel.open = false;
      return;
    }
    state.suggestions.slice(0, 12).forEach((s) => {
      const row = document.createElement('div');
      row.className = 'suggestion-row';

      const info = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = s.suggested_title;
      const meta = document.createElement('p');
      meta.className = 'portal-meta';
      meta.textContent = `${s.ip}:${s.port} · ${s.suggested_group}${s.http_status ? ' · HTTP ' + s.http_status : ''}`;
      info.append(strong, meta);

      const actions = document.createElement('div');
      actions.className = 'suggestion-actions';

      const btnPromote = document.createElement('button');
      btnPromote.type = 'button';
      btnPromote.className = 'primary compact';
      btnPromote.textContent = 'Als Karte';
      btnPromote.onclick = async () => {
        try {
          await api('/api/portal/promote', { method: 'POST', body: JSON.stringify({ ip: s.ip, port: s.port }) });
          showMessage(`"${s.suggested_title}" ins Portal übernommen.`);
          await load();
        } catch (err) { showMessage(err.message); }
      };

      const btnDismiss = document.createElement('button');
      btnDismiss.type = 'button';
      btnDismiss.className = 'ghost-btn';
      btnDismiss.textContent = 'Ignorieren';
      btnDismiss.onclick = async () => {
        try {
          await api('/api/portal/dismiss', { method: 'POST', body: JSON.stringify({ ip: s.ip, port: s.port }) });
          await load();
        } catch (err) { showMessage(err.message); }
      };

      actions.append(btnPromote, btnDismiss);
      row.append(info, actions);
      sugList.appendChild(row);
    });
  }

  function buildCard(card) {
    const el = document.createElement('article');
    el.className = card.is_pinned ? 'portal-card is-pinned' : 'portal-card';

    const link = document.createElement('a');
    link.className = 'portal-card-link';
    link.href = safeUrl(card.url);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';

    const title = document.createElement('h3');
    title.className = 'portal-card-title';
    title.textContent = card.title;

    const sub = document.createElement('p');
    sub.className = 'portal-card-sub';
    sub.textContent = card.subtitle || card.url;

    link.append(title, sub);

    const footer = document.createElement('div');
    footer.className = 'portal-card-footer';

    const meta = document.createElement('span');
    const parts = [];
    if (card.source_ip) parts.push(`${card.source_ip}${card.source_port ? ':' + card.source_port : ''}`);
    if (card.live_http_status) parts.push(`HTTP ${card.live_http_status}`);
    if (parts.length === 0) {
      try { parts.push(new URL(card.url).host); } catch { parts.push(card.url); }
    }
    meta.textContent = parts.join(' · ');

    const btns = document.createElement('div');
    btns.className = 'card-btn-row';

    if (card.source_ip) {
      const scanLink = document.createElement('a');
      scanLink.href = `/scanner?scanHost=${encodeURIComponent(card.source_ip)}`;
      scanLink.textContent = 'Scan';
      btns.appendChild(scanLink);
    }

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = 'Bearbeiten';
    editBtn.onclick = () => openDialog(card);
    btns.appendChild(editBtn);

    footer.append(meta, btns);
    el.append(link, footer);
    return el;
  }

  function renderCards() {
    contentEl.textContent = '';
    const q = query.trim().toLowerCase();
    const filtered = state.cards.filter((c) => {
      if (activeFilter === 'pinned' && !c.is_pinned) return false;
      if (activeFilter !== 'all' && activeFilter !== 'pinned' && String(c.group_id || '') !== activeFilter) return false;
      if (!q) return true;
      return `${c.title} ${c.subtitle} ${c.url} ${c.source_ip} ${c.notes}`.toLowerCase().includes(q);
    });

    if (filtered.length === 0) {
      const empty = document.createElement('section');
      const p = document.createElement('p');
      p.textContent = 'Keine passenden Portal-Karten vorhanden. Übernehme Funde aus LANSCAN oder lege eine neue Karte an.';
      empty.appendChild(p);
      contentEl.appendChild(empty);
      return;
    }

    const byGroup = new Map();
    filtered.forEach((c) => {
      const g = state.groups.find((gr) => gr.id === c.group_id);
      const label = g ? g.name : 'Allgemein';
      if (!byGroup.has(label)) byGroup.set(label, []);
      byGroup.get(label).push(c);
    });

    byGroup.forEach((cards, label) => {
      const section = document.createElement('section');
      section.className = 'group-section';
      const heading = document.createElement('div');
      heading.className = 'group-heading';
      const h2 = document.createElement('span');
      h2.textContent = label;
      const cnt = document.createElement('span');
      cnt.className = 'portal-meta';
      cnt.textContent = `${cards.length}`;
      heading.append(h2, cnt);

      const grid = document.createElement('div');
      grid.className = `cards-grid mode-${viewMode}`;
      cards.forEach((card) => grid.appendChild(buildCard(card)));
      section.append(heading, grid);
      contentEl.appendChild(section);
    });
  }

  function openDialog(card) {
    groupSelect.textContent = '';
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = 'Ohne Gruppe';
    groupSelect.appendChild(emptyOpt);
    state.groups.forEach((g) => {
      const opt = document.createElement('option');
      opt.value = String(g.id);
      opt.textContent = g.name;
      groupSelect.appendChild(opt);
    });

    form.reset();
    document.getElementById('cardDialogTitle').textContent = card ? 'Karte bearbeiten' : 'Neue Karte';
    form.elements.id.value = card ? String(card.id) : '';
    form.elements.title.value = card ? card.title : '';
    form.elements.url.value = card ? card.url : '';
    form.elements.subtitle.value = card ? card.subtitle : '';
    form.elements.group_id.value = card && card.group_id ? String(card.group_id) : '';
    form.elements.icon.value = card ? card.icon : 'server';
    form.elements.is_pinned.checked = Boolean(card && card.is_pinned);
    form.elements.notes.value = card ? card.notes : '';
    deleteBtn.classList.toggle('hidden', !card);
    dialog.showModal();
  }

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const id = form.elements.id.value;
    const payload = {
      title: form.elements.title.value,
      url: form.elements.url.value,
      subtitle: form.elements.subtitle.value,
      group_id: form.elements.group_id.value || null,
      icon: form.elements.icon.value,
      is_pinned: form.elements.is_pinned.checked,
      notes: form.elements.notes.value,
    };
    try {
      await api(id ? `/api/portal/cards/${id}` : '/api/portal/cards', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      dialog.close();
      showMessage(id ? 'Karte aktualisiert.' : 'Karte angelegt.');
      await load();
    } catch (err) { showMessage(err.message); }
  };

  deleteBtn.onclick = async () => {
    const id = form.elements.id.value;
    if (!id) return;
    try {
      await api(`/api/portal/cards/${id}`, { method: 'DELETE' });
      dialog.close();
      showMessage('Karte gelöscht.');
      await load();
    } catch (err) { showMessage(err.message); }
  };

  document.getElementById('btnNewCard').onclick = () => openDialog(null);
  document.getElementById('btnCloseCardDialog').onclick = () => dialog.close();
  document.getElementById('btnResetDismissed').onclick = async () => {
    await api('/api/portal/dismiss/reset', { method: 'POST', body: '{}' });
    await load();
  };
  searchEl.oninput = (e) => { query = e.target.value; renderCards(); };

  async function load() {
    state = await api('/api/portal/state');
    statsEl.textContent = `${state.cards.length} Karten · ${state.groups.length} Gruppen · ${state.suggestions.length} neue Funde`;
    renderFilters();
    renderSuggestions();
    renderCards();
  }

  load().catch((err) => showMessage(err.message));
})();
