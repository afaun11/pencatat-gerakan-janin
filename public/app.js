(() => {
  const APP_VERSION = '1.5.0';
  const DAILY_TARGET = 10;
  const ACTIVE_SYNC_MS = 5_000;      // 5 detik saat aktif dipakai
  const IDLE_SYNC_MS = 60_000;       // 1 menit setelah 2 menit tidak ada aktivitas
  const DEEP_IDLE_SYNC_MS = 300_000; // 5 menit setelah 15 menit tidak ada aktivitas
  const IDLE_THRESHOLD_MS = 2 * 60_000;
  const DEEP_IDLE_THRESHOLD_MS = 15 * 60_000;

  const state = {
    babyName: '',
    items: [],
    storage: 'local',
    repo: null,
    sheetsEnabled: false,
    activeTab: 'record', // 'record' | 'history'
    openDates: new Set(),
    dashboardDate: '', // tanggal khusus untuk Ringkasan + Grafik di tab Catat Gerakan
    historyDate: '',   // tanggal khusus untuk tab Riwayat (default: hari ini; '' = semua)
    chartMode: 'daily', // 'daily' | 'all'
    loading: false,
    pendingMutations: 0,
    syncing: false,
  };

  let mutationQueue = Promise.resolve();

  // Elements
  const editBabyNameBtn = document.getElementById('editBabyNameBtn');
  const babyNameDisplay = document.getElementById('babyNameDisplay');
  const babyNameModal = document.getElementById('babyNameModal');
  const babyNameForm = document.getElementById('babyNameForm');
  const babyNameInput = document.getElementById('babyNameInput');
  const cancelBabyNameBtn = document.getElementById('cancelBabyNameBtn');
  const storageBadge = document.getElementById('storageBadge');
  const storageBadgeText = document.getElementById('storageBadgeText');
  const todayLabel = document.getElementById('todayLabel');
  const todayCountEl = document.getElementById('todayCount');
  const progressFill = document.getElementById('progressFill');
  const progressText = document.getElementById('progressText');
  const lastMovementText = document.getElementById('lastMovementText');

  const tabRecordBtn = document.getElementById('tabRecordBtn');
  const tabHistoryBtn = document.getElementById('tabHistoryBtn');
  const historyTabCount = document.getElementById('historyTabCount');
  const recordView = document.getElementById('recordView');
  const historyView = document.getElementById('historyView');

  const form = document.getElementById('movementForm');
  const dateInput = document.getElementById('dateInput');
  const hourSelect = document.getElementById('hourSelect');
  const minuteSelect = document.getElementById('minuteSelect');
  const countInput = document.getElementById('countInput');
  const customNoteInput = document.getElementById('customNoteInput');
  const submitBtn = document.getElementById('submitBtn');
  const setTodayBtn = document.getElementById('setTodayBtn');
  const setNowBtn = document.getElementById('setNowBtn');
  const decCountBtn = document.getElementById('decCountBtn');
  const incCountBtn = document.getElementById('incCountBtn');

  const dashboardDateWrap = document.getElementById('dashboardDateWrap');
  const dashboardDateInput = document.getElementById('dashboardDateInput');
  const dashboardTodayBtn = document.getElementById('dashboardTodayBtn');
  const filterDateInput = document.getElementById('filterDateInput');
  const historyTodayBtn = document.getElementById('historyTodayBtn');
  const clearFilterBtn = document.getElementById('clearFilterBtn');
  const exportExcelBtn = document.getElementById('exportExcelBtn');
  const chartInsight = document.getElementById('chartInsight');
  const allDaysHighlights = document.getElementById('allDaysHighlights');
  const peakHourHighlight = document.getElementById('peakHourHighlight');
  const peakDayHighlight = document.getElementById('peakDayHighlight');
  const hourlyChart = document.getElementById('hourlyChart');
  const dailyBreakdownSection = document.getElementById('dailyBreakdownSection');
  const dailyBreakdownMeta = document.getElementById('dailyBreakdownMeta');
  const dailyChart = document.getElementById('dailyChart');
  const noteBreakdownMeta = document.getElementById('noteBreakdownMeta');
  const noteChart = document.getElementById('noteChart');
  const chartModeDailyBtn = document.getElementById('chartModeDailyBtn');
  const chartModeAllBtn = document.getElementById('chartModeAllBtn');
  const historySummary = document.getElementById('historySummary');
  const historyList = document.getElementById('historyList');
  const toastEl = document.getElementById('toast');
  const updateModal = document.getElementById('updateModal');
  const reloadAppBtn = document.getElementById('reloadAppBtn');
  const dismissUpdateBtn = document.getElementById('dismissUpdateBtn');

  let toastTimer = null;
  let lastDataEtag = null;
  let latestDetectedVersion = null;
  let dismissedVersion = null;

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function initTimeSelects() {
    const hourOpts = [];
    for (let h = 0; h < 24; h++) {
      const v = pad(h);
      hourOpts.push(`<option value="${v}">${v}</option>`);
    }
    hourSelect.innerHTML = hourOpts.join('');

    const minOpts = [];
    for (let m = 0; m < 60; m++) {
      const v = pad(m);
      minOpts.push(`<option value="${v}">${v}</option>`);
    }
    minuteSelect.innerHTML = minOpts.join('');
  }

  function setTimeSelects(timeStr) {
    const [h = '00', m = '00'] = String(timeStr || '00:00').split(':');
    hourSelect.value = pad(Number.parseInt(h, 10) || 0);
    minuteSelect.value = pad(Number.parseInt(m, 10) || 0);
  }

  function getSelectedTimeString() {
    return `${hourSelect.value || '00'}:${minuteSelect.value || '00'}`;
  }

  function setActiveTab(tab) {
    state.activeTab = tab === 'history' ? 'history' : 'record';
    const isHistory = state.activeTab === 'history';
    tabRecordBtn.classList.toggle('is-active', !isHistory);
    tabRecordBtn.setAttribute('aria-selected', String(!isHistory));
    tabHistoryBtn.classList.toggle('is-active', isHistory);
    tabHistoryBtn.setAttribute('aria-selected', String(isHistory));
    recordView.hidden = isHistory;
    historyView.hidden = !isHistory;
  }

  function getTodayString() {
    const now = new Date();
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  function getNowTimeString() {
    const now = new Date();
    return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }

  function formatDateIndo(dateStr) {
    if (!dateStr) return '-';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(dt);
  }

  function showToast(message, isError = false) {
    toastEl.textContent = message;
    toastEl.classList.toggle('is-error', isError);
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible');
    }, 3000);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function updateStorageBadge() {
    storageBadge.classList.remove('is-github', 'is-local');
    if (state.storage === 'github') {
      storageBadge.classList.add('is-github');
      const base = state.repo ? `GitHub: ${state.repo}` : 'Penyimpanan GitHub';
      storageBadgeText.textContent = state.sheetsEnabled ? `${base} + Sheet` : base;
    } else {
      storageBadge.classList.add('is-local');
      storageBadgeText.textContent = state.sheetsEnabled ? 'Mode Lokal + Sheet' : 'Mode Lokal';
    }
  }

  function renderSummary() {
    const today = getTodayString();
    const activeDate = state.dashboardDate || today;
    const isToday = activeDate === today;

    dashboardTodayBtn.hidden = isToday;
    todayLabel.textContent = isToday
      ? `Hari ini • ${formatDateIndo(activeDate)}`
      : `Tanggal dipilih • ${formatDateIndo(activeDate)}`;

    const activeItems = state.items.filter((item) => item.date === activeDate);
    const totalActive = activeItems.reduce((sum, item) => sum + (Number(item.count) || 1), 0);

    todayCountEl.textContent = String(totalActive);

    const pct = Math.min(100, Math.round((totalActive / DAILY_TARGET) * 100));
    progressFill.style.width = `${pct}%`;
    progressFill.classList.toggle('is-complete', totalActive >= DAILY_TARGET);
    progressText.textContent =
      totalActive >= DAILY_TARGET
        ? `${totalActive} gerakan — Target harian tercapai`
        : `${totalActive} / ${DAILY_TARGET} target harian`;

    if (activeItems.length > 0) {
      const latest = activeItems[0];
      lastMovementText.textContent = `Terakhir pukul ${latest.time}`;
    } else {
      lastMovementText.textContent = isToday
        ? 'Belum ada catatan hari ini'
        : 'Belum ada catatan pada tanggal ini';
    }
  }

  function renderHistory() {
    const today = getTodayString();
    const selectedDate = state.historyDate;
    const isAllDates = !selectedDate;
    const filtered = isAllDates
      ? state.items
      : state.items.filter((item) => item.date === selectedDate);

    historyTabCount.textContent = String(state.items.length);

    const totalMovements = filtered.reduce((sum, item) => sum + (Number(item.count) || 1), 0);
    if (isAllDates) {
      historySummary.textContent =
        filtered.length > 0
          ? `Semua tanggal • ${filtered.length} catatan (${totalMovements} total gerakan)`
          : 'Belum ada catatan';
    } else {
      historySummary.textContent =
        filtered.length > 0
          ? `${formatDateIndo(selectedDate)} • ${filtered.length} catatan (${totalMovements} total gerakan)`
          : `${formatDateIndo(selectedDate)} • Belum ada catatan`;
    }

    historyTodayBtn.hidden = selectedDate === today;
    clearFilterBtn.hidden = isAllDates;

    if (filtered.length === 0) {
      historyList.innerHTML = isAllDates
        ? `<div class="empty-state">Belum ada catatan pergerakan janin. Isi tanggal, jam, dan catatan di tab <strong>Catat Gerakan</strong>.</div>`
        : `<div class="empty-state">Tidak ada catatan pergerakan pada tanggal ${escapeHtml(formatDateIndo(selectedDate))}. Pilih tanggal lain di atas untuk melihat riwayat hari lainnya.</div>`;
      return;
    }

    // Group by date
    const groups = new Map();
    for (const item of filtered) {
      if (!groups.has(item.date)) {
        groups.set(item.date, []);
      }
      groups.get(item.date).push(item);
    }

    // Saat melihat 1 tanggal tertentu, langsung terbuka; saat mode Semua, hanya tanggal yang diklik yang terbuka
    if (!isAllDates && groups.has(selectedDate)) {
      state.openDates.add(selectedDate);
    }

    const html = [];
    for (const [dateStr, items] of groups.entries()) {
      const dayTotal = items.reduce((sum, it) => sum + (Number(it.count) || 1), 0);
      const isGood = dayTotal >= DAILY_TARGET;
      const isOpen = !isAllDates || state.openDates.has(dateStr);
      const latestTime = items[0]?.time || '-';
      html.push(`
        <div class="date-group ${isOpen ? 'is-open' : ''}" data-date-group="${escapeHtml(dateStr)}">
          <button type="button" class="date-group-toggle" data-toggle-date="${escapeHtml(dateStr)}" aria-expanded="${isOpen}">
            <div class="date-group-left">
              <span class="date-group-title">${escapeHtml(formatDateIndo(dateStr))}</span>
              <span class="date-group-sub">${items.length} catatan • terakhir pukul ${escapeHtml(latestTime)}</span>
            </div>
            <div class="date-group-right">
              <span class="date-group-total ${isGood ? 'is-good' : ''}">${dayTotal} gerakan</span>
              <svg class="date-group-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </div>
          </button>
          <div class="date-group-body">
            ${items
              .map(
                (item) => `
              <div class="movement-item" data-id="${escapeHtml(item.id)}">
                <div class="movement-left">
                  <span class="time-badge">${escapeHtml(item.time)}</span>
                  <div class="movement-info">
                    <div class="movement-meta">
                      <span class="movement-count">${Number(item.count) || 1} gerakan</span>
                      <span class="tag tag-${escapeHtml(item.intensity || 'sedang')}">${escapeHtml(item.intensity || 'sedang')}</span>
                    </div>
                    ${item.note ? `<p class="movement-note">${escapeHtml(item.note)}</p>` : ''}
                  </div>
                </div>
                <button type="button" class="delete-btn" data-delete-id="${escapeHtml(item.id)}" title="Hapus catatan" aria-label="Hapus catatan pukul ${escapeHtml(item.time)}">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M3 6h18" />
                    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  </svg>
                </button>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      `);
    }

    historyList.innerHTML = html.join('');
  }

  function formatDateShortIndo(dateStr) {
    if (!dateStr) return '-';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(dt);
  }

  function renderHorizontalBars(container, entries, totalSum, emptyText) {
    if (!entries.length) {
      container.innerHTML = `<div class="chart-empty-inline">${escapeHtml(emptyText)}</div>`;
      return;
    }
    const maxVal = Math.max(...entries.map((e) => e.count), 1);
    container.innerHTML = entries
      .map((entry) => {
        const isPeak = entry.count === maxVal && maxVal > 0;
        const barPct = Math.max(8, Math.round((entry.count / maxVal) * 100));
        const sharePct = totalSum > 0 ? Math.round((entry.count / totalSum) * 100) : 0;
        const valText = entry.showPercent
          ? `${entry.count} gerakan (${sharePct}%)`
          : `${entry.count} gerakan`;
        return `
          <div class="hbar-row">
            <div class="hbar-top">
              <span class="hbar-label" title="${escapeHtml(entry.label)}">${escapeHtml(entry.label)}</span>
              <span class="hbar-val ${isPeak ? 'is-peak' : ''}">${escapeHtml(valText)}</span>
            </div>
            <div class="hbar-track">
              <div class="hbar-fill ${isPeak ? 'is-peak' : ''}" style="width: ${barPct}%"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderHourlyChart() {
    const today = getTodayString();
    const activeDate = state.dashboardDate || today;
    const isAllMode = state.chartMode === 'all';

    chartModeDailyBtn.classList.toggle('is-active', !isAllMode);
    chartModeDailyBtn.setAttribute('aria-selected', String(!isAllMode));
    chartModeAllBtn.classList.toggle('is-active', isAllMode);
    chartModeAllBtn.setAttribute('aria-selected', String(isAllMode));
    dashboardDateWrap.hidden = isAllMode;

    const sourceItems = isAllMode
      ? state.items
      : state.items.filter((item) => item.date === activeDate);

    const hourlyTotals = new Array(24).fill(0);
    for (const item of sourceItems) {
      if (!item.time || typeof item.time !== 'string') continue;
      const hour = Number.parseInt(item.time.slice(0, 2), 10);
      if (Number.isInteger(hour) && hour >= 0 && hour <= 23) {
        hourlyTotals[hour] += Number(item.count) || 1;
      }
    }

    const maxVal = Math.max(...hourlyTotals, 0);
    const totalMovements = sourceItems.reduce((sum, it) => sum + (Number(it.count) || 1), 0);

    // Hitung puncak jam aktif
    let peakHourLabel = '-';
    if (maxVal > 0) {
      const peakHours = [];
      for (let h = 0; h < 24; h++) {
        if (hourlyTotals[h] === maxVal) {
          peakHours.push(`${pad(h)}:00`);
        }
      }
      peakHourLabel = `${peakHours.join(', ')} (${maxVal} gerakan)`;
    }

    // Hitung ringkasan per hari (untuk mode Semua Hari)
    const dailyMap = new Map();
    for (const item of state.items) {
      if (!item.date) continue;
      dailyMap.set(item.date, (dailyMap.get(item.date) || 0) + (Number(item.count) || 1));
    }
    const dailyEntries = Array.from(dailyMap.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([dateStr, count]) => ({
        dateStr,
        label: formatDateShortIndo(dateStr),
        count,
        showPercent: false,
      }));

    if (isAllMode) {
      allDaysHighlights.hidden = dailyEntries.length === 0;
      dailyBreakdownSection.hidden = false;

      if (maxVal === 0) {
        chartInsight.textContent = 'Belum ada data pergerakan untuk ditampilkan';
        peakHourHighlight.textContent = '-';
        peakDayHighlight.textContent = '-';
      } else {
        const topDay = dailyEntries.reduce(
          (best, cur) => (cur.count > best.count ? cur : best),
          dailyEntries[0]
        );
        chartInsight.textContent = `Total ${totalMovements} gerakan dari ${dailyEntries.length} hari tercatat`;
        peakHourHighlight.textContent = peakHourLabel;
        peakDayHighlight.textContent = topDay
          ? `${topDay.label} (${topDay.count} gerakan)`
          : '-';
      }

      const shownDays = dailyEntries.slice(0, 10);
      dailyBreakdownMeta.textContent =
        dailyEntries.length > 10
          ? `10 hari terakhir dari ${dailyEntries.length} hari`
          : `${dailyEntries.length} hari tercatat`;
      renderHorizontalBars(
        dailyChart,
        shownDays,
        totalMovements,
        'Belum ada catatan harian'
      );
    } else {
      allDaysHighlights.hidden = true;
      dailyBreakdownSection.hidden = true;
      if (maxVal === 0) {
        chartInsight.textContent = `Belum ada pergerakan tercatat pada ${formatDateIndo(activeDate)}`;
      } else {
        chartInsight.textContent = `${formatDateIndo(activeDate)} • Paling aktif: ${peakHourLabel}`;
      }
    }

    const cols = [];
    for (let h = 0; h < 24; h++) {
      const val = hourlyTotals[h];
      const isPeak = maxVal > 0 && val === maxVal;
      const heightPct = maxVal > 0 && val > 0 ? Math.max(12, Math.round((val / maxVal) * 100)) : 0;
      const hourLabel = pad(h);
      const tooltip = `Pukul ${hourLabel}:00–${hourLabel}:59 • ${val} gerakan`;

      cols.push(`
        <button type="button" class="chart-col ${isPeak ? 'is-peak' : ''}" data-hour="${hourLabel}" data-count="${val}" title="${escapeHtml(tooltip)}" aria-label="${escapeHtml(tooltip)}">
          <span class="chart-val ${isPeak ? 'is-peak' : ''}">${val > 0 ? val : ''}</span>
          <span class="chart-bar-track">
            <span class="chart-bar-fill ${isPeak ? 'is-peak' : ''}" style="height: ${heightPct}%"></span>
          </span>
          <span class="chart-hour">${hourLabel}</span>
        </button>
      `);
    }
    hourlyChart.innerHTML = cols.join('');

    // Grafik berdasarkan Catatan / Kondisi
    const noteMap = new Map();
    for (const item of sourceItems) {
      const rawNote = typeof item.note === 'string' ? item.note.trim() : '';
      const label = rawNote || 'Tanpa catatan';
      noteMap.set(label, (noteMap.get(label) || 0) + (Number(item.count) || 1));
    }
    const noteEntries = Array.from(noteMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, count]) => ({ label, count, showPercent: true }));

    noteBreakdownMeta.textContent =
      noteEntries.length > 0
        ? `${totalMovements} gerakan • ${noteEntries.length} kondisi`
        : '';
    renderHorizontalBars(
      noteChart,
      noteEntries,
      totalMovements,
      isAllMode
        ? 'Belum ada catatan kondisi yang tersimpan'
        : 'Belum ada catatan kondisi pada tanggal ini'
    );
  }

  function renderProfile() {
    const name = (state.babyName || '').trim();
    if (name) {
      babyNameDisplay.textContent = name;
      document.title = `Catatan Pergerakan ${name}`;
    } else {
      babyNameDisplay.textContent = 'Atur Nama';
      document.title = 'Catatan Pergerakan Janin';
    }
  }

  function renderAll() {
    renderProfile();
    updateStorageBadge();
    renderSummary();
    renderHourlyChart();
    renderHistory();
  }

  function generateClientId() {
    const rand = Math.random().toString(36).slice(2, 8);
    return `m_${Date.now()}_${rand}`;
  }

  function sortItemsDesc(items) {
    return [...items].sort((a, b) => {
      const keyA = `${a.date}T${a.time}`;
      const keyB = `${b.date}T${b.time}`;
      if (keyA !== keyB) return keyB.localeCompare(keyA);
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }

  function enqueueMutation(task) {
    state.pendingMutations++;
    const run = mutationQueue.then(task, task);
    mutationQueue = run.finally(() => {
      state.pendingMutations = Math.max(0, state.pendingMutations - 1);
    });
    return run;
  }

  function getItemsSignature(items) {
    return items
      .map((it) => `${it.id}|${it.date}|${it.time}|${it.count}|${it.intensity}|${it.note || ''}`)
      .join(';;');
  }

  async function loadMovements({ silent = false } = {}) {
    if (silent) {
      if (state.loading || state.pendingMutations > 0 || state.syncing) return;
      if (document.visibilityState === 'hidden') return;
      state.syncing = true;
    } else {
      state.loading = true;
    }

    try {
      const headers = { 'Cache-Control': 'no-cache' };
      if (silent && lastDataEtag) {
        headers['If-None-Match'] = lastDataEtag;
      }

      const res = await fetch(`/api/movements?t=${Date.now()}`, {
        cache: 'no-store',
        headers,
      });

      // Tidak ada perubahan di server -> hentikan, tidak perlu unduh atau render apa pun
      if (res.status === 304) {
        return;
      }

      const etag = res.headers.get('etag');
      if (etag) {
        lastDataEtag = etag;
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memuat data');
      }
      const nextItems = Array.isArray(data.items) ? data.items : [];
      const nextBabyName = typeof data.babyName === 'string' ? data.babyName.trim() : '';
      const prevSig = `${state.babyName}##${getItemsSignature(state.items)}`;
      const nextSig = `${nextBabyName}##${getItemsSignature(nextItems)}`;

      state.storage = data.storage || 'local';
      state.repo = data.repo || null;
      state.sheetsEnabled = Boolean(data.sheetsEnabled);

      if (!silent || prevSig !== nextSig) {
        state.babyName = nextBabyName;
        state.items = nextItems;
        renderAll();
        if (silent && prevSig !== nextSig) {
          showToast('Data diperbarui dari perangkat lain');
        }
      }
    } catch (err) {
      if (!silent) {
        historyList.innerHTML = `<div class="empty-state">Gagal memuat data: ${escapeHtml(err.message)}</div>`;
        storageBadgeText.textContent = 'Gagal terhubung';
        showToast(err.message, true);
      }
    } finally {
      if (silent) {
        state.syncing = false;
      } else {
        state.loading = false;
      }
    }
  }

  function saveMovement(payload) {
    const optimisticItem = {
      id: generateClientId(),
      date: payload.date,
      time: payload.time,
      count: payload.count,
      intensity: payload.intensity || 'sedang',
      note: payload.note || '',
      createdAt: new Date().toISOString(),
    };

    // Update tampilan secara instan (Optimistic UI)
    state.items = sortItemsDesc([optimisticItem, ...state.items]);
    lastDataEtag = null;
    renderAll();
    showToast(`Tersimpan: ${payload.date} pukul ${payload.time}`);

    // Kirim ke server di latar belakang secara berurutan agar aman dari konflik
    enqueueMutation(async () => {
      try {
        const res = await fetch('/api/movements', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, id: optimisticItem.id }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Gagal menyimpan catatan');
        }
        if (data.storage) state.storage = data.storage;
        if (typeof data.sheetsEnabled === 'boolean') state.sheetsEnabled = data.sheetsEnabled;
        if (data.item) {
          state.items = sortItemsDesc(
            state.items.map((it) => (it.id === optimisticItem.id ? data.item : it))
          );
        }
        lastDataEtag = null;
      } catch (err) {
        // Batalkan tampilan jika penyimpanan ke server gagal
        state.items = state.items.filter((it) => it.id !== optimisticItem.id);
        renderAll();
        showToast(`Gagal menyimpan: ${err.message}`, true);
      }
    });

    return true;
  }

  function deleteMovement(id) {
    if (!confirm('Hapus catatan pergerakan ini?')) return;

    const removedItem = state.items.find((item) => item.id === id);
    if (!removedItem) return;

    // Hapus di tampilan secara instan (Optimistic UI)
    state.items = state.items.filter((item) => item.id !== id);
    lastDataEtag = null;
    renderAll();
    showToast('Catatan dihapus');

    enqueueMutation(async () => {
      try {
        const res = await fetch(`/api/movements?id=${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Gagal menghapus catatan');
        }
        lastDataEtag = null;
      } catch (err) {
        // Kembalikan catatan jika gagal dihapus di server
        state.items = sortItemsDesc([removedItem, ...state.items]);
        renderAll();
        showToast(`Gagal menghapus: ${err.message}`, true);
      }
    });
  }

  function saveBabyName(nextName) {
    const cleaned = nextName.trim().slice(0, 40);
    const prevName = state.babyName;

    state.babyName = cleaned;
    lastDataEtag = null;
    babyNameModal.hidden = true;
    renderProfile();
    showToast(cleaned ? `Nama baby disimpan: ${cleaned}` : 'Nama baby dihapus');

    enqueueMutation(async () => {
      try {
        const res = await fetch('/api/movements', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'set-profile', babyName: cleaned }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Gagal menyimpan nama janin');
        }
        lastDataEtag = null;
      } catch (err) {
        state.babyName = prevName;
        renderProfile();
        showToast(`Gagal menyimpan nama: ${err.message}`, true);
      }
    });
  }

  function formatDateTimeWib(isoStr) {
    if (!isoStr) return '';
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return String(isoStr);
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(dt).replace(/\./g, ':');
  }

  function exportExcel() {
    const filtered = state.historyDate
      ? state.items.filter((item) => item.date === state.historyDate)
      : state.items;

    if (filtered.length === 0) {
      showToast('Belum ada data untuk diunduh', true);
      return;
    }

    // Urutkan rapi berdasarkan Tanggal naik, lalu Jam naik
    const sorted = [...filtered].sort((a, b) => {
      const keyA = `${a.date || ''}T${a.time || '00:00'}`;
      const keyB = `${b.date || ''}T${b.time || '00:00'}`;
      return keyA.localeCompare(keyB);
    });

    const totalGerakan = sorted.reduce((sum, r) => sum + (Number(r.count) || 1), 0);
    const safeSlug = (state.babyName || 'janin')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'janin';
    const baseFilename = `catatan-gerakan-${safeSlug}-${getTodayString()}`;

    const sheetRows = sorted.map((r, idx) => ({
      No: idx + 1,
      Tanggal: r.date || '',
      Jam: r.time || '',
      'Jumlah Gerakan': Number(r.count) || 1,
      Intensitas: r.intensity ? r.intensity.charAt(0).toUpperCase() + r.intensity.slice(1) : 'Sedang',
      Catatan: r.note || '',
      'Waktu Dicatat (WIB)': formatDateTimeWib(r.createdAt),
    }));

    // Tambahkan baris ringkasan total di bagian bawah
    sheetRows.push({
      No: '',
      Tanggal: '',
      Jam: 'TOTAL',
      'Jumlah Gerakan': totalGerakan,
      Intensitas: '',
      Catatan: `${sorted.length} catatan`,
      'Waktu Dicatat (WIB)': '',
    });

    if (window.XLSX && window.XLSX.utils) {
      const ws = window.XLSX.utils.json_to_sheet(sheetRows);
      ws['!cols'] = [
        { wch: 5 },
        { wch: 13 },
        { wch: 8 },
        { wch: 16 },
        { wch: 12 },
        { wch: 34 },
        { wch: 22 },
      ];
      const wb = window.XLSX.utils.book_new();
      const tabName = (state.babyName || 'Catatan Gerakan').slice(0, 31).replace(/[\\/?*[\]:]/g, '');
      window.XLSX.utils.book_append_sheet(wb, ws, tabName || 'Catatan Gerakan');
      window.XLSX.writeFile(wb, `${baseFilename}.xlsx`);
      return;
    }

    // Fallback HTML-table Excel (.xls) jika CDN sedang offline
    const headers = Object.keys(sheetRows[0]);
    const tableHtml = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
      <head><meta charset="UTF-8" /></head>
      <body>
        <table border="1">
          <thead>
            <tr style="background:#fdecec;font-weight:bold;">
              ${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${sheetRows
              .map(
                (row) =>
                  `<tr>${headers
                    .map((h) => `<td>${escapeHtml(row[h])}</td>`)
                    .join('')}</tr>`
              )
              .join('')}
          </tbody>
        </table>
      </body>
      </html>
    `;
    const blob = new Blob(['\uFEFF' + tableHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseFilename}.xls`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // Event Listeners
  tabRecordBtn.addEventListener('click', () => setActiveTab('record'));
  tabHistoryBtn.addEventListener('click', () => setActiveTab('history'));

  editBabyNameBtn.addEventListener('click', () => {
    babyNameInput.value = state.babyName || '';
    babyNameModal.hidden = false;
    setTimeout(() => babyNameInput.focus(), 50);
  });

  cancelBabyNameBtn.addEventListener('click', () => {
    babyNameModal.hidden = true;
  });

  babyNameModal.addEventListener('click', (e) => {
    if (e.target === babyNameModal) {
      babyNameModal.hidden = true;
    }
  });

  babyNameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    saveBabyName(babyNameInput.value);
  });

  setTodayBtn.addEventListener('click', () => {
    dateInput.value = getTodayString();
  });

  setNowBtn.addEventListener('click', () => {
    setTimeSelects(getNowTimeString());
  });

  decCountBtn.addEventListener('click', () => {
    const current = Number.parseInt(countInput.value, 10) || 1;
    countInput.value = String(Math.max(1, current - 1));
  });

  incCountBtn.addEventListener('click', () => {
    const current = Number.parseInt(countInput.value, 10) || 1;
    countInput.value = String(Math.min(99, current + 1));
  });

  form.addEventListener('change', (e) => {
    if (e.target && e.target.name === 'noteOption') {
      const isOther = e.target.value === '__other__';
      customNoteInput.hidden = !isOther;
      if (isOther) {
        customNoteInput.focus();
      } else {
        customNoteInput.value = '';
      }
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const date = dateInput.value;
    const time = getSelectedTimeString();
    const count = Number.parseInt(countInput.value, 10) || 1;
    const intensity = form.querySelector('input[name="intensity"]:checked')?.value || 'sedang';
    const selectedNoteRadio = form.querySelector('input[name="noteOption"]:checked');
    const note = selectedNoteRadio
      ? selectedNoteRadio.value === '__other__'
        ? customNoteInput.value.trim()
        : selectedNoteRadio.value
      : '';

    if (!date || !time || !note) {
      showToast(
        selectedNoteRadio && selectedNoteRadio.value === '__other__'
          ? 'Tulis catatan lainnya terlebih dahulu'
          : 'Tanggal, waktu, dan catatan wajib dipilih',
        true
      );
      if (!date) dateInput.focus();
      else if (selectedNoteRadio && selectedNoteRadio.value === '__other__') customNoteInput.focus();
      return;
    }

    const ok = saveMovement({ date, time, count, intensity, note });
    if (ok) {
      state.openDates.add(date);
      if (selectedNoteRadio) selectedNoteRadio.checked = false;
      customNoteInput.value = '';
      customNoteInput.hidden = true;
      countInput.value = '1';
      setTimeSelects(getNowTimeString());
    }
  });

  function attachPickerClick(inputEl) {
    if (!inputEl) return;
    inputEl.addEventListener('click', () => {
      if (typeof inputEl.showPicker === 'function') {
        try {
          inputEl.showPicker();
        } catch {
          // Biarkan perilaku default browser jika showPicker tidak didukung
        }
      }
    });
  }

  async function checkSystemUpdate() {
    try {
      const res = await fetch(`/version.json?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return;
      const data = await res.json();
      const serverVersion = typeof data.version === 'string' ? data.version.trim() : '';
      if (!serverVersion) return;

      latestDetectedVersion = serverVersion;

      if (serverVersion !== APP_VERSION && serverVersion !== dismissedVersion) {
        updateModal.hidden = false;
      }
    } catch {
      // Abaikan gangguan jaringan sementara saat cek versi
    }
  }

  attachPickerClick(dateInput);
  attachPickerClick(dashboardDateInput);
  attachPickerClick(filterDateInput);

  reloadAppBtn.addEventListener('click', () => {
    const url = new URL(window.location.href);
    url.searchParams.set('v', latestDetectedVersion || String(Date.now()));
    window.location.replace(url.toString());
  });

  dismissUpdateBtn.addEventListener('click', () => {
    updateModal.hidden = true;
    if (latestDetectedVersion) {
      dismissedVersion = latestDetectedVersion;
    }
  });

  // Tanggal khusus Ringkasan + Grafik (tidak memengaruhi tab Riwayat)
  dashboardDateInput.addEventListener('change', () => {
    state.dashboardDate = dashboardDateInput.value || getTodayString();
    dashboardDateInput.value = state.dashboardDate;
    state.chartMode = 'daily';
    renderSummary();
    renderHourlyChart();
  });

  dashboardTodayBtn.addEventListener('click', () => {
    state.dashboardDate = getTodayString();
    dashboardDateInput.value = state.dashboardDate;
    state.chartMode = 'daily';
    renderSummary();
    renderHourlyChart();
  });

  // Tanggal khusus tab Riwayat (tidak memengaruhi Ringkasan + Grafik di depan)
  filterDateInput.addEventListener('change', () => {
    state.historyDate = filterDateInput.value || getTodayString();
    filterDateInput.value = state.historyDate;
    renderHistory();
  });

  historyTodayBtn.addEventListener('click', () => {
    state.historyDate = getTodayString();
    filterDateInput.value = state.historyDate;
    renderHistory();
  });

  clearFilterBtn.addEventListener('click', () => {
    state.historyDate = '';
    filterDateInput.value = '';
    renderHistory();
  });

  chartModeDailyBtn.addEventListener('click', () => {
    state.chartMode = 'daily';
    renderHourlyChart();
  });

  chartModeAllBtn.addEventListener('click', () => {
    state.chartMode = 'all';
    renderHourlyChart();
  });

  hourlyChart.addEventListener('click', (e) => {
    const col = e.target.closest('.chart-col');
    if (!col) return;
    const h = col.getAttribute('data-hour');
    const c = col.getAttribute('data-count');
    showToast(`Pukul ${h}:00–${h}:59: ${c} gerakan`);
  });

  exportExcelBtn.addEventListener('click', exportExcel);

  historyList.addEventListener('click', (e) => {
    const deleteBtn = e.target.closest('[data-delete-id]');
    if (deleteBtn) {
      deleteMovement(deleteBtn.getAttribute('data-delete-id'));
      return;
    }
    const toggleBtn = e.target.closest('[data-toggle-date]');
    if (toggleBtn) {
      const dateStr = toggleBtn.getAttribute('data-toggle-date');
      if (state.openDates.has(dateStr)) {
        state.openDates.delete(dateStr);
      } else {
        state.openDates.add(dateStr);
      }
      renderHistory();
    }
  });

  // Init default date & time
  const todayInit = getTodayString();
  state.dashboardDate = todayInit;
  state.historyDate = todayInit;
  initTimeSelects();
  dateInput.value = todayInit;
  dashboardDateInput.value = todayInit;
  filterDateInput.value = todayInit;
  setTimeSelects(getNowTimeString());
  setActiveTab('record');
  loadMovements();
  checkSystemUpdate();

  // Smart Adaptive Sync: cepat saat aktif (5 dtk), hemat saat laptop diam (1 mnt -> 5 mnt)
  let lastUserActivityAt = Date.now();
  let lastSyncAt = Date.now();
  let syncTimerId = null;

  function getCurrentSyncDelay() {
    const idleFor = Date.now() - lastUserActivityAt;
    if (idleFor >= DEEP_IDLE_THRESHOLD_MS) return DEEP_IDLE_SYNC_MS;
    if (idleFor >= IDLE_THRESHOLD_MS) return IDLE_SYNC_MS;
    return ACTIVE_SYNC_MS;
  }

  function scheduleNextSync() {
    clearTimeout(syncTimerId);
    if (document.visibilityState === 'hidden') return;
    syncTimerId = setTimeout(async () => {
      if (document.visibilityState === 'visible') {
        lastSyncAt = Date.now();
        await loadMovements({ silent: true });
      }
      scheduleNextSync();
    }, getCurrentSyncDelay());
  }

  function onUserActivity() {
    const now = Date.now();
    const wasIdle = now - lastUserActivityAt >= IDLE_THRESHOLD_MS;
    lastUserActivityAt = now;
    // Jika baru bangun dari kondisi diam, langsung cek data terbaru dan kembali ke mode cepat
    if (wasIdle && now - lastSyncAt >= ACTIVE_SYNC_MS) {
      lastSyncAt = now;
      loadMovements({ silent: true });
      scheduleNextSync();
    }
  }

  function onDeviceWake() {
    lastUserActivityAt = Date.now();
    checkSystemUpdate();
    if (Date.now() - lastSyncAt >= ACTIVE_SYNC_MS) {
      lastSyncAt = Date.now();
      loadMovements({ silent: true });
    }
    scheduleNextSync();
  }

  scheduleNextSync();
  setInterval(checkSystemUpdate, 60_000);

  ['pointerdown', 'keydown', 'touchstart', 'mousemove'].forEach((evt) => {
    window.addEventListener(evt, onUserActivity, { passive: true });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      onDeviceWake();
    } else {
      clearTimeout(syncTimerId);
    }
  });
  window.addEventListener('focus', onDeviceWake);
  window.addEventListener('pageshow', onDeviceWake);
  window.addEventListener('online', onDeviceWake);
})();
