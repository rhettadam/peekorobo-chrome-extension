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
} from "./api.js";

const SITE = "https://www.peekorobo.com";

const PAGE_RANKINGS = 12;
const PAGE_EVENT_PERFS = 12;
const PAGE_AWARDS = 10;
const PAGE_MATCHES = 8;
const PAGE_TEAM_EVENTS = 15;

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
  let block = `
    <div class="season">
      <strong>${escapeHtml(String(y))}</strong>
      <span class="muted"> · RAW ${raw} · ACE ${ace} · σ ${conf}</span>
      <div class="muted">${w}–${l}–${t} · Auto ${ar} · Tele ${tr} · End ${eg}</div>`;
  if (!Number.isNaN(yi) && eventsByYear) {
    block += formatRegisteredEvents(yi, eventsByYear);
  }
  const ep = p.event_perf;
  if (Array.isArray(ep) && ep.length) {
    const lines = ep.slice(0, 8).map((row) => {
      if (!row || typeof row !== "object") return "";
      const ek = String(row.event_key || "?");
      const u = `${SITE}/event/${ek}`;
      return `<div><a href="${u}" target="_blank" rel="noopener">${escapeHtml(ek)}</a> · ACE ${fmtNum(row.ace)} · RAW ${fmtNum(row.raw)}</div>`;
    });
    block += `<div class="muted" style="margin-top:6px">Event perfs</div>${lines.join("")}`;
    if (ep.length > 8) block += `<div class="muted">… and ${ep.length - 8} more</div>`;
  }
  block += "</div>";
  return block;
}

function pagerHtml(pageIdx0, totalPages) {
  const cur = pageIdx0 + 1;
  return `<div class="pager">
    <button type="button" class="btn-ghost pager-prev" ${pageIdx0 <= 0 ? "disabled" : ""}>◀</button>
    <span class="pager-mid">${cur} / ${totalPages}</span>
    <button type="button" class="btn-ghost pager-next" ${pageIdx0 >= totalPages - 1 ? "disabled" : ""}>▶</button>
  </div>`;
}

