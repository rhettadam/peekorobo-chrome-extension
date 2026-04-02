import {
  authorize,
  teamPerfs,
  teamLookup,
  teamEvents,
  teamAwards,
  eventsForYear,
  eventRankings,
  eventPerfs,
  eventMatches,
  eventAwards,
  teamsSearch,
  eventTeams,
  eventTeamRanking,
  teamEventPerf,
} from "./api.js";
import {
  disposeCharts,
  createTeamSeasonTrendChart,
  createTeamEventPerfChart,
  createTeamCompareChart,
  createEventAceBarChart,
  createEventAceRawScatter,
} from "./charts.js";

const SITE = "https://www.peekorobo.com";

const PAGE_RANKINGS = 12;
const PAGE_EVENT_PERFS = 12;
const PAGE_AWARDS = 10;
const PAGE_MATCHES = 5;
const PAGE_TEAM_EVENTS = 15;
const PAGE_EVENT_TEAMS = 12;
const PAGE_DISCOVER_EVENTS = 6;

let discoverTeamsNext = null;
/** @type {Record<string, unknown> | null} */
let discoverTeamsFilter = null;
let discoverTeamsRows = [];

let activeTeamCharts = [];
let activeEventCharts = [];

function detailFromApi(data) {
  if (data && typeof data === "object" && "detail" in data) {
    return String(data.detail);
  }
  return JSON.stringify(data);
}

function fmtNum(x, digits = 2) {
  if (x == null || x === "") return "—";
  const v = Number(x);
  if (Number.isNaN(v)) return String(x);
  if (v === Math.trunc(v)) return String(Math.trunc(v));
  return v.toFixed(digits);
}

function shortIsoDate(s) {
  if (s == null || s === "") return "—";
  const t = String(s);
  return t.length >= 10 ? t.slice(0, 10) : t;
}

function yearFromEventKey(eventKey) {
  const s = String(eventKey || "").trim();
  if (s.length >= 4 && /^\d{4}/.test(s)) return parseInt(s.slice(0, 4), 10);
  return null;
}

function normalizeWebsiteUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.startsWith("http://") || s.startsWith("https://")) return s;
  return `https://${s}`;
}

/** FRC week is 0-based in DB; display as Week 1, … (same as Discord bot / site). */
function eventWeekDisplay(week) {
  if (week == null || week === "") return "";
  const wi = parseInt(week, 10);
  if (Number.isNaN(wi) || wi < 0) return "";
  return `Week ${wi + 1}`;
}

function yearPrefixFromEventKey(ek) {
  const s = String(ek || "").trim();
  if (s.length >= 4 && /^\d{4}/.test(s)) return s.slice(0, 4);
  return "—";
}

function teamPageLink(teamNumber) {
  const tn = Number(teamNumber);
  if (Number.isNaN(tn)) return escapeHtml(String(teamNumber));
  return `<a href="${SITE}/team/${tn}" target="_blank" rel="noopener">${tn}</a>`;
}

function teamLinksList(arr) {
  if (!Array.isArray(arr) || !arr.length) return "—";
  return arr.map((tn) => teamPageLink(tn)).join(", ");
}

/** Match code like qm12, SF2M3 (aligned with Discord bot). */
function formatMatchCodeLabel(m) {
  const mk = String(m.match_key || "").trim();
  if (mk && mk.includes("_")) {
    return mk.split("_").pop().toUpperCase();
  }
  const cl = String(m.comp_level || "").toLowerCase();
  const sn = m.set_number;
  const mn = m.match_number;
  if (["qf", "sf", "f"].includes(cl) && sn != null && mn != null) {
    return `${cl}${sn}m${mn}`.toUpperCase();
  }
  if (mn != null && cl) return `${cl}${mn}`.toUpperCase();
  return (cl || "?").toUpperCase();
}

function fmtWinProbDisplay(x) {
  if (x == null || x === "") return "—";
  const v = Number(x);
  if (Number.isNaN(v)) return String(x);
  if (v >= 0 && v <= 1) return `${(v * 100).toFixed(1)}%`;
  return fmtNum(v, 2);
}

function formatPredictedTime(ts) {
  if (ts == null || ts === "") return "—";
  const n = Number(ts);
  if (Number.isNaN(n)) return "—";
  try {
    const d = new Date(n * 1000);
    return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
  } catch {
    return "—";
  }
}

const _COMP_LEVEL_RECENCY = { qm: 0, ef: 1, qf: 2, sf: 3, f: 4 };

function matchSortKey(m) {
  const cl = String(m.comp_level || "").toLowerCase().trim();
  const rec = _COMP_LEVEL_RECENCY[cl] ?? 0;
  const sn = parseInt(m.set_number, 10) || 0;
  const mn = parseInt(m.match_number, 10) || 0;
  return [-rec, -sn, -mn];
}

/** Newest-first (elim after quals); same tuple sort as Discord bot — not plain API list reverse. */
function sortMatchesNewestFirst(matches) {
  return [...matches].sort((a, b) => {
    const ka = matchSortKey(a);
    const kb = matchSortKey(b);
    for (let i = 0; i < 3; i++) {
      if (ka[i] !== kb[i]) return ka[i] - kb[i];
    }
    return 0;
  });
}

function setBanner(show, text) {
  const el = document.getElementById("banner");
  if (!show) {
    el.classList.add("hidden");
    el.textContent = "";
    return;
  }
  el.classList.remove("hidden");
  el.textContent = text;
}

function syncApiKeyBanner() {
  chrome.storage.sync.get({ apiKey: "" }, ({ apiKey }) => {
    if (!apiKey) {
      setBanner(
        true,
        "Add your API key in Settings (same X-API-Key as peekorobo.com / Swagger)."
      );
    } else {
      setBanner(false);
    }
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.apiKey) syncApiKeyBanner();
});

document.getElementById("openOptions").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

const tabs = document.querySelectorAll(".tab");
const panels = {
  team: document.getElementById("panel-team"),
  event: document.getElementById("panel-event"),
  discover: document.getElementById("panel-discover"),
  ping: document.getElementById("panel-ping"),
};

