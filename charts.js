/**
 * Chart.js helpers (expects `window.Chart` from vendor/chart.umd.min.js).
 * Dark theme aligned with popup.css.
 */

function getChart() {
  if (typeof window !== "undefined" && window.Chart) return window.Chart;
  return null;
}

export function disposeCharts(charts) {
  if (!Array.isArray(charts)) return [];
  charts.forEach((c) => {
    try {
      if (c && typeof c.destroy === "function") c.destroy();
    } catch {
      /* ignore */
    }
  });
  return [];
}

function num(x) {
  const v = Number(x);
  return Number.isFinite(v) ? v : null;
}

function baseChartOptions(overrides = {}) {
  const text = "#e8eaed";
  const muted = "#8b939e";
  const grid = "rgba(255, 255, 255, 0.06)";
  const base = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: {
        labels: { color: text, font: { size: 11 } },
      },
      tooltip: {
        backgroundColor: "rgba(21, 27, 36, 0.95)",
        titleColor: text,
        bodyColor: muted,
        borderColor: "rgba(255, 221, 0, 0.25)",
        borderWidth: 1,
      },
    },
    scales: {
      x: {
        ticks: { color: muted, maxRotation: 45, minRotation: 0, font: { size: 10 } },
        grid: { color: grid },
      },
      y: {
        ticks: { color: muted, font: { size: 10 } },
        grid: { color: grid },
      },
    },
  };
  const { plugins: op, scales: os, ...rest } = overrides;
  return {
    ...base,
    ...rest,
    plugins: { ...base.plugins, ...(op || {}) },
    scales: { ...base.scales, ...(os || {}) },
  };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Array<Record<string, unknown>>} perfs - sorted ascending by year
 */
export function createTeamSeasonTrendChart(canvas, perfs) {
  const Chart = getChart();
  if (!Chart || !perfs?.length) return null;
  const labels = perfs.map((p) => String(p.year ?? "?"));
  const ace = perfs.map((p) => num(p.ace));
  const raw = perfs.map((p) => num(p.raw));
  const ctx = canvas.getContext("2d");
  return new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "ACE",
          data: ace,
          borderColor: "#ffdd00",
          backgroundColor: "rgba(255, 221, 0, 0.12)",
          tension: 0.2,
          fill: false,
          spanGaps: true,
        },
        {
          label: "RAW",
          data: raw,
          borderColor: "#57f287",
          backgroundColor: "rgba(87, 242, 135, 0.1)",
          tension: 0.2,
          fill: false,
          spanGaps: true,
        },
      ],
    },
    options: baseChartOptions({
      plugins: {
        title: {
          display: true,
          text: "Season · ACE & RAW over time",
          color: "#8b939e",
          font: { size: 12 },
        },
      },
    }),
  });
}

/**
 * Parse YYYY-MM-DD or ISO datetime to timestamp, or NaN.
 */
function parseStartTimestamp(iso) {
  if (iso == null || iso === "") return NaN;
  const s = String(iso).trim().slice(0, 10);
  const t = Date.parse(s);
  return Number.isNaN(t) ? NaN : t;
}

/**
 * Sort event_perf rows by real calendar order using event start dates from `eventStartByKey`
 * (from GET /events/{year}). Falls back to any `start_date` / `event_start_date` on the row, then event_key.
 */
function sortEventPerfChronologically(ep, eventStartByKey) {
  const map = eventStartByKey && typeof eventStartByKey === "object" ? eventStartByKey : {};
  function timeKey(row) {
    const ek = String(row.event_key || "");
    const fromMap = map[ek];
    const raw =
      fromMap ||
      row.start_date ||
      row.event_start_date ||
      row.event_data?.start_date;
    let t = parseStartTimestamp(raw);
    if (!Number.isNaN(t)) return t;
    return NaN;
  }
  return [...ep].sort((a, b) => {
    const ta = timeKey(a);
    const tb = timeKey(b);
    if (!Number.isNaN(ta) && !Number.isNaN(tb)) return ta - tb;
    if (!Number.isNaN(ta)) return -1;
    if (!Number.isNaN(tb)) return 1;
    return String(a.event_key || "").localeCompare(String(b.event_key || ""));
  });
}