function mountPaginated(container, rows, pageSize, buildTableInner) {
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  let page = 0;
  function draw() {
    const slice = rows.slice(page * pageSize, page * pageSize + pageSize);
    const from = rows.length ? page * pageSize + 1 : 0;
    const to = page * pageSize + slice.length;
    const summary = rows.length
      ? `<div class="table-summary">${rows.length} rows · showing ${from}–${to}</div>`
      : "";
    container.innerHTML = `${summary}<div class="table-wrap"><table>${buildTableInner(slice)}</table></div>${pagerHtml(page, totalPages)}`;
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

document.getElementById("formTeam").addEventListener("submit", async (e) => {
  e.preventDefault();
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
    const seasonsHtml = sorted.map((p) => renderTeamSeason(p, eventsByYear)).join("");
    out.innerHTML = `
      <div class="card">
        <h3><a href="${SITE}/team/${tn}" target="_blank" rel="noopener">${title}</a></h3>
        ${profileHtml}
        ${seasonsHtml}
        <div class="team-tools">
          <div class="tools-label">Tables</div>
          <div class="actions-inline">
            <button type="button" class="btn-ghost" id="btnTeamAwards">Awards</button>
            <button type="button" class="btn-ghost" id="btnTeamEvents">Event history</button>
          </div>
          <div id="teamToolsOut" class="tools-out"></div>
        </div>
      </div>`;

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
        mountPaginated(tools, awards, PAGE_AWARDS, (slice) => {
          const head = `<tr><th>Award</th><th>Event</th></tr>`;
          const body = slice
            .map((a) => {
              const ek = a.event_key || "";
              const u = `${SITE}/event/${ek}`;
              return `<tr><td>${escapeHtml(String(a.award_name || ""))}</td><td><a href="${u}" target="_blank" rel="noopener">${escapeHtml(ek)}</a></td></tr>`;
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
        const rows = evs.map((ek) => ({ ek }));
        mountPaginated(tools, rows, PAGE_TEAM_EVENTS, (slice) => {
          const head = `<tr><th>Event key</th></tr>`;
          const body = slice
            .map(({ ek }) => {
              const u = `${SITE}/event/${ek}`;
              return `<tr><td><a href="${u}" target="_blank" rel="noopener">${escapeHtml(ek)}</a></td></tr>`;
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

  const parts = [
    `<div class="meta"><code>${escapeHtml(eventKey)}</code></div>`,
    `<div class="meta">${sd} → ${ed}</div>`,
  ];
  if (et) parts.push(`<div class="meta">Type: <strong>${escapeHtml(et)}</strong></div>`);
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
      <div class="event-actions">
        <button type="button" class="btn-ghost btn-rankings">Rankings</button>
        <button type="button" class="btn-ghost btn-perfs">Metrics</button>
        <button type="button" class="btn-ghost btn-ev-awards">Awards</button>
        <button type="button" class="btn-ghost btn-matches">Matches</button>
      </div>
      <div class="event-extra"></div>
    </div>`;
}

document.getElementById("formEvent").addEventListener("submit", async (e) => {
  e.preventDefault();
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
      mountPaginated(extra, rows, PAGE_RANKINGS, (slice) => {
        const head = `<tr><th>#</th><th>Team</th><th>W–L–T</th><th>DQ</th></tr>`;
        const body = slice
          .map(
            (r) =>
              `<tr><td>${r.rank}</td><td>${r.team_number}</td><td>${r.wins}–${r.losses}–${r.ties}</td><td>${r.dq ?? 0}</td></tr>`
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
      extra.innerHTML = `<div class="muted" style="margin-bottom:8px">${perfs.length} teams · sorted by ACE</div><div id="perfTableMount"></div>`;
      const tableMount = extra.querySelector("#perfTableMount");
      mountPaginated(tableMount, ranked, PAGE_EVENT_PERFS, (slice) => {
        const head = `<tr><th>#</th><th>Team</th><th>ACE</th><th>RAW</th><th>Auto</th><th>Tele</th><th>End</th></tr>`;
        const body = slice
          .map(
            (p) =>
              `<tr><td>${p._rank}</td><td>${p.team_number}</td><td>${fmtNum(p.ace)}</td><td>${fmtNum(p.raw)}</td><td>${fmtNum(p.auto_raw)}</td><td>${fmtNum(p.teleop_raw)}</td><td>${fmtNum(p.endgame_raw)}</td></tr>`
          )
          .join("");
        return head + body;
      });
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
      mountPaginated(extra, rows, PAGE_AWARDS, (slice) => {
        const head = `<tr><th>Team</th><th>Award</th></tr>`;
        const body = slice
          .map(
            (r) =>
              `<tr><td>${r.team_number}</td><td>${escapeHtml(String(r.award_name || ""))}</td></tr>`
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
      const { status, data } = await eventMatches(eventKey);
      if (status !== 200) {
        extra.innerHTML = `<div class="msg err">HTTP ${status} — ${escapeHtml(detailFromApi(data))}</div>`;
        return;
      }
      const matches = data.matches || [];
      if (!matches.length) {
        extra.innerHTML = `<div class="msg warn">No matches returned.</div>`;
        return;
      }
      const rev = [...matches].reverse();
      extra.innerHTML = `<div class="muted" style="margin-bottom:8px">${matches.length} matches · newest first</div><div id="matchTableMount"></div>`;
      const matchMount = extra.querySelector("#matchTableMount");
      mountPaginated(matchMount, rev, PAGE_MATCHES, (slice) => {
        const head = `<tr><th>Match</th><th>Score</th><th>Red</th><th>Blue</th><th>Win</th></tr>`;
        const body = slice
          .map((m) => {
            const cl = m.comp_level || "";
            const mn = m.match_number ?? "";
            const label = `${escapeHtml(String(cl))}${escapeHtml(String(mn))}`;
            const rs = m.red_score ?? "—";
            const bs = m.blue_score ?? "—";
            const red = (m.red_teams || []).join(",");
            const blue = (m.blue_teams || []).join(",");
            const win = m.winning_alliance || "—";
            return `<tr><td><code>${label}</code></td><td><strong>${rs}</strong>–<strong>${bs}</strong></td><td>${escapeHtml(red)}</td><td>${escapeHtml(blue)}</td><td>${escapeHtml(String(win))}</td></tr>`;
          })
          .join("");
        return head + body;
      });
    } catch (err) {
      extra.innerHTML = `<div class="msg err">${escapeHtml(err.message || String(err))}</div>`;
    }
  });
}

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