tabs.forEach((btn) => {
  btn.addEventListener("click", () => {
    const name = btn.dataset.tab;
    tabs.forEach((t) => {
      const on = t === btn;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
    Object.entries(panels).forEach(([k, el]) => {
      const on = k === name;
      el.classList.toggle("active", on);
      el.hidden = !on;
    });
  });
});

function teamPerfYearKey(p) {
  const y = p?.year;
  const n = parseInt(y, 10);
  return Number.isNaN(n) ? -9999 : n;
}

function bucketEventKeysByYear(eventKeys) {
  const out = {};
  for (const ek of eventKeys) {
    const s = String(ek).trim();
    if (s.length >= 4 && /^\d{4}/.test(s)) {
      const y = parseInt(s.slice(0, 4), 10);
      if (!out[y]) out[y] = [];
      out[y].push(s);
    }
  }
  Object.keys(out).forEach((y) => out[y].sort());
  return out;
}

function formatRegisteredEvents(y, eventsByYear) {
  const keys = eventsByYear[y] || [];
  if (!keys.length) return "";
  const lines = keys.slice(0, 12).map((ek) => {
    const u = `${SITE}/event/${ek}`;
    return `<a href="${u}" target="_blank" rel="noopener">${ek}</a>`;
  });
  const more =
    keys.length > 12 ? `<div class="muted">… and ${keys.length - 12} more</div>` : "";
  return `<div class="muted" style="margin-top:6px">Registered</div><div class="kv-row">${lines.join(" · ")}</div>${more}`;
}

function renderTeamProfile(info) {
  if (!info) return "";
  const nick = String(info.nickname || "").trim();
  const city = String(info.city || "").trim();
  const st = String(info.state_prov || "").trim();
  const ctry = String(info.country || "").trim();
  const loc = [city, st, ctry].filter(Boolean).join(", ");
  const site = normalizeWebsiteUrl(info.website);
  const dk = info.district_key;
  const parts = [];
  if (nick) parts.push(`<div class="meta"><strong>${escapeHtml(nick)}</strong></div>`);
  if (loc) parts.push(`<div class="meta">${escapeHtml(loc)}</div>`);
  if (site) {
    parts.push(
      `<div class="meta"><a href="${escapeHtml(site)}" target="_blank" rel="noopener">Website</a></div>`
    );
  }
  if (dk) parts.push(`<div class="meta muted">District <code>${escapeHtml(String(dk))}</code></div>`);
  return parts.join("");
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatRankLine(p) {
  const parts = [];
  if (p.rank_global != null && p.count_global) {
    parts.push(`World ${p.rank_global}/${p.count_global}`);
  }
  if (p.rank_country != null && p.count_country) {
    parts.push(`Country ${p.rank_country}/${p.count_country}`);
  }
  if (p.rank_state != null && p.count_state) {
    parts.push(`State ${p.rank_state}/${p.count_state}`);
  }
  if (p.rank_district != null && p.count_district) {
    parts.push(`District ${p.rank_district}/${p.count_district}`);
  }
  return parts.length
    ? `<div class="muted">Season ranks · ${escapeHtml(parts.join(" · "))}</div>`
    : "";
}

function renderTeamSeason(p, eventsByYear) {
  const y = p.year;
  const yi = parseInt(y, 10);
  const raw = fmtNum(p.raw);
  const ace = fmtNum(p.ace);
  const conf = fmtNum(p.confidence);
  const w = p.wins,
    l = p.losses,
    t = p.ties;
  const ar = fmtNum(p.auto_raw);
  const tr = fmtNum(p.teleop_raw);
  const eg = fmtNum(p.endgame_raw);
  const rankLine = formatRankLine(p);
  let block = `
    <div class="season">
      <strong>${escapeHtml(String(y))}</strong>
      <span class="muted"> · RAW ${raw} · ACE ${ace} · σ ${conf}</span>
      <div class="muted">${w}–${l}–${t} · Auto ${ar} · Tele ${tr} · End ${eg}</div>`;
  if (rankLine) block += rankLine;
  if (!Number.isNaN(yi) && eventsByYear) {
    block += formatRegisteredEvents(yi, eventsByYear);
  }
  const ep = p.event_perf;
  if (Array.isArray(ep) && ep.length) {
    const lines = ep.slice(0, 8).map((row) => {
      if (!row || typeof row !== "object") return "";
      const ek = String(row.event_key || "?");
      const u = `${SITE}/event/${ek}`;
      return `<div><a href="${u}" target="_blank" rel="noopener">${escapeHtml(ek)}</a> · ACE ${fmtNum(row.ace)} · σ ${fmtNum(row.confidence)} · RAW ${fmtNum(row.raw)} · Auto/Tele/End ${fmtNum(row.auto_raw)}/${fmtNum(row.teleop_raw)}/${fmtNum(row.endgame_raw)}</div>`;
    });
    block += `<div class="muted" style="margin-top:6px">Event perfs</div>${lines.join("")}`;
    if (ep.length > 8) block += `<div class="muted">… and ${ep.length - 8} more</div>`;
  }
  block += "</div>";
  return block;
}

/** Compact table when many seasons (no year filter). */
function renderCompactSeasonTable(sorted) {
  const rows = sorted
    .map(
      (p) =>
        `<tr><td>${escapeHtml(String(p.year))}</td><td>${fmtNum(p.ace)}</td><td>${fmtNum(p.raw)}</td><td>${fmtNum(p.confidence)}</td><td>${p.wins ?? "—"}–${p.losses ?? "—"}–${p.ties ?? "—"}</td></tr>`
    )
    .join("");
  return `<div class="table-wrap"><table class="team-season-table">
    <thead><tr><th>Year</th><th>ACE</th><th>RAW</th><th>σ</th><th>Rec</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

function pagerHtml(pageIdx0, totalPages) {
  const cur = pageIdx0 + 1;
  return `<div class="pager">
    <button type="button" class="btn-ghost pager-prev" ${pageIdx0 <= 0 ? "disabled" : ""}>◀</button>
    <span class="pager-mid">${cur} / ${totalPages}</span>
    <button type="button" class="btn-ghost pager-next" ${pageIdx0 >= totalPages - 1 ? "disabled" : ""}>▶</button>
  </div>`;
}

function mountPaginated(container, rows, pageSize, buildTableInner, options = {}) {
  const wrapExtra = options.wrapClass ? ` ${options.wrapClass}` : "";
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  let page = 0;
  function draw() {
    const slice = rows.slice(page * pageSize, page * pageSize + pageSize);
    const from = rows.length ? page * pageSize + 1 : 0;
    const to = page * pageSize + slice.length;
    const summary = rows.length
      ? `<div class="table-summary">${rows.length} rows · showing ${from}–${to}</div>`
      : "";
    container.innerHTML = `${summary}<div class="table-wrap${wrapExtra}"><table>${buildTableInner(slice)}</table></div>${pagerHtml(page, totalPages)}`;
    container.querySelector(".pager-prev")?.addEventListener("click", () => {
      if (page > 0) {
        page--;
        draw();
      }
    });
    container.querySelector(".pager-next")?.addEventListener("click", () => {
      if (page < totalPages - 1) {
        page++;
        draw();
      }
    });
  }
  draw();
}

function aceSortKey(a, b) {
  const va = parseFloat(a.ace);
  const vb = parseFloat(b.ace);
  if (Number.isNaN(va) && Number.isNaN(vb)) return 0;
  if (Number.isNaN(va)) return 1;
  if (Number.isNaN(vb)) return -1;
  return vb - va;
}

function setupTeamChartsUi(sortedPerfs, primaryTeamNum, yearFilter, showSeasonTrendChart) {
  activeTeamCharts = disposeCharts(activeTeamCharts);
  const Chart = typeof window !== "undefined" ? window.Chart : null;
  if (!Chart) {
    const box = document.querySelector(".team-charts");
    if (box) box.innerHTML = `<div class="msg warn">Chart library not loaded.</div>`;
    return;
  }

  let comparePerfsB = null;
  let compareLabelB = null;

  async function redrawAll() {
    activeTeamCharts = disposeCharts(activeTeamCharts);
    const asc = [...sortedPerfs].sort((a, b) => teamPerfYearKey(a) - teamPerfYearKey(b));
    const cSeason = document.getElementById("canvasTeamSeason");
    const cE = document.getElementById("canvasTeamEvents");
    const cCmp = document.getElementById("canvasTeamCompare");
    const msgEv = document.getElementById("teamChartEventMsg");

    if (showSeasonTrendChart && cSeason) {
      const ch = createTeamSeasonTrendChart(cSeason, asc);
      if (ch) activeTeamCharts.push(ch);
    }

    const sel = document.getElementById("selectTeamSeasonChart");
    let y = NaN;
    if (sel?.value) y = parseInt(sel.value, 10);
    const row = !Number.isNaN(y) ? sortedPerfs.find((p) => parseInt(p.year, 10) === y) : null;

    if (cE) {
      if (row && Array.isArray(row.event_perf) && row.event_perf.length) {
        if (msgEv) {
          msgEv.classList.remove("hidden");
          msgEv.textContent = "Loading event start dates…";
        }
        const startMap = {};
        const seasonY = parseInt(row.year, 10);
        if (!Number.isNaN(seasonY)) {
          try {
            const { status, data } = await eventsForYear(seasonY, { limit: 500 });
            if (status === 200 && Array.isArray(data?.events)) {
              for (const ev of data.events) {
                const ek = ev.event_key;
                const sd = ev.event_data?.start_date;
                if (ek && sd) {
                  startMap[ek] =
                    typeof sd === "string" ? sd.slice(0, 10) : String(sd).slice(0, 10);
                }
              }
            }
          } catch {
            /* keep empty map; chart falls back to event_key order */
          }
        }
        if (msgEv) {
          msgEv.classList.add("hidden");
          msgEv.textContent = "";
        }
        const ch = createTeamEventPerfChart(cE, row, startMap);
        if (ch) activeTeamCharts.push(ch);
      } else {
        if (msgEv) {
          msgEv.classList.remove("hidden");
          msgEv.textContent =
            "No event-by-event perf for this season, or pick another year in the menu.";
        }
      }
    }

    if (cCmp && comparePerfsB?.length) {
      const ch = createTeamCompareChart(cCmp, asc, primaryTeamNum, comparePerfsB, compareLabelB);
      if (ch) activeTeamCharts.push(ch);
    }
  }

  const sel = document.getElementById("selectTeamSeasonChart");
  if (sel) {
    sel.innerHTML = "";
    let firstVal = null;
    for (const p of sortedPerfs) {
      if (!Array.isArray(p.event_perf) || !p.event_perf.length) continue;
      const opt = document.createElement("option");
      opt.value = String(p.year);
      opt.textContent = `${p.year} (${p.event_perf.length} events)`;
      sel.appendChild(opt);
      if (firstVal == null) firstVal = p.year;
    }
    if (sel.options.length) {
      sel.value = String(firstVal);
      sel.disabled = false;
    } else {
      sel.disabled = true;
      const o = document.createElement("option");
      o.value = "";
      o.textContent = "No event-perf rows";
      sel.appendChild(o);
    }
    sel.onchange = () => void redrawAll();
  }

  document.getElementById("btnTeamCompareChart")?.addEventListener("click", async () => {
    const raw = document.getElementById("inputCompareTeam")?.value?.trim();
    const other = parseInt(raw, 10);
    if (Number.isNaN(other) || other < 1) {
      alert("Enter a valid team number to compare.");
      return;
    }
    try {
      const { status, data } = await teamPerfs(other, yearFilter);
      if (status === 404 || !data?.team_perfs?.length) {
        alert(`No performance data for team ${other} with this filter.`);
        comparePerfsB = null;
        compareLabelB = null;
        await redrawAll();
        return;
      }
      comparePerfsB = data.team_perfs;
      compareLabelB = other;
      await redrawAll();
    } catch (err) {
      alert(err.message || String(err));
    }
  });

  void redrawAll();
}

document.getElementById("formTeam").addEventListener("submit", async (e) => {
  e.preventDefault();
  activeTeamCharts = disposeCharts(activeTeamCharts);
  const out = document.getElementById("teamOut");
  out.innerHTML = "";
  const teamNum = parseInt(document.getElementById("teamNum").value, 10);
  const yearRaw = document.getElementById("teamYear").value.trim();
  const year = yearRaw === "" ? null : parseInt(yearRaw, 10);
  if (Number.isNaN(teamNum) || teamNum < 1) {
    out.innerHTML = `<div class="msg warn">Enter a valid team number.</div>`;
    return;
  }

  out.innerHTML = `<div class="muted">Loading…</div>`;
  try {
    const [tp, tl, te] = await Promise.all([
      teamPerfs(teamNum, year),
      teamLookup(teamNum),
      teamEvents(teamNum, null),
    ]);

    let teamInfo = null;
    if (tl.status === 200 && tl.data?.team_info?.[0]) {
      teamInfo = tl.data.team_info[0];
    }

    let eventsByYear = null;
    if (te.status === 200 && Array.isArray(te.data?.events)) {
      eventsByYear = bucketEventKeysByYear(te.data.events.map(String));
    }

    if (tp.status === 404) {
      const profile = teamInfo ? renderTeamProfile(teamInfo) : "";
      const title = teamInfo?.nickname
        ? `Team ${teamNum} · ${escapeHtml(String(teamInfo.nickname))}`
        : `Team ${teamNum}`;
      out.innerHTML = `
        <div class="card">
          <h3><a href="${SITE}/team/${teamNum}" target="_blank" rel="noopener">${title}</a></h3>
          ${profile}
          <div class="msg warn" style="margin-top:8px">No team performance data for this team.</div>
        </div>`;
      return;
    }

    if (tp.status !== 200) {
      out.innerHTML = `<div class="msg err">HTTP ${tp.status} — ${escapeHtml(detailFromApi(tp.data))}</div>`;
      return;
    }

    const perfs = tp.data.team_perfs || [];
    const tn = tp.data.team_number ?? teamNum;
    if (!perfs.length) {
      const profile = teamInfo ? renderTeamProfile(teamInfo) : "";
      out.innerHTML = `
        <div class="card">
          <h3><a href="${SITE}/team/${tn}" target="_blank" rel="noopener">Team ${tn}</a></h3>
          ${profile}
          <div class="msg warn" style="margin-top:8px">No performance rows for this filter.</div>
        </div>`;
      return;
    }

    const sorted = [...perfs].sort((a, b) => teamPerfYearKey(b) - teamPerfYearKey(a));
    const title = teamInfo?.nickname
      ? `Team ${tn} · ${escapeHtml(String(teamInfo.nickname))}`
      : `Team ${tn}`;
    const profileHtml = teamInfo ? renderTeamProfile(teamInfo) : "";
    const showSeasonTrendChart = year == null;
    const seasonsBlock =
      year == null
        ? `<div class="team-seasons-compact">
            <div class="tools-label">Seasons (${sorted.length})</div>
            ${renderCompactSeasonTable(sorted)}
            <div class="team-season-picker">
              <label class="chart-label"><span>Full details for one season</span>
                <select id="teamSeasonDetailSelect">
                  <option value="">— Optional —</option>
                  ${sorted
                    .map(
                      (p) =>
                        `<option value="${escapeHtml(String(p.year))}">${escapeHtml(String(p.year))}</option>`
                    )
                    .join("")}
                </select>
              </label>
              <div id="teamSeasonDetailBody" class="team-season-detail-body"></div>
            </div>
          </div>`
        : sorted.map((p) => renderTeamSeason(p, eventsByYear)).join("");
    const seasonTrendChartBlock = showSeasonTrendChart
      ? `<div class="chart-wrap" id="wrapTeamSeasonChart"><canvas id="canvasTeamSeason" aria-label="Season ACE and RAW"></canvas></div>`
      : `<p class="chart-hint muted">Multi-year trend chart appears when the year field is left blank.</p>`;
    const chartHint =
      showSeasonTrendChart
        ? "ACE &amp; RAW over seasons (chart below); event-to-event within a season; compare two teams’ ACE by year."
        : "Event-to-event within this season; compare two teams’ ACE (same year filter applies to the other team).";
    out.innerHTML = `
      <div class="card">
        <h3><a href="${SITE}/team/${tn}" target="_blank" rel="noopener">${title}</a></h3>
        ${profileHtml}
        ${seasonsBlock}
        <div class="team-tools">
          <div class="tools-label">Tables</div>
          <div class="actions-inline">
            <button type="button" class="btn-ghost" id="btnTeamAwards">Awards</button>
            <button type="button" class="btn-ghost" id="btnTeamEvents">Event history</button>
          </div>
          <div id="teamToolsOut" class="tools-out"></div>
        </div>
        <div class="team-charts">
          <div class="tools-label">Charts</div>
          <p class="chart-hint muted">${chartHint}</p>
          ${seasonTrendChartBlock}
          <div class="chart-controls">
            <label class="chart-label"><span>Season for event curve</span>
              <select id="selectTeamSeasonChart"></select>
            </label>
          </div>
          <div class="chart-wrap"><canvas id="canvasTeamEvents" aria-label="Event progression"></canvas></div>
          <p id="teamChartEventMsg" class="chart-empty hidden"></p>
          <div class="chart-controls">
            <label class="chart-label"><span>Compare team #</span>
              <input type="number" id="inputCompareTeam" min="1" max="99999" placeholder="e.g. 1678" />
            </label>
            <button type="button" class="btn-ghost" id="btnTeamCompareChart">Load compare</button>
          </div>
          <div class="chart-wrap chart-wrap--tall"><canvas id="canvasTeamCompare" aria-label="Compare ACE"></canvas></div>
        </div>
      </div>`;

    if (year == null) {
      const detailSel = document.getElementById("teamSeasonDetailSelect");
      const detailBody = document.getElementById("teamSeasonDetailBody");
      detailSel?.addEventListener("change", () => {
        const v = detailSel.value;
        if (!v || !detailBody) {
          if (detailBody) detailBody.innerHTML = "";
          return;
        }
        const yi = parseInt(v, 10);
        const p = sorted.find((x) => parseInt(x.year, 10) === yi);
        detailBody.innerHTML = p ? renderTeamSeason(p, eventsByYear) : "";
      });
    }

    setupTeamChartsUi(sorted, tn, year, showSeasonTrendChart);

    document.getElementById("btnTeamAwards")?.addEventListener("click", async () => {
      const tools = document.getElementById("teamToolsOut");
      tools.innerHTML = `<div class="muted">Loading awards…</div>`;
      try {
        const { status, data } = await teamAwards(tn, year);
        if (status !== 200) {
          tools.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
          return;
        }
        const awards = data.awards || [];
        if (!awards.length) {
          tools.innerHTML = `<div class="msg warn">No awards in this filter.</div>`;
          return;
        }
        const teamLabel = data.team_number != null ? data.team_number : tn;
        tools.innerHTML = `<div class="muted" style="margin-bottom:6px">Team <strong>${escapeHtml(String(teamLabel))}</strong> · ${awards.length} awards</div><div id="teamAwardsTableMount"></div>`;
        mountPaginated(tools.querySelector("#teamAwardsTableMount"), awards, PAGE_AWARDS, (slice) => {
          const head = `<tr><th>Year</th><th>Award</th><th>Event</th></tr>`;
          const body = slice
            .map((a) => {
              const ek = a.event_key || "";
              const u = `${SITE}/event/${ek}`;
              const yr = yearPrefixFromEventKey(ek);
              return `<tr><td>${escapeHtml(yr)}</td><td>${escapeHtml(String(a.award_name || ""))}</td><td><a href="${u}" target="_blank" rel="noopener"><code>${escapeHtml(ek)}</code></a></td></tr>`;
            })
            .join("");
          return head + body;
        });
      } catch (err) {
        tools.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
      }
    });

    document.getElementById("btnTeamEvents")?.addEventListener("click", async () => {
      const tools = document.getElementById("teamToolsOut");
      tools.innerHTML = `<div class="muted">Loading events…</div>`;
      try {
        const { status, data } = await teamEvents(tn, year);
        if (status !== 200) {
          tools.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
          return;
        }
        const evs = (data.events || []).map(String);
        if (!evs.length) {
          tools.innerHTML = `<div class="msg warn">No events in this filter.</div>`;
          return;
        }
        const teamEvLabel = data.team_number != null ? data.team_number : tn;
        tools.innerHTML = `<div class="muted" style="margin-bottom:6px">Team <strong>${escapeHtml(String(teamEvLabel))}</strong> · ${evs.length} events</div><div id="teamEventsTableMount"></div>`;
        const rows = evs.map((ek) => ({ ek }));
        mountPaginated(tools.querySelector("#teamEventsTableMount"), rows, PAGE_TEAM_EVENTS, (slice) => {
          const head = `<tr><th>Year</th><th>Event</th></tr>`;
          const body = slice
            .map(({ ek }) => {
              const u = `${SITE}/event/${ek}`;
              const yr = yearPrefixFromEventKey(ek);
              return `<tr><td>${escapeHtml(yr)}</td><td><a href="${u}" target="_blank" rel="noopener"><code>${escapeHtml(ek)}</code></a></td></tr>`;
            })
            .join("");
          return head + body;
        });
      } catch (err) {
        tools.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
      }
    });
  } catch (err) {
    out.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
  }
});

function buildEventCard(ev, eventKey) {
  const meta = ev.event_data || {};
  const loc = ev.location_info || {};
  const name = String(meta.name || eventKey).trim();
  const sd = shortIsoDate(meta.start_date);
  const ed = shortIsoDate(meta.end_date);
  const et = String(meta.event_type || "").trim();
  const city = String(loc.city || "").trim();
  const st = String(loc.state_prov || "").trim();
  const ctry = String(loc.country || "").trim();
  const locLine = [city, st, ctry].filter(Boolean).join(", ");
  const site = ev.website && String(ev.website).trim() ? normalizeWebsiteUrl(String(ev.website)) : "";
  const wt = ev.webcast_type;
  const wch = ev.webcast_channel;
  const wc = [wt, wch].filter((x) => x && String(x).trim()).join(" · ");
  const wk = eventWeekDisplay(ev.week);
  const dk = String(ev.district_key || "").trim();
  const dn = String(ev.district_name || "").trim();

  const parts = [
    `<div class="meta"><code>${escapeHtml(eventKey)}</code></div>`,
    `<div class="meta">${sd} → ${ed}</div>`,
  ];
  if (et) parts.push(`<div class="meta">Type: <strong>${escapeHtml(et)}</strong></div>`);
  if (wk) parts.push(`<div class="meta">${escapeHtml(wk)}</div>`);
  if (dk || dn) {
    if (dk && dn) {
      parts.push(`<div class="meta">District <code>${escapeHtml(dk)}</code> · ${escapeHtml(dn)}</div>`);
    } else if (dk) {
      parts.push(`<div class="meta">District <code>${escapeHtml(dk)}</code></div>`);
    } else {
      parts.push(`<div class="meta">District ${escapeHtml(dn)}</div>`);
    }
  }
  if (locLine) parts.push(`<div class="meta">${escapeHtml(locLine)}</div>`);
  if (site) {
    parts.push(
      `<div class="meta"><a href="${escapeHtml(site)}" target="_blank" rel="noopener">Event website</a></div>`
    );
  }
  if (wc) parts.push(`<div class="meta muted">Webcast: ${escapeHtml(wc)}</div>`);

  const siteEvent = `${SITE}/event/${eventKey}`;
  return `
    <div class="card">
      <h3><a href="${siteEvent}" target="_blank" rel="noopener">${escapeHtml(name || eventKey)}</a></h3>
      ${parts.join("")}
      <div class="event-quick">
        <div class="quick-row">
          <input type="number" class="input-match-team" min="1" max="99999" placeholder="Filter matches by team #" />
        </div>
        <div class="quick-row">
          <input type="number" class="input-event-team" min="1" max="99999" placeholder="Team #" />
          <button type="button" class="btn-ghost btn-rank-one">Rank</button>
          <button type="button" class="btn-ghost btn-snapshot-perf">ACE</button>
        </div>
      </div>
      <div class="event-actions">
        <button type="button" class="btn-ghost btn-rankings">Rankings</button>
        <button type="button" class="btn-ghost btn-perfs">Metrics</button>
        <button type="button" class="btn-ghost btn-event-teams">Teams</button>
        <button type="button" class="btn-ghost btn-ev-awards">Awards</button>
        <button type="button" class="btn-ghost btn-matches">Matches</button>
        <button type="button" class="btn-ghost btn-event-charts">Charts</button>
      </div>
      <div class="event-extra"></div>
      <div id="eventChartsPanel" class="event-charts-panel" hidden></div>
    </div>`;
}

document.getElementById("formEvent").addEventListener("submit", async (e) => {
  e.preventDefault();
  activeEventCharts = disposeCharts(activeEventCharts);
  const out = document.getElementById("eventOut");
  out.innerHTML = "";
  const key = document.getElementById("eventKey").value.trim();
  if (!key) {
    out.innerHTML = `<div class="msg warn">Enter an event key.</div>`;
    return;
  }
  const year = yearFromEventKey(key);
  if (year == null) {
    out.innerHTML = `<div class="msg warn">Event key must start with a season year (e.g. 2025txdal).</div>`;
    return;
  }

  out.innerHTML = `<div class="muted">Loading…</div>`;
  try {
    const { status, data } = await eventsForYear(year, { limit: 500 });
    if (status !== 200) {
      out.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
      return;
    }
    const events = data.events || [];
    const match = events.find((ev) => ev.event_key === key);
    if (!match) {
      out.innerHTML = `<div class="card">
        <h3><a href="${SITE}/event/${escapeHtml(key)}" target="_blank" rel="noopener">${escapeHtml(key)}</a></h3>
        <div class="msg warn">No metadata for this key in the ${year} event list. Check the key or sync delay.</div>
      </div>`;
      return;
    }
    out.innerHTML = buildEventCard(match, key);
    attachEventCardHandlers(out, key);
  } catch (err) {
    out.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
  }
});

function attachEventCardHandlers(container, eventKey) {
  const extra = container.querySelector(".event-extra");

  container.querySelector(".btn-rankings")?.addEventListener("click", async () => {
    extra.innerHTML = `<div class="muted">Loading rankings…</div>`;
    try {
      const { status, data } = await eventRankings(eventKey);
      if (status === 404) {
        extra.innerHTML = `<div class="msg warn">No rankings for this event.</div>`;
        return;
      }
      if (status !== 200) {
        extra.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
        return;
      }
      const rows = data.event_rankings || [];
      if (!rows.length) {
        extra.innerHTML = `<div class="msg warn">No ranking rows.</div>`;
        return;
      }
      const ekRow = escapeHtml(String(data.event_key || eventKey));
      extra.innerHTML = `<div class="muted" style="margin-bottom:6px">Event <code>${ekRow}</code></div><div id="rankTableMount"></div>`;
      mountPaginated(extra.querySelector("#rankTableMount"), rows, PAGE_RANKINGS, (slice) => {
        const head = `<tr><th>#</th><th>Team</th><th>W–L–T</th><th>DQ</th></tr>`;
        const body = slice
          .map(
            (r) =>
              `<tr><td>${r.rank}</td><td>${teamPageLink(r.team_number)}</td><td>${r.wins}–${r.losses}–${r.ties}</td><td>${r.dq ?? 0}</td></tr>`
          )
          .join("");
        return head + body;
      });
    } catch (err) {
      extra.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
    }
  });

  container.querySelector(".btn-perfs")?.addEventListener("click", async () => {
    extra.innerHTML = `<div class="muted">Loading metrics…</div>`;
    try {
      const { status, data } = await eventPerfs(eventKey);
      if (status !== 200) {
        extra.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
        return;
      }
      const perfs = data.perfs || [];
      if (!perfs.length) {
        extra.innerHTML = `<div class="msg warn">No per-team metrics.</div>`;
        return;
      }
      const sorted = [...perfs].sort(aceSortKey);
      const ranked = sorted.map((p, i) => ({ ...p, _rank: i + 1 }));
      const ekPerf = escapeHtml(String(data.event_key || eventKey));
      extra.innerHTML = `<div class="muted" style="margin-bottom:8px">${perfs.length} teams · sorted by ACE · <code>${ekPerf}</code></div><div id="perfTableMount"></div>`;
      const tableMount = extra.querySelector("#perfTableMount");
      mountPaginated(
        tableMount,
        ranked,
        PAGE_EVENT_PERFS,
        (slice) => {
          const head = `<tr><th>#</th><th>Team</th><th>ACE</th><th>σ</th><th>RAW</th><th>Auto</th><th>Tele</th><th>End</th></tr>`;
          const body = slice
            .map(
              (p) =>
                `<tr><td>${p._rank}</td><td>${teamPageLink(p.team_number)}</td><td>${fmtNum(p.ace)}</td><td>${fmtNum(p.confidence)}</td><td>${fmtNum(p.raw)}</td><td>${fmtNum(p.auto_raw)}</td><td>${fmtNum(p.teleop_raw)}</td><td>${fmtNum(p.endgame_raw)}</td></tr>`
            )
            .join("");
          return head + body;
        },
        { wrapClass: "table-wrap--wide" }
      );
    } catch (err) {
      extra.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
    }
  });

  container.querySelector(".btn-ev-awards")?.addEventListener("click", async () => {
    extra.innerHTML = `<div class="muted">Loading awards…</div>`;
    try {
      const { status, data } = await eventAwards(eventKey);
      if (status !== 200) {
        extra.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
        return;
      }
      const rows = data.teams_and_awards || [];
      if (!rows.length) {
        extra.innerHTML = `<div class="msg warn">No awards returned.</div>`;
        return;
      }
      const ekAw = escapeHtml(String(data.event_key || eventKey));
      extra.innerHTML = `<div class="muted" style="margin-bottom:6px">Event <code>${ekAw}</code></div><div id="evAwardsTableMount"></div>`;
      mountPaginated(extra.querySelector("#evAwardsTableMount"), rows, PAGE_AWARDS, (slice) => {
        const head = `<tr><th>Team</th><th>Award</th></tr>`;
        const body = slice
          .map(
            (r) =>
              `<tr><td>${teamPageLink(r.team_number)}</td><td>${escapeHtml(String(r.award_name || ""))}</td></tr>`
          )
          .join("");
        return head + body;
      });
    } catch (err) {
      extra.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
    }
  });

  container.querySelector(".btn-matches")?.addEventListener("click", async () => {
    extra.innerHTML = `<div class="muted">Loading matches…</div>`;
    try {
      const teamFilterRaw = container.querySelector(".input-match-team")?.value?.trim();
      const teamFilter =
        teamFilterRaw && !Number.isNaN(parseInt(teamFilterRaw, 10))
          ? parseInt(teamFilterRaw, 10)
          : "";
      const { status, data } = await eventMatches(eventKey, teamFilter);
      if (status !== 200) {
        extra.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
        return;
      }
      const matches = data.matches || [];
      if (!matches.length) {
        extra.innerHTML = `<div class="msg warn">No matches returned.</div>`;
        return;
      }
      const ordered = sortMatchesNewestFirst(matches);
      const filterNote = teamFilter ? ` · team ${teamFilter}` : "";
      const ekMat = escapeHtml(String(data.event_key || eventKey));
      extra.innerHTML = `<div class="muted" style="margin-bottom:8px">${matches.length} matches · newest first (by round)${filterNote} · <code>${ekMat}</code></div><div id="matchTableMount"></div>`;
      const matchMount = extra.querySelector("#matchTableMount");
      mountPaginated(
        matchMount,
        ordered,
        PAGE_MATCHES,
        (slice) => {
          const head = `<tr><th>Code</th><th>match_key</th><th>Lvl</th><th>Set</th><th>#</th><th>Score</th><th>Red</th><th>Blue</th><th>Win</th><th>P(red)</th><th>P(blue)</th><th>Video</th><th>Pred (UTC)</th></tr>`;
          const body = slice
            .map((m) => {
              const code = escapeHtml(formatMatchCodeLabel(m));
              const mk = String(m.match_key || "");
              const mkTitle = escapeHtml(mk);
              const mkShow =
                mk.length > 28 ? `${escapeHtml(mk.slice(0, 26))}…` : escapeHtml(mk);
              const cl = escapeHtml(String(m.comp_level || ""));
              const sn = m.set_number ?? "—";
              const mn = m.match_number ?? "—";
              const rs = m.red_score ?? "—";
              const bs = m.blue_score ?? "—";
              const win = escapeHtml(String(m.winning_alliance || "—"));
              const yk = String(m.youtube_key || "").trim();
              const vid = yk
                ? `<a href="https://www.youtube.com/watch?v=${escapeHtml(yk)}" target="_blank" rel="noopener">▶</a>`
                : "—";
              return `<tr>
                <td><code>${code}</code></td>
                <td class="cell-mono" title="${mkTitle}"><code>${mkShow}</code></td>
                <td>${cl}</td><td>${sn}</td><td>${mn}</td>
                <td><strong>${rs}</strong>–<strong>${bs}</strong></td>
                <td>${teamLinksList(m.red_teams)}</td><td>${teamLinksList(m.blue_teams)}</td><td>${win}</td>
                <td>${fmtWinProbDisplay(m.red_win_prob)}</td><td>${fmtWinProbDisplay(m.blue_win_prob)}</td>
                <td>${vid}</td><td>${escapeHtml(formatPredictedTime(m.predicted_time))}</td>
              </tr>`;
            })
            .join("");
          return head + body;
        },
        { wrapClass: "table-wrap--wide table-wrap--dense" }
      );
    } catch (err) {
      extra.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
    }
  });

  container.querySelector(".btn-event-teams")?.addEventListener("click", async () => {
    extra.innerHTML = `<div class="muted">Loading teams…</div>`;
    try {
      const { status, data } = await eventTeams(eventKey);
      if (status !== 200) {
        extra.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
        return;
      }
      const teams = data.teams || [];
      if (!teams.length) {
        extra.innerHTML = `<div class="msg warn">No teams listed for this event.</div>`;
        return;
      }
      const sorted = [...teams].sort((a, b) => a.team_number - b.team_number);
      const ekTeams = escapeHtml(String(data.event_key || eventKey));
      extra.innerHTML = `<div class="muted" style="margin-bottom:8px">${teams.length} teams · <code>${ekTeams}</code></div><div id="eventTeamsMount"></div>`;
      const mount = extra.querySelector("#eventTeamsMount");
      mountPaginated(
        mount,
        sorted,
        PAGE_EVENT_TEAMS,
        (slice) => {
          const head = `<tr><th>#</th><th>Nickname</th><th>City</th><th>St</th><th>Country</th></tr>`;
          const body = slice
            .map((t) => {
              return `<tr><td>${teamPageLink(t.team_number)}</td><td>${escapeHtml(String(t.nickname || ""))}</td><td>${escapeHtml(String(t.city || ""))}</td><td>${escapeHtml(String(t.state_prov || ""))}</td><td>${escapeHtml(String(t.country || ""))}</td></tr>`;
            })
            .join("");
          return head + body;
        },
        { wrapClass: "table-wrap--wide" }
      );
    } catch (err) {
      extra.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
    }
  });

  function readQuickTeamNum() {
    const raw = container.querySelector(".input-event-team")?.value?.trim();
    const n = parseInt(raw, 10);
    if (Number.isNaN(n) || n < 1) return null;
    return n;
  }

  container.querySelector(".btn-rank-one")?.addEventListener("click", async () => {
    const tn = readQuickTeamNum();
    if (tn == null) {
      extra.innerHTML = `<div class="msg warn">Enter a team number.</div>`;
      return;
    }
    extra.innerHTML = `<div class="muted">Loading rank…</div>`;
    try {
      const { status, data } = await eventTeamRanking(eventKey, tn);
      if (status === 404) {
        extra.innerHTML = `<div class="msg warn">No ranking for team ${tn} at this event.</div>`;
        return;
      }
      if (status !== 200) {
        extra.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
        return;
      }
      const rows = data.event_rankings || [];
      if (!rows.length) {
        extra.innerHTML = `<div class="msg warn">No ranking row returned.</div>`;
        return;
      }
      const r = rows[0];
      extra.innerHTML = `<div class="card" style="margin:0">
        <div class="meta">Team <strong>${r.team_number}</strong> · Rank <strong>${r.rank}</strong></div>
        <div class="muted">${r.wins}–${r.losses}–${r.ties} · DQ ${r.dq ?? 0}</div>
      </div>`;
    } catch (err) {
      extra.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
    }
  });

  container.querySelector(".btn-snapshot-perf")?.addEventListener("click", async () => {
    const tn = readQuickTeamNum();
    if (tn == null) {
      extra.innerHTML = `<div class="msg warn">Enter a team number.</div>`;
      return;
    }
    extra.innerHTML = `<div class="muted">Loading metrics…</div>`;
    try {
      const { status, data } = await teamEventPerf(eventKey, tn);
      if (status === 404) {
        extra.innerHTML = `<div class="msg warn">No event metrics for team ${tn}.</div>`;
        return;
      }
      if (status !== 200) {
        extra.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
        return;
      }
      extra.innerHTML = `<div class="card" style="margin:0">
        <div class="meta">Team <strong>${data.team_number}</strong> at <code>${escapeHtml(String(data.event_key || eventKey))}</code></div>
        <div class="muted">ACE ${fmtNum(data.ace)} · RAW ${fmtNum(data.raw)} · σ ${fmtNum(data.confidence)}</div>
        <div class="muted">Auto ${fmtNum(data.auto_raw)} · Tele ${fmtNum(data.teleop_raw)} · End ${fmtNum(data.endgame_raw)}</div>
      </div>`;
    } catch (err) {
      extra.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
    }
  });

  const chartPanel = container.querySelector("#eventChartsPanel");
  container.querySelector(".btn-event-charts")?.addEventListener("click", async () => {
    if (!chartPanel) return;
    if (typeof window.Chart === "undefined") {
      chartPanel.hidden = false;
      chartPanel.innerHTML = `<div class="msg warn">Chart library not loaded.</div>`;
      return;
    }
    chartPanel.hidden = false;
    activeEventCharts = disposeCharts(activeEventCharts);
    chartPanel.innerHTML = `<div class="muted">Loading charts…</div>`;
    try {
      const { status, data } = await eventPerfs(eventKey);
      if (status !== 200) {
        chartPanel.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
        return;
      }
      const perfs = data.perfs || [];
      if (!perfs.length) {
        chartPanel.innerHTML = `<div class="msg warn">No per-team metrics for charts.</div>`;
        return;
      }
      const ek = escapeHtml(String(data.event_key || eventKey));
      chartPanel.innerHTML = `
        <div class="tools-label">Charts</div>
        <p class="chart-hint muted">Top teams by ACE (horizontal bars) · RAW vs ACE scatter (each point = one team)</p>
        <div class="muted" style="margin-bottom:6px">Event <code>${ek}</code> · ${perfs.length} teams</div>
        <div class="chart-wrap chart-wrap--tall"><canvas id="canvasEventBar" aria-label="ACE bar chart"></canvas></div>
        <div class="chart-wrap chart-wrap--tall"><canvas id="canvasEventScatter" aria-label="RAW vs ACE"></canvas></div>`;
      const cBar = chartPanel.querySelector("#canvasEventBar");
      const cSc = chartPanel.querySelector("#canvasEventScatter");
      const ch1 = createEventAceBarChart(cBar, perfs);
      const ch2 = createEventAceRawScatter(cSc, perfs);
      activeEventCharts = [];
      if (ch1) activeEventCharts.push(ch1);
      if (ch2) activeEventCharts.push(ch2);
    } catch (err) {
      chartPanel.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
    }
  });
}