/**
 * Event-by-event within one season — chronological by event start date when `eventStartByKey` is provided.
 * @param {Record<string, string>} [eventStartByKey] event_key → YYYY-MM-DD (from /events/{year})
 */
export function createTeamEventPerfChart(canvas, seasonRow, eventStartByKey) {
  const Chart = getChart();
  const ep = seasonRow?.event_perf;
  if (!Chart || !Array.isArray(ep) || !ep.length) return null;
  const sorted = sortEventPerfChronologically(ep, eventStartByKey);
  const labels = sorted.map((row) => {
    const ek = String(row.event_key || "");
    const short = ek.length > 5 ? ek.slice(4) : ek || "?";
    const fromMap = eventStartByKey?.[ek];
    const iso =
      fromMap ||
      row.start_date ||
      row.event_start_date ||
      (row.event_data && row.event_data.start_date);
    const d = iso ? String(iso).trim().slice(0, 10) : "";
    if (d.length >= 10) {
      const mmdd = d.slice(5);
      return `${short}\n${mmdd}`;
    }
    return short;
  });
  const ace = sorted.map((row) => num(row.ace));
  const raw = sorted.map((row) => num(row.raw));
  const ctx = canvas.getContext("2d");
  const base = baseChartOptions();
  const titleHasDates =
    Object.keys(eventStartByKey || {}).length > 0 ||
    sorted.some((row) => {
      const ek = String(row.event_key || "");
      return Boolean(
        eventStartByKey?.[ek] ||
          row.start_date ||
          row.event_start_date ||
          (row.event_data && row.event_data.start_date)
      );
    });
  return new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "ACE",
          data: ace,
          borderColor: "#ffdd00",
          tension: 0.25,
          fill: false,
          spanGaps: true,
        },
        {
          label: "RAW",
          data: raw,
          borderColor: "#57f287",
          tension: 0.25,
          fill: false,
          spanGaps: true,
        },
      ],
    },
    options: {
      ...base,
      plugins: {
        ...base.plugins,
        title: {
          display: true,
          text: titleHasDates
            ? `Within ${seasonRow.year} · events in date order (start dates)`
            : `Within ${seasonRow.year} · events (add dates via event list when available)`,
          color: "#8b939e",
          font: { size: 11 },
        },
        tooltip: {
          ...base.plugins.tooltip,
          callbacks: {
            afterBody(items) {
              const i = items[0]?.dataIndex;
              if (i == null) return [];
              const row = sorted[i];
              const ek = String(row?.event_key || "");
              const iso =
                eventStartByKey?.[ek] ||
                row?.start_date ||
                row?.event_start_date ||
                (row?.event_data && row.event_data.start_date);
              const d = iso ? String(iso).trim().slice(0, 10) : "";
              const lines = [];
              if (ek) lines.push(`Event: ${ek}`);
              if (d) lines.push(`Start: ${d}`);
              return lines;
            },
          },
        },
      },
    },
  });
}

function perfMapByYear(perfs) {
  const m = new Map();
  for (const p of perfs || []) {
    const y = parseInt(p.year, 10);
    if (!Number.isNaN(y)) m.set(y, p);
  }
  return m;
}

/**
 * Overlay ACE (and optionally show both teams) by calendar year.
 */
