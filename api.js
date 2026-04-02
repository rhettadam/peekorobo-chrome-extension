/**
 * Peekorobo HTTP API client — paths align with discord_bot/bot.py PeekoroboApi.
 * Default base is peekorobo.com API prefix (no trailing slash in storage).
 */

const DEFAULT_API_BASE = "https://www.peekorobo.com/api";

async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(
      { apiKey: "", apiBase: DEFAULT_API_BASE },
      resolve
    );
  });
}

function normalizeBase(raw) {
  const s = (raw || DEFAULT_API_BASE).trim().replace(/\/+$/, "");
  return s || DEFAULT_API_BASE;
}

/** Join base (any depth, e.g. .../api) with an API path; avoids `/path` eating the /api prefix. */
function resolveApiUrl(baseRaw, path) {
  const base = normalizeBase(baseRaw).replace(/\/+$/, "") + "/";
  const p = String(path).replace(/^\/+/, "");
  return new URL(p, base);
}

async function apiFetch(path, params) {
  const { apiKey, apiBase } = await getSettings();
  if (!apiKey) {
    throw new Error("Missing API key — open extension options.");
  }
  const url = resolveApiUrl(apiBase, path);
  if (params && typeof params === "object") {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(k, String(v));
      }
    });
  }
  const res = await fetch(url.toString(), {
    headers: { "X-API-Key": apiKey },
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  return { status: res.status, data };
}

export async function authorize() {
  return apiFetch("/authorize");
}

export async function teamPerfs(teamNumber, year) {
  const params = {};
  if (year != null && year !== "") params.year = year;
  return apiFetch(`/team_perfs/${teamNumber}`, params);
}

export async function teamLookup(teamNumber) {
  return apiFetch("/teams", { team_number: teamNumber, limit: 1 });
}

/** Search teams — optional: year, city, state_prov, country, district_key, next_team_number, limit (max 100). */
export async function teamsSearch(params = {}) {
  const p = { limit: 50, ...params };
  return apiFetch("/teams", p);
}

/** Teams registered for an event (with nicknames and location). */
export async function eventTeams(eventKey) {
  return apiFetch(`/event/${encodeURIComponent(eventKey)}/teams`);
}

/** Single team's qualification ranking row at an event. */
export async function eventTeamRanking(eventKey, teamNumber) {
  return apiFetch(
    `/event/${encodeURIComponent(eventKey)}/rankings/${encodeURIComponent(String(teamNumber))}`
  );
}

/** One team's ACE/RAW breakdown for that event (path accepts `254` or `frc254`). */
export async function teamEventPerf(eventKey, teamKey) {
  return apiFetch(
    `/event/${encodeURIComponent(eventKey)}/event_perfs/${encodeURIComponent(String(teamKey))}`
  );
}

export async function teamEvents(teamNumber, year) {
  const params = {};
  if (year != null && year !== "") params.year = year;
  return apiFetch(`/team/${teamNumber}/events`, params);
}

export async function eventsForYear(year, opts = {}) {
  const params = { ...opts };
  if (params.limit == null) params.limit = 48;
  return apiFetch(`/events/${year}`, params);
}

export async function eventRankings(eventKey) {
  return apiFetch(`/event/${encodeURIComponent(eventKey)}/rankings`);
}

export async function eventPerfs(eventKey) {
  return apiFetch(`/event/${encodeURIComponent(eventKey)}/event_perfs`);
}

export async function teamAwards(teamNumber, year) {
  const params = {};
  if (year != null && year !== "") params.year = year;
  return apiFetch(`/team/${teamNumber}/awards`, params);
}

export async function eventMatches(eventKey, teamNumber) {
  const params = {};
  if (teamNumber != null && teamNumber !== "") params.team_number = String(teamNumber);
  return apiFetch(`/event/${encodeURIComponent(eventKey)}/matches`, params);
}

export async function eventAwards(eventKey, teamNumber) {
  const params = {};
  if (teamNumber != null && teamNumber !== "") params.team_number = teamNumber;
  return apiFetch(`/event/${encodeURIComponent(eventKey)}/awards`, params);
}