function buildDiscoverTeamsParams() {
  const params = {};
  const y = document.getElementById("discYearTm").value.trim();
  if (y !== "") {
    const yi = parseInt(y, 10);
    if (!Number.isNaN(yi)) params.year = yi;
  }
  const st = document.getElementById("discStateTm").value.trim();
  if (st) params.state_prov = st;
  const dk = document.getElementById("discDistTm").value.trim();
  if (dk) params.district_key = dk;
  return params;
}

async function loadDiscoverTeamsPage(isMore) {
  const out = document.getElementById("discoverTeamsOut");
  const btnMore = document.getElementById("btnDiscoverTeamsMore");
  if (!discoverTeamsFilter) return;
  out.innerHTML = `<div class="muted">Loading…</div>`;
  try {
    const params = { limit: 25, ...discoverTeamsFilter };
    if (isMore && discoverTeamsNext != null) {
      params.next_team_number = discoverTeamsNext;
    }
    const { status, data } = await teamsSearch(params);
    if (status !== 200) {
      out.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
      btnMore.disabled = true;
      return;
    }
    const batch = data.team_info || [];
    discoverTeamsRows = isMore ? [...discoverTeamsRows, ...batch] : batch;
    discoverTeamsNext = data.next ?? null;
    btnMore.disabled = discoverTeamsNext == null;
    if (!discoverTeamsRows.length) {
      out.innerHTML = `<div class="msg warn">No teams found.</div>`;
      return;
    }
    mountPaginated(
      out,
      discoverTeamsRows,
      PAGE_TEAM_EVENTS,
      (slice) => {
        const head = `<tr><th>#</th><th>Nickname</th><th>City</th><th>St</th><th>Country</th><th>District</th></tr>`;
        const body = slice
          .map((t) => {
            const dk = t.district_key != null && String(t.district_key).trim() ? String(t.district_key) : "—";
            return `<tr><td>${teamPageLink(t.team_number)}</td><td>${escapeHtml(String(t.nickname || ""))}</td><td>${escapeHtml(String(t.city || ""))}</td><td>${escapeHtml(String(t.state_prov || ""))}</td><td>${escapeHtml(String(t.country || ""))}</td><td><code>${escapeHtml(dk)}</code></td></tr>`;
          })
          .join("");
        return head + body;
      },
      { wrapClass: "table-wrap--wide" }
    );
  } catch (err) {
    out.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
    btnMore.disabled = true;
  }
}