export function createTeamCompareChart(canvas, perfsA, labelA, perfsB, labelB) {
  const Chart = getChart();
  if (!Chart || !perfsA?.length || !perfsB?.length) return null;
  const ma = perfMapByYear(perfsA);
  const mb = perfMapByYear(perfsB);
  const years = [...new Set([...ma.keys(), ...mb.keys()])].sort((a, b) => a - b);
  if (!years.length) return null;
  const aceA = years.map((y) => num(ma.get(y)?.ace));
  const aceB = years.map((y) => num(mb.get(y)?.ace));
  const ctx = canvas.getContext("2d");
  return new Chart(ctx, {
    type: "line",
    data: {
      labels: years.map(String),
      datasets: [
        {
          label: `Team ${labelA} · ACE`,
          data: aceA,
          borderColor: "#ffdd00",
          tension: 0.2,
          spanGaps: true,
        },
        {
          label: `Team ${labelB} · ACE`,
          data: aceB,
          borderColor: "#5865f2",
          tension: 0.2,
          spanGaps: true,
        },
      ],
    },
    options: baseChartOptions({
      plugins: {
        title: {
          display: true,
          text: "Compare · ACE by season",
          color: "#8b939e",
          font: { size: 12 },
        },
      },
    }),
  });
}

/** Horizontal bar: top N teams by ACE at an event. */
export function createEventAceBarChart(canvas, perfs, topN = 22) {
  const Chart = getChart();
  if (!Chart || !perfs?.length) return null;
  const sorted = [...perfs]
    .filter((p) => num(p.ace) != null)
    .sort((a, b) => (num(b.ace) || 0) - (num(a.ace) || 0))
    .slice(0, topN);
  if (!sorted.length) return null;
  const labels = sorted.map((p) => String(p.team_number));
  const data = sorted.map((p) => num(p.ace));
  const ctx = canvas.getContext("2d");
  const base = baseChartOptions();
  return new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "ACE",
          data,
          backgroundColor: "rgba(255, 221, 0, 0.35)",
          borderColor: "#ffdd00",
          borderWidth: 1,
        },
      ],
    },
    options: {
      ...base,
      indexAxis: "y",
      plugins: {
        ...base.plugins,
        title: {
          display: true,
          text: `Top ${sorted.length} teams by ACE`,
          color: "#8b939e",
          font: { size: 12 },
        },
        legend: { display: false },
      },
    },
  });
}

/** Scatter: RAW vs ACE for every team at the event. */
export function createEventAceRawScatter(canvas, perfs) {
  const Chart = getChart();
  if (!Chart || !perfs?.length) return null;
  const points = perfs
    .map((p) => ({
      x: num(p.raw),
      y: num(p.ace),
      tn: p.team_number,
    }))
    .filter((pt) => pt.x != null && pt.y != null);
  if (!points.length) return null;
  const ctx = canvas.getContext("2d");
  const base = baseChartOptions();
  return new Chart(ctx, {
    type: "scatter",
    data: {
      datasets: [
        {
          label: "Teams",
          data: points.map((p) => ({ x: p.x, y: p.y })),
          backgroundColor: "rgba(87, 242, 135, 0.45)",
          borderColor: "#57f287",
          pointRadius: 4,
          pointHoverRadius: 6,
        },
      ],
    },
    options: {
      ...base,
      scales: {
        x: {
          title: { display: true, text: "RAW", color: "#8b939e" },
          ticks: { color: "#8b939e", font: { size: 10 } },
          grid: { color: "rgba(255, 255, 255, 0.06)" },
        },
        y: {
          title: { display: true, text: "ACE", color: "#8b939e" },
          ticks: { color: "#8b939e", font: { size: 10 } },
          grid: { color: "rgba(255, 255, 255, 0.06)" },
        },
      },
      plugins: {
        ...base.plugins,
        title: {
          display: true,
          text: "RAW vs ACE (each point is a team)",
          color: "#8b939e",
          font: { size: 12 },
        },
        tooltip: {
          ...base.plugins.tooltip,
          callbacks: {
            label(ctx) {
              const i = ctx.dataIndex;
              const pt = points[i];
              return pt
                ? `Team ${pt.tn}: RAW ${Number(pt.x).toFixed(2)}, ACE ${Number(pt.y).toFixed(2)}`
                : "";
            },
          },
        },
      },
    },
  });
}
