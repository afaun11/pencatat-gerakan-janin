(() => {
  const APP_VERSION = '1.6.2';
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
    chartMode: 'daily', // 'daily' | 'weekly' | 'all'
    weekOffset: 0,      // 0 = minggu ini, -1 = minggu lalu, dst.
    chartView: 'hour',  // 'hour' | 'day' | 'note'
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
  const notifToggleBtn = document.getElementById('notifToggleBtn');
  const notifToggleText = document.getElementById('notifToggleText');
  const notifModal = document.getElementById('notifModal');
  const notifStatusBox = document.getElementById('notifStatusBox');
  const notifEnableBtn = document.getElementById('notifEnableBtn');
  const notifTestBtn = document.getElementById('notifTestBtn');
  const notifDisableBtn = document.getElementById('notifDisableBtn');
  const notifCloseBtn = document.getElementById('notifCloseBtn');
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
  const weekNavWrap = document.getElementById('weekNavWrap');
  const prevWeekBtn = document.getElementById('prevWeekBtn');
  const nextWeekBtn = document.getElementById('nextWeekBtn');
  const weekRangeLabel = document.getElementById('weekRangeLabel');
  const thisWeekBtn = document.getElementById('thisWeekBtn');
  const filterDateInput = document.getElementById('filterDateInput');
  const historyTodayBtn = document.getElementById('historyTodayBtn');
  const clearFilterBtn = document.getElementById('clearFilterBtn');
  const exportExcelBtn = document.getElementById('exportExcelBtn');
  const chartCard = document.getElementById('chartCard');
  const toggleChartBtn = document.getElementById('toggleChartBtn');
  const toggleChartLabel = document.getElementById('toggleChartLabel');
  const chartBody = document.getElementById('chartBody');
  const chartInsight = document.getElementById('chartInsight');
  const allDaysHighlights = document.getElementById('allDaysHighlights');
  const peakHourHighlight = document.getElementById('peakHourHighlight');
  const peakDayHighlight = document.getElementById('peakDayHighlight');
  const comboChart = document.getElementById('comboChart');
  const chartViewHourBtn = document.getElementById('chartViewHourBtn');
  const chartViewDayBtn = document.getElementById('chartViewDayBtn');
  const chartViewNoteBtn = document.getElementById('chartViewNoteBtn');
  const chartModeDailyBtn = document.getElementById('chartModeDailyBtn');
  const chartModeWeeklyBtn = document.getElementById('chartModeWeeklyBtn');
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

  const pushState = {
    supported: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    configured: false,
    publicKey: null,
    registration: null,
    subscription: null,
  };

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
      ? `Hari Ini · ${formatDateIndo(activeDate)}`
      : `Ringkasan · ${formatDateIndo(activeDate)}`;

    const activeItems = state.items.filter((item) => item.date === activeDate);
    const totalActive = activeItems.reduce((sum, item) => sum + (Number(item.count) || 1), 0);

    todayCountEl.textContent = String(totalActive);

    const pct = Math.min(100, Math.round((totalActive / DAILY_TARGET) * 100));
    progressFill.style.width = `${pct}%`;
    progressFill.classList.toggle('is-complete', totalActive >= DAILY_TARGET);
    progressText.textContent =
      totalActive >= DAILY_TARGET
        ? `Target harian tercapai (${totalActive} gerakan)`
        : `${totalActive} dari ${DAILY_TARGET} gerakan (target harian)`;

    if (activeItems.length > 0) {
      const latest = activeItems[0];
      lastMovementText.textContent = `Gerakan terakhir pukul ${latest.time}`;
    } else {
      lastMovementText.textContent = isToday
        ? 'Belum ada gerakan tercatat hari ini'
        : 'Belum ada gerakan tercatat di tanggal ini';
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
          ? `Semua tanggal · ${filtered.length} catatan (${totalMovements} gerakan)`
          : 'Belum ada aktivitas tercatat';
    } else {
      historySummary.textContent =
        filtered.length > 0
          ? `${formatDateIndo(selectedDate)} · ${filtered.length} catatan (${totalMovements} gerakan)`
          : `${formatDateIndo(selectedDate)} · Belum ada catatan`;
    }

    historyTodayBtn.hidden = selectedDate === today;
    clearFilterBtn.hidden = isAllDates;

    if (filtered.length === 0) {
      historyList.innerHTML = isAllDates
        ? `<div class="empty-state">Belum ada aktivitas tercatat. Tambahkan catatan baru di tab <strong>Catat</strong>.</div>`
        : `<div class="empty-state">Belum ada aktivitas tercatat pada ${escapeHtml(formatDateIndo(selectedDate))}. Pilih tanggal lain di atas untuk melihat riwayat hari lainnya.</div>`;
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

  function wrapLabelTwoLines(text, maxLineLen = 11) {
    const str = String(text || '').trim();
    if (!str) return [''];
    if (str.length <= maxLineLen) return [str];

    const words = str.split(/\s+/);
    if (words.length === 1) {
      return [str.slice(0, maxLineLen - 1) + '…'];
    }

    let line1 = '';
    let idx = 0;
    while (idx < words.length) {
      const next = line1 ? `${line1} ${words[idx]}` : words[idx];
      if (next.length <= maxLineLen || !line1) {
        line1 = next;
        idx++;
      } else {
        break;
      }
    }
    let line2 = words.slice(idx).join(' ');
    if (line1.length > maxLineLen) {
      line1 = line1.slice(0, maxLineLen - 1) + '…';
    }
    if (line2.length > maxLineLen) {
      line2 = line2.slice(0, maxLineLen - 1) + '…';
    }
    return line2 ? [line1, line2] : [line1];
  }

  function renderComboBarLineChart(container, points, emptyText, options = {}) {
    if (!points.length || points.every((p) => p.value === 0)) {
      container.innerHTML = `<div class="chart-empty-inline">${escapeHtml(emptyText)}</div>`;
      return;
    }

    const { minWidthPx = 560, perItemWidth = 76, multilineLabels = false } = options;
    const n = points.length;
    const svgWidth = Math.max(minWidthPx, n * perItemWidth);
    const padTop = 28;
    const padBottom = multilineLabels ? 48 : 34;
    const plotH = 126;
    const svgHeight = padTop + plotH + padBottom;
    const padLeft = 18;
    const padRight = 18;
    const plotW = svgWidth - padLeft - padRight;
    const maxVal = Math.max(...points.map((p) => p.value), 1);

    const stepX = plotW / n;
    const barW = Math.min(34, Math.max(12, stepX * 0.46));

    const coords = points.map((p, i) => {
      const cx = padLeft + stepX * i + stepX / 2;
      const barH = p.value > 0 ? Math.max(8, (p.value / maxVal) * plotH) : 0;
      const y = padTop + plotH - barH;
      return { ...p, cx, y, barH };
    });

    // 1. Garis panduan horizontal (3 level)
    const gridYs = [padTop, padTop + plotH / 2, padTop + plotH];
    const gridSvg = gridYs
      .map(
        (gy) =>
          `<line x1="${padLeft}" y1="${gy.toFixed(1)}" x2="${svgWidth - padRight}" y2="${gy.toFixed(1)}" stroke="#f0e2dc" stroke-width="1" stroke-dasharray="3 3" />`
      )
      .join('');

    // 2. Background track + batang vertikal (di bawah garis tren)
    const barsLayerSvg = coords
      .map((c) => {
        const isPeak = c.value === maxVal && maxVal > 0;
        const fillGrad = isPeak ? 'url(#barPeakGrad)' : 'url(#barNormalGrad)';
        const rx = Math.min(6, barW / 2);

        return `
          <g class="combo-bar-group" data-chart-tip="${escapeHtml(c.tooltip)}">
            <title>${escapeHtml(c.tooltip)}</title>
            <rect
              x="${(c.cx - barW / 2).toFixed(1)}"
              y="${padTop}"
              width="${barW.toFixed(1)}"
              height="${plotH}"
              rx="${rx.toFixed(1)}"
              fill="#fff4f0"
            />
            ${
              c.barH > 0
                ? `<rect
                    class="combo-bar-rect"
                    x="${(c.cx - barW / 2).toFixed(1)}"
                    y="${c.y.toFixed(1)}"
                    width="${barW.toFixed(1)}"
                    height="${c.barH.toFixed(1)}"
                    rx="${rx.toFixed(1)}"
                    fill="${fillGrad}"
                  />`
                : ''
            }
          </g>
        `;
      })
      .join('');

    // 3. Garis tren di atas batang agar tidak pernah tertutup bar
    const linePoints = coords.map((c) => `${c.cx.toFixed(1)},${c.y.toFixed(1)}`).join(' ');

    // 4. Titik data, angka nilai, dan label sumbu X di lapisan paling atas
    const overlaysSvg = coords
      .map((c) => {
        const isPeak = c.value === maxVal && maxVal > 0;
        const valColor = isPeak ? '#358a69' : '#d96b6b';
        const labelColor = isPeak ? '#358a69' : '#786761';
        const labelWeight = isPeak ? '700' : '600';
        const dotY = c.value > 0 ? c.y : padTop + plotH;

        const lines = multilineLabels ? wrapLabelTwoLines(c.shortLabel, 11) : [c.shortLabel];
        const baseLabelY = padTop + plotH + 18;
        const labelSvg = lines
          .map(
            (ln, li) =>
              `<tspan x="${c.cx.toFixed(1)}" dy="${li === 0 ? 0 : 13}">${escapeHtml(ln)}</tspan>`
          )
          .join('');

        return `
          <g class="combo-bar-group" data-chart-tip="${escapeHtml(c.tooltip)}">
            <title>${escapeHtml(c.tooltip)}</title>
            <circle
              cx="${c.cx.toFixed(1)}"
              cy="${dotY.toFixed(1)}"
              r="${c.value > 0 ? 3.8 : 2.2}"
              fill="${isPeak ? '#358a69' : '#b84a4a'}"
              stroke="#ffffff"
              stroke-width="1.8"
            />
            ${
              c.value > 0
                ? `<text x="${c.cx.toFixed(1)}" y="${Math.max(14, c.y - 9).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="${valColor}">${c.value}</text>`
                : ''
            }
            <text
              x="${c.cx.toFixed(1)}"
              y="${baseLabelY.toFixed(1)}"
              text-anchor="middle"
              font-size="${n > 14 ? 10 : 11}"
              font-weight="${labelWeight}"
              fill="${labelColor}"
            >${labelSvg}</text>
          </g>
        `;
      })
      .join('');

    container.innerHTML = `
      <svg class="combo-svg" viewBox="0 0 ${svgWidth} ${svgHeight}" style="min-width: ${Math.min(svgWidth, minWidthPx)}px">
        <defs>
          <linearGradient id="barNormalGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f39a8e" />
            <stop offset="100%" stop-color="#d96b6b" />
          </linearGradient>
          <linearGradient id="barPeakGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#55b28c" />
            <stop offset="100%" stop-color="#358a69" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${barsLayerSvg}
        <polyline
          points="${linePoints}"
          fill="none"
          stroke="#b84a4a"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
          style="pointer-events: none"
        />
        ${overlaysSvg}
      </svg>
    `;
  }

  function dateObjToYmd(dt) {
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  }

  function getWeekRange(weekOffset = 0) {
    const now = new Date();
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dayOfWeek = base.getDay(); // 0=Min, 1=Sen, ..., 6=Sab
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(base);
    monday.setDate(base.getDate() + diffToMonday + weekOffset * 7);

    const days = [];
    const shortNames = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      days.push({
        dateStr: dateObjToYmd(d),
        dayShort: shortNames[i],
        fullShort: formatDateShortIndo(dateObjToYmd(d)),
      });
    }

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    const fmt = (dt) =>
      new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' }).format(dt);

    return {
      startStr: dateObjToYmd(monday),
      endStr: dateObjToYmd(sunday),
      label: `${fmt(monday)} – ${fmt(sunday)}`,
      days,
    };
  }

  function renderHourlyChart() {
    const today = getTodayString();
    const activeDate = state.dashboardDate || today;
    const isDailyMode = state.chartMode === 'daily';
    const isWeeklyMode = state.chartMode === 'weekly';
    const isAllMode = state.chartMode === 'all';

    // Jika pindah ke Harian saat sedang di tab Per Hari, kembalikan ke Per Jam
    if (isDailyMode && state.chartView === 'day') {
      state.chartView = 'hour';
    }

    chartModeDailyBtn.classList.toggle('is-active', isDailyMode);
    chartModeDailyBtn.setAttribute('aria-selected', String(isDailyMode));
    chartModeWeeklyBtn.classList.toggle('is-active', isWeeklyMode);
    chartModeWeeklyBtn.setAttribute('aria-selected', String(isWeeklyMode));
    chartModeAllBtn.classList.toggle('is-active', isAllMode);
    chartModeAllBtn.setAttribute('aria-selected', String(isAllMode));

    dashboardDateWrap.hidden = !isDailyMode;
    weekNavWrap.hidden = !isWeeklyMode;
    chartViewDayBtn.hidden = isDailyMode;

    chartViewHourBtn.classList.toggle('is-active', state.chartView === 'hour');
    chartViewHourBtn.setAttribute('aria-selected', String(state.chartView === 'hour'));
    chartViewDayBtn.classList.toggle('is-active', state.chartView === 'day');
    chartViewDayBtn.setAttribute('aria-selected', String(state.chartView === 'day'));
    chartViewNoteBtn.classList.toggle('is-active', state.chartView === 'note');
    chartViewNoteBtn.setAttribute('aria-selected', String(state.chartView === 'note'));

    const weekInfo = isWeeklyMode ? getWeekRange(state.weekOffset) : null;
    if (isWeeklyMode) {
      weekRangeLabel.textContent = weekInfo.label;
      thisWeekBtn.hidden = state.weekOffset === 0;
    }

    let sourceItems = state.items;
    if (isDailyMode) {
      sourceItems = state.items.filter((item) => item.date === activeDate);
    } else if (isWeeklyMode) {
      sourceItems = state.items.filter(
        (item) => item.date >= weekInfo.startStr && item.date <= weekInfo.endStr
      );
    }

    const hourlyTotals = new Array(24).fill(0);
    for (const item of sourceItems) {
      if (!item.time || typeof item.time !== 'string') continue;
      const hour = Number.parseInt(item.time.slice(0, 2), 10);
      if (Number.isInteger(hour) && hour >= 0 && hour <= 23) {
        hourlyTotals[hour] += Number(item.count) || 1;
      }
    }

    const maxHourVal = Math.max(...hourlyTotals, 0);
    const totalMovements = sourceItems.reduce((sum, it) => sum + (Number(it.count) || 1), 0);

    let peakHourLabel = '-';
    if (maxHourVal > 0) {
      const peakHours = [];
      for (let h = 0; h < 24; h++) {
        if (hourlyTotals[h] === maxHourVal) {
          peakHours.push(`${pad(h)}:00`);
        }
      }
      peakHourLabel = `${peakHours.join(', ')} (${maxHourVal} gerakan)`;
    }

    // Ringkasan per hari dari sourceItems
    const dailyMap = new Map();
    for (const item of sourceItems) {
      if (!item.date) continue;
      dailyMap.set(item.date, (dailyMap.get(item.date) || 0) + (Number(item.count) || 1));
    }
    const dailyEntriesAsc = Array.from(dailyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([dateStr, count]) => ({
        dateStr,
        label: formatDateShortIndo(dateStr),
        count,
      }));

    if (isAllMode || isWeeklyMode) {
      allDaysHighlights.hidden = dailyEntriesAsc.length === 0;
      if (totalMovements === 0) {
        chartInsight.textContent = isWeeklyMode
          ? `Belum ada aktivitas tercatat pada ${weekInfo.label}`
          : 'Belum ada aktivitas tercatat';
        peakHourHighlight.textContent = '-';
        peakDayHighlight.textContent = '-';
      } else {
        const topDay = dailyEntriesAsc.reduce(
          (best, cur) => (cur.count > best.count ? cur : best),
          dailyEntriesAsc[0]
        );
        chartInsight.textContent = isWeeklyMode
          ? `Minggu ${weekInfo.label} · Total ${totalMovements} gerakan`
          : `Total ${totalMovements} gerakan dalam ${dailyEntriesAsc.length} hari`;
        peakHourHighlight.textContent = peakHourLabel;
        peakDayHighlight.textContent = topDay
          ? `${topDay.label} (${topDay.count} gerakan)`
          : '-';
      }
    } else {
      allDaysHighlights.hidden = true;
      chartInsight.textContent =
        maxHourVal === 0
          ? `Belum ada aktivitas pada ${formatDateShortIndo(activeDate)}`
          : `Paling aktif pukul ${peakHourLabel}`;
    }

    // Render 1 grafik ringkas (Bar + Line) sesuai sub-tab aktif
    if (state.chartView === 'hour') {
      const points = hourlyTotals.map((val, h) => {
        const hh = pad(h);
        return {
          shortLabel: hh,
          value: val,
          tooltip: `Pukul ${hh}:00–${hh}:59 • ${val} gerakan`,
        };
      });
      renderComboBarLineChart(
        comboChart,
        points,
        isDailyMode
          ? `Belum ada pergerakan tercatat pada ${formatDateIndo(activeDate)}`
          : isWeeklyMode
          ? `Belum ada pergerakan pada minggu ${weekInfo.label}`
          : 'Belum ada data pergerakan per jam',
        { minWidthPx: 580, perItemWidth: 28, multilineLabels: false }
      );
      return;
    }

    if (state.chartView === 'day') {
      if (isWeeklyMode) {
        const points = weekInfo.days.map((d) => {
          const val = dailyMap.get(d.dateStr) || 0;
          return {
            shortLabel: d.dayShort,
            value: val,
            tooltip: `${d.fullShort} • ${val} gerakan`,
          };
        });
        renderComboBarLineChart(
          comboChart,
          points,
          `Belum ada pergerakan pada minggu ${weekInfo.label}`,
          { minWidthPx: 420, perItemWidth: 70, multilineLabels: false }
        );
        return;
      }

      const recentDays = dailyEntriesAsc.slice(-14);
      const points = recentDays.map((d) => ({
        shortLabel: d.label.replace(/^[A-Za-z]+,\s*/, ''),
        value: d.count,
        tooltip: `${d.label} • ${d.count} gerakan`,
      }));
      renderComboBarLineChart(
        comboChart,
        points,
        'Belum ada data pergerakan harian',
        { minWidthPx: 420, perItemWidth: 68, multilineLabels: false }
      );
      return;
    }

    // state.chartView === 'note' (Per Kondisi: maks 6 teratas + Lainnya agar selalu ringkas)
    const noteMap = new Map();
    for (const item of sourceItems) {
      const rawNote = typeof item.note === 'string' ? item.note.trim() : '';
      const label = rawNote || 'Tanpa catatan';
      noteMap.set(label, (noteMap.get(label) || 0) + (Number(item.count) || 1));
    }
    const sortedNotes = Array.from(noteMap.entries()).sort((a, b) => b[1] - a[1]);
    const topNotes = sortedNotes.slice(0, 6);
    const otherTotal = sortedNotes.slice(6).reduce((sum, [, c]) => sum + c, 0);
    if (otherTotal > 0) {
      topNotes.push(['Lainnya', otherTotal]);
    }

    const notePoints = topNotes.map(([label, count]) => {
      const pct = totalMovements > 0 ? Math.round((count / totalMovements) * 100) : 0;
      return {
        shortLabel: label,
        value: count,
        tooltip: `${label} • ${count} gerakan (${pct}%)`,
      };
    });

    renderComboBarLineChart(
      comboChart,
      notePoints,
      isDailyMode
        ? 'Belum ada catatan kondisi pada tanggal ini'
        : isWeeklyMode
        ? `Belum ada catatan kondisi pada minggu ${weekInfo.label}`
        : 'Belum ada catatan kondisi yang tersimpan',
      { minWidthPx: 520, perItemWidth: 96, multilineLabels: true }
    );
  }

  function renderProfile() {
    const name = (state.babyName || '').trim();
    if (name) {
      babyNameDisplay.textContent = name;
      document.title = `Catatan Gerak ${name}`;
    } else {
      babyNameDisplay.textContent = 'Atur Nama';
      document.title = 'Catatan Gerak Janin';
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
          body: JSON.stringify({
            ...payload,
            id: optimisticItem.id,
            senderEndpoint: pushState.subscription ? pushState.subscription.endpoint : '',
          }),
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

  function syncDashboardDateFromForm(dateStr) {
    const targetDate = dateStr || getTodayString();
    state.dashboardDate = targetDate;
    dashboardDateInput.value = targetDate;
    state.chartMode = 'daily';
    renderSummary();
    renderHourlyChart();
  }

  dateInput.addEventListener('change', () => {
    syncDashboardDateFromForm(dateInput.value);
  });

  setTodayBtn.addEventListener('click', () => {
    const today = getTodayString();
    dateInput.value = today;
    syncDashboardDateFromForm(today);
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

  function setChartCollapsed(collapsed) {
    chartBody.hidden = collapsed;
    chartCard.classList.toggle('is-collapsed', collapsed);
    toggleChartBtn.setAttribute('aria-expanded', String(!collapsed));
    toggleChartLabel.textContent = collapsed ? 'Tampilkan' : 'Tutup';
  }

  toggleChartBtn.addEventListener('click', () => {
    setChartCollapsed(!chartBody.hidden);
  });

  chartModeDailyBtn.addEventListener('click', () => {
    state.chartMode = 'daily';
    renderHourlyChart();
  });

  chartModeWeeklyBtn.addEventListener('click', () => {
    state.chartMode = 'weekly';
    renderHourlyChart();
  });

  chartModeAllBtn.addEventListener('click', () => {
    state.chartMode = 'all';
    renderHourlyChart();
  });

  prevWeekBtn.addEventListener('click', () => {
    state.weekOffset -= 1;
    renderHourlyChart();
  });

  nextWeekBtn.addEventListener('click', () => {
    state.weekOffset += 1;
    renderHourlyChart();
  });

  thisWeekBtn.addEventListener('click', () => {
    state.weekOffset = 0;
    renderHourlyChart();
  });

  chartViewHourBtn.addEventListener('click', () => {
    state.chartView = 'hour';
    renderHourlyChart();
  });

  chartViewDayBtn.addEventListener('click', () => {
    state.chartView = 'day';
    renderHourlyChart();
  });

  chartViewNoteBtn.addEventListener('click', () => {
    state.chartView = 'note';
    renderHourlyChart();
  });

  comboChart.addEventListener('click', (e) => {
    const group = e.target.closest('.combo-bar-group');
    if (!group) return;
    const tip = group.getAttribute('data-chart-tip');
    if (tip) showToast(tip);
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

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i++) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  function isIosSafariNotInstalled() {
    const ua = navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/.test(ua);
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    return isIos && !isStandalone;
  }

  function updateNotifUI() {
    const isSubscribed = Boolean(pushState.subscription);
    notifToggleBtn.classList.toggle('is-active', isSubscribed);
    notifToggleText.textContent = isSubscribed ? 'Notif Aktif' : 'Notifikasi';

    notifStatusBox.classList.remove('is-ok', 'is-warn');

    if (isIosSafariNotInstalled()) {
      notifStatusBox.classList.add('is-warn');
      notifStatusBox.textContent =
        'Di iPhone, tambahkan web ini ke Layar Utama terlebih dahulu (ikon Bagikan -> Tambah ke Layar Utama), lalu buka dari ikon tersebut untuk mengaktifkan notifikasi.';
      notifEnableBtn.hidden = true;
      notifTestBtn.hidden = true;
      notifDisableBtn.hidden = true;
      return;
    }

    if (!pushState.supported) {
      notifStatusBox.classList.add('is-warn');
      notifStatusBox.textContent = 'Browser di perangkat ini belum mendukung notifikasi Web Push.';
      notifEnableBtn.hidden = true;
      notifTestBtn.hidden = true;
      notifDisableBtn.hidden = true;
      return;
    }

    if (!pushState.configured) {
      notifStatusBox.classList.add('is-warn');
      notifStatusBox.textContent =
        'Kunci notifikasi (VAPID) belum dipasang di Vercel. Tambahkan VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY lalu Redeploy.';
      notifEnableBtn.hidden = true;
      notifTestBtn.hidden = true;
      notifDisableBtn.hidden = true;
      return;
    }

    if (Notification.permission === 'denied') {
      notifStatusBox.classList.add('is-warn');
      notifStatusBox.textContent =
        'Izin notifikasi diblokir browser. Aktifkan kembali izin notifikasi di pengaturan situs browser Anda.';
      notifEnableBtn.hidden = true;
      notifTestBtn.hidden = true;
      notifDisableBtn.hidden = true;
      return;
    }

    if (isSubscribed) {
      notifStatusBox.classList.add('is-ok');
      notifStatusBox.textContent =
        'Aktif. Perangkat ini akan menerima notifikasi otomatis setiap ada catatan baru dari perangkat lain.';
      notifEnableBtn.hidden = true;
      notifTestBtn.hidden = false;
      notifDisableBtn.hidden = false;
    } else {
      notifStatusBox.textContent = 'Notifikasi belum diaktifkan di perangkat ini.';
      notifEnableBtn.hidden = false;
      notifTestBtn.hidden = true;
      notifDisableBtn.hidden = true;
    }
  }

  async function initPushNotifications() {
    try {
      const res = await fetch('/api/push', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        pushState.configured = Boolean(data.configured && data.publicKey);
        pushState.publicKey = data.publicKey || null;
      }
    } catch {
      // Abaikan jika gagal cek config push
    }

    if (pushState.supported) {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        reg.update().catch(() => {});
        pushState.registration = reg;
        const existingSub = await reg.pushManager.getSubscription();
        pushState.subscription = existingSub || null;
      } catch {
        // Service worker gagal terdaftar
      }
    }

    updateNotifUI();
  }

  async function enablePushNotifications() {
    if (!pushState.supported || !pushState.configured) return;
    notifEnableBtn.disabled = true;
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        updateNotifUI();
        showToast('Izin notifikasi belum diberikan', true);
        return;
      }

      const reg = pushState.registration || (await navigator.serviceWorker.register('/sw.js'));
      pushState.registration = reg;
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(pushState.publicKey),
        });
      }

      const res = await fetch('/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'subscribe', subscription: sub.toJSON() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyimpan langganan notifikasi');
      }

      pushState.subscription = sub;
      updateNotifUI();
      showToast('Notifikasi berhasil diaktifkan');
    } catch (err) {
      showToast(err.message || 'Gagal mengaktifkan notifikasi', true);
    } finally {
      notifEnableBtn.disabled = false;
    }
  }

  async function disablePushNotifications() {
    if (!pushState.subscription) return;
    notifDisableBtn.disabled = true;
    try {
      const endpoint = pushState.subscription.endpoint;
      await pushState.subscription.unsubscribe();
      await fetch('/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unsubscribe', endpoint }),
      });
      pushState.subscription = null;
      updateNotifUI();
      showToast('Notifikasi dinonaktifkan di perangkat ini');
    } catch (err) {
      showToast(err.message || 'Gagal menonaktifkan notifikasi', true);
    } finally {
      notifDisableBtn.disabled = false;
    }
  }

  async function sendTestNotification() {
    if (!pushState.subscription) return;
    notifTestBtn.disabled = true;
    try {
      const res = await fetch('/api/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test',
          subscription: pushState.subscription.toJSON(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mengirim tes notifikasi');
      }
      showToast('Tes notifikasi terkirim');
    } catch (err) {
      showToast(err.message || 'Gagal mengirim tes notifikasi', true);
    } finally {
      notifTestBtn.disabled = false;
    }
  }

  notifToggleBtn.addEventListener('click', () => {
    updateNotifUI();
    notifModal.hidden = false;
  });

  notifCloseBtn.addEventListener('click', () => {
    notifModal.hidden = true;
  });

  notifModal.addEventListener('click', (e) => {
    if (e.target === notifModal) {
      notifModal.hidden = true;
    }
  });

  notifEnableBtn.addEventListener('click', enablePushNotifications);
  notifDisableBtn.addEventListener('click', disablePushNotifications);
  notifTestBtn.addEventListener('click', sendTestNotification);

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
  setChartCollapsed(true);
  loadMovements();
  initPushNotifications();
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