document.getElementById("formDiscoverEvents").addEventListener("submit", async (e) => {
  e.preventDefault();
  const out = document.getElementById("discoverEventsOut");
  const yearRaw = document.getElementById("discYearEv").value.trim();
  const year = parseInt(yearRaw, 10);
  if (Number.isNaN(year) || year < 1992) {
    out.innerHTML = `<div class="msg warn">Enter a valid year.</div>`;
    return;
  }
  const state = document.getElementById("discStateEv").value.trim();
  const district = document.getElementById("discDistEv").value.trim();
  out.innerHTML = `<div class="muted">Loading…</div>`;
  try {
    const params = { limit: 100 };
    if (state) params.state_prov = state;
    if (district) params.district_key = district;
    const { status, data } = await eventsForYear(year, params);
    if (status !== 200) {
      out.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
      return;
    }
    const evs = data.events || [];
    if (!evs.length) {
      out.innerHTML = `<div class="msg warn">No events for this filter.</div>`;
      return;
    }
    mountPaginated(
      out,
      evs,
      PAGE_DISCOVER_EVENTS,
      (slice) => {
        const head = `<tr><th>Event</th><th>Key</th><th>Type</th><th>Week</th><th>District</th><th>Where</th><th>Dates</th><th>Site</th><th>Webcast</th></tr>`;
        const body = slice
          .map((ev) => {
            const meta = ev.event_data || {};
            const loc = ev.location_info || {};
            const name = String(meta.name || ev.event_key || "").trim();
            const ek = ev.event_key || "";
            const sd = shortIsoDate(meta.start_date);
            const ed = shortIsoDate(meta.end_date);
            const u = `${SITE}/event/${ek}`;
            const et = String(meta.event_type || "").trim() || "—";
            const wk = eventWeekDisplay(ev.week) || "—";
            const dk = String(ev.district_key || "").trim();
            const dn = String(ev.district_name || "").trim();
            const dist =
              dk && dn ? `${dk} · ${dn}` : dk || dn || "—";
            const where = [loc.city, loc.state_prov, loc.country].filter(Boolean).join(", ") || "—";
            const site = ev.website && String(ev.website).trim() ? normalizeWebsiteUrl(String(ev.website)) : "";
            const siteCell = site
              ? `<a href="${escapeHtml(site)}" target="_blank" rel="noopener">link</a>`
              : "—";
            const wc = [ev.webcast_type, ev.webcast_channel]
              .filter((x) => x && String(x).trim())
              .join(" · ") || "—";
            return `<tr><td>${escapeHtml(name)}</td><td><a href="${u}" target="_blank" rel="noopener"><code>${escapeHtml(ek)}</code></a></td><td>${escapeHtml(et)}</td><td>${escapeHtml(wk)}</td><td>${escapeHtml(dist)}</td><td>${escapeHtml(where)}</td><td>${escapeHtml(sd)}–${escapeHtml(ed)}</td><td>${siteCell}</td><td>${escapeHtml(wc)}</td></tr>`;
          })
          .join("");
        return head + body;
      },
      { wrapClass: "table-wrap--wide table-wrap--dense" }
    );
  } catch (err) {
    out.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
  }
});

document.getElementById("formDiscoverTeams").addEventListener("submit", async (e) => {
  e.preventDefault();
  const out = document.getElementById("discoverTeamsOut");
  const btnMore = document.getElementById("btnDiscoverTeamsMore");
  discoverTeamsFilter = buildDiscoverTeamsParams();
  if (
    discoverTeamsFilter.year == null &&
    !discoverTeamsFilter.state_prov &&
    !discoverTeamsFilter.district_key
  ) {
    out.innerHTML = `<div class="msg warn">Enter at least one of year, state, or district.</div>`;
    btnMore.disabled = true;
    return;
  }
  discoverTeamsRows = [];
  discoverTeamsNext = null;
  await loadDiscoverTeamsPage(false);
});

document.getElementById("btnDiscoverTeamsMore").addEventListener("click", () => {
  if (discoverTeamsNext == null) return;
  loadDiscoverTeamsPage(true);
});

document.getElementById("formDiscoverSnap").addEventListener("submit", async (e) => {
  e.preventDefault();
  const out = document.getElementById("discoverSnapOut");
  const ek = document.getElementById("discSnapEvent").value.trim();
  const tn = parseInt(document.getElementById("discSnapTeam").value, 10);
  if (!ek || Number.isNaN(tn) || tn < 1) {
    out.innerHTML = `<div class="msg warn">Enter event key and team number.</div>`;
    return;
  }
  out.innerHTML = `<div class="muted">Loading…</div>`;
  try {
    const [rankRes, perfRes] = await Promise.all([
      eventTeamRanking(ek, tn),
      teamEventPerf(ek, tn),
    ]);
    const rankOk = rankRes.status === 200 && (rankRes.data?.event_rankings?.length ?? 0) > 0;
    const perfOk = perfRes.status === 200 && perfRes.data && typeof perfRes.data === "object";

    let html = `<div class="discover-snap-grid">`;
    if (rankOk) {
      const r = rankRes.data.event_rankings[0];
      html += `<div class="card">
        <div class="tools-label">Qual ranking</div>
        <div class="meta">Rank <strong>${r.rank}</strong> · ${r.wins}–${r.losses}–${r.ties} · DQ ${r.dq ?? 0}</div>
      </div>`;
    } else if (rankRes.status === 404) {
      html += `<div class="msg warn">No qualification ranking for this team at this event.</div>`;
    } else if (!rankOk) {
      html += `<div class="msg err">Ranking: HTTP ${rankRes.status} — ${escapeHtml(detailFromApi(rankRes.data))}</div>`;
    }

    if (perfOk) {
      const d = perfRes.data;
      html += `<div class="card">
        <div class="tools-label">Event ACE / RAW</div>
        <div class="meta">ACE ${fmtNum(d.ace)} · RAW ${fmtNum(d.raw)} · σ ${fmtNum(d.confidence)}</div>
        <div class="muted">Auto ${fmtNum(d.auto_raw)} · Tele ${fmtNum(d.teleop_raw)} · End ${fmtNum(d.endgame_raw)}</div>
      </div>`;
    } else if (perfRes.status === 404) {
      html += `<div class="msg warn">No event metrics for this team.</div>`;
    } else if (!perfOk) {
      html += `<div class="msg err">Metrics: HTTP ${perfRes.status} — ${escapeHtml(detailFromApi(perfRes.data))}</div>`;
    }
    html += `</div>`;
    out.innerHTML = html;
  } catch (err) {
    out.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
  }
});

document.getElementById("btnPing").addEventListener("click", async () => {
  const out = document.getElementById("pingOut");
  out.innerHTML = `<div class="muted">Pinging…</div>`;
  try {
    const { status, data } = await authorize();
    if (status === 200 && data.authorized) {
      chrome.storage.sync.get({ apiBase: "https://www.peekorobo.com/api" }, (items) => {
        const base = (items.apiBase || "https://www.peekorobo.com/api").replace(/\/+$/, "");
        out.innerHTML = `<div class="msg ok">Authorized. Base <code>${escapeHtml(base)}</code></div>`;
      });
      return;
    }
    if (status === 401) {
      out.innerHTML = `<div class="msg err">Unauthorized — check your API key in Settings.</div>`;
      return;
    }
    out.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
  } catch (err) {
    out.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
  }
});

syncApiKeyBanner();
