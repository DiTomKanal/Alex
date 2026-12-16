// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: clock;

// clockin-Auswertung – iPhone-Widget für die App "Scriptable"
// Zeigt die Arbeitsstunden der laufenden Woche: Summe, heute, wer gerade
// arbeitet, Stunden pro Wochentag und die Projekte mit den meisten Stunden.
//
// Einrichtung: siehe README.md. Der API-Token wird beim ersten Start in der
// App abgefragt und nur im iOS-Schlüsselbund dieses Geräts gespeichert.

const API = "https://customerapi.clockin.de/v3";
const KEY = "clockin_api_token";
const PAGE_SIZE = 150; // Obergrenze der clockin-API
const TOP_PROJECTS = 5;

// CORE-START (reine Berechnung, ohne Scriptable-Abhängigkeiten)

// Bedeutung der task_id eines Stempel-Ereignisses
const TASK_END = 8; // Feierabend
const TASK_PAUSE = 5; // Pause
const TASK_UNCOUNTED = 11; // "Nicht gewertet"
const MAX_OPEN_HOURS = 16; // offener Stempel ohne Feierabend zählt höchstens so lange

function startOfWeek(now) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Montag
  return d;
}

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

function dayIndex(date, weekStart) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((d - weekStart) / 86400000);
}

// Jedes Ereignis eröffnet einen Abschnitt, der bis zum nächsten Ereignis
// desselben Mitarbeiters dauert. Pausen und "Nicht gewertet" zählen nicht.
function computeStats(events, now) {
  const weekStart = startOfWeek(now);
  const todayIdx = dayIndex(now, weekStart);
  const days = [0, 0, 0, 0, 0, 0, 0];
  const projects = {};
  let active = 0;
  let onBreak = 0;

  const byEmployee = {};
  for (const e of events) {
    const t = new Date(e.occured_at);
    if (isNaN(t) || t < weekStart || t > now) continue;
    (byEmployee[e.employee_id] = byEmployee[e.employee_id] || []).push({
      t,
      task: e.task_id,
      project: e.project_id,
    });
  }

  for (const id of Object.keys(byEmployee)) {
    const list = byEmployee[id].sort((a, b) => a.t - b.t);
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.task === TASK_END) continue;
      const idx = dayIndex(e.t, weekStart);
      const next = list[i + 1];
      let end = null;
      if (next && dayIndex(next.t, weekStart) === idx) {
        end = next.t;
      } else if (!next && idx === todayIdx && (now - e.t) / 3600000 <= MAX_OPEN_HOURS) {
        end = now; // läuft gerade
        if (e.task === TASK_PAUSE) onBreak++;
        else if (e.task !== TASK_UNCOUNTED) active++;
      }
      if (!end || e.task === TASK_PAUSE || e.task === TASK_UNCOUNTED) continue;
      const hours = (end - e.t) / 3600000;
      if (idx < 0 || idx > 6) continue;
      days[idx] += hours;
      if (e.project != null) projects[e.project] = (projects[e.project] || 0) + hours;
    }
  }

  const total = days.reduce((a, b) => a + b, 0);
  const topProjects = Object.keys(projects)
    .map((id) => ({ id: Number(id), hours: projects[id] }))
    .sort((a, b) => b.hours - a.hours);
  return {
    week: isoWeek(now),
    total,
    today: days[todayIdx],
    todayIdx,
    days,
    active,
    onBreak,
    employees: Object.keys(byEmployee).length,
    projectHours: topProjects.reduce((a, p) => a + p.hours, 0),
    topProjects,
  };
}

function fmtHours(h) {
  const digits = h >= 100 ? 0 : 1;
  return h.toFixed(digits).replace(".", ",");
}

// CORE-END

// ---------- Daten laden ----------

class AuthError extends Error {}

async function api(token, path, body) {
  const req = new Request(API + path);
  req.headers = {
    Authorization: "Bearer " + token,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  req.timeoutInterval = 20;
  if (body) {
    req.method = "POST";
    req.body = JSON.stringify(body);
  }
  const json = await req.loadJSON();
  const status = req.response ? req.response.statusCode : 0;
  if (status === 401 || status === 403) throw new AuthError("Token ungültig");
  if (status >= 400) throw new Error((json && json.message) || "Fehler " + status);
  return json;
}

async function loadEvents(token, since) {
  const body = {
    scopes: [{ name: "byOccuredAt", parameters: [">=", since.toISOString()] }],
    sort: [{ field: "occured_at", direction: "asc" }],
  };
  let events = [];
  for (let page = 1; page <= 40; page++) {
    const res = await api(token, `/events/search?limit=${PAGE_SIZE}&page=${page}`, body);
    events = events.concat(res.data || []);
    if (!res.meta || page >= res.meta.last_page) break;
  }
  return events;
}

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.cacheDirectory(), "clockin-widget.json");

function readCache() {
  try {
    return fm.fileExists(cachePath) ? JSON.parse(fm.readString(cachePath)) : null;
  } catch (e) {
    return null;
  }
}

async function loadStats(token) {
  const cache = readCache() || {};
  const names = cache.names || {};
  const now = new Date();
  const events = await loadEvents(token, startOfWeek(now));
  const stats = computeStats(events, now);
  stats.topProjects = stats.topProjects.slice(0, TOP_PROJECTS);
  for (const p of stats.topProjects) {
    if (!names[p.id]) {
      try {
        const res = await api(token, "/projects/" + p.id);
        names[p.id] = (res.data || res).name;
      } catch (e) {
        if (e instanceof AuthError) throw e;
      }
    }
    p.name = names[p.id] || "Projekt " + p.id;
  }
  stats.updated = now.getTime();
  fm.writeString(cachePath, JSON.stringify({ stats, names }));
  return stats;
}

// ---------- Darstellung ----------

const C = {
  bgTop: new Color("#0f1b2d"),
  bgBottom: new Color("#16283f"),
  text: new Color("#f2f5f9"),
  muted: new Color("#8fa1b8"),
  accent: new Color("#4cc2ff"),
  bar: new Color("#2f4a6b"),
  good: new Color("#5fd38d"),
  warn: new Color("#ffb454"),
};
const DAY_NAMES = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

function baseWidget() {
  const w = new ListWidget();
  const g = new LinearGradient();
  g.colors = [C.bgTop, C.bgBottom];
  g.locations = [0, 1];
  w.backgroundGradient = g;
  w.setPadding(14, 14, 14, 14);
  w.url = "https://app.clockin.de";
  return w;
}

function label(stack, text, size, color, weight) {
  const t = stack.addText(text);
  t.font = weight === "bold" ? Font.boldSystemFont(size) : weight === "medium" ? Font.mediumSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}

function header(w, stats, stale) {
  const row = w.addStack();
  row.centerAlignContent();
  label(row, "clockin", 12, C.accent, "bold");
  label(row, "  KW " + stats.week, 12, C.muted, "medium");
  row.addSpacer();
  const df = new DateFormatter();
  df.dateFormat = "HH:mm";
  label(row, (stale ? "⚠︎ " : "") + df.string(new Date(stats.updated)), 10, stale ? C.warn : C.muted);
}

function bigNumber(stack, stats) {
  const row = stack.addStack();
  row.bottomAlignContent();
  label(row, fmtHours(stats.total), 34, C.text, "bold");
  label(row, " h", 16, C.muted, "medium");
  label(stack, "diese Woche", 11, C.muted);
}

function facts(stack, stats) {
  const a = stack.addStack();
  a.centerAlignContent();
  label(a, "●  ", 8, stats.active > 0 ? C.good : C.bar);
  label(a, stats.active + " aktiv", 12, C.text, "medium");
  if (stats.onBreak > 0) label(a, " · " + stats.onBreak + " Pause", 12, C.muted);
  stack.addSpacer(2);
  label(stack, "Heute " + fmtHours(stats.today) + " h", 12, C.muted);
}

function dayChart(stats, width, height) {
  const dc = new DrawContext();
  dc.size = new Size(width, height);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const max = Math.max(...stats.days, 1);
  const labelH = 14;
  const valueH = 12;
  const slot = width / 7;
  const barW = Math.min(slot * 0.62, 26);
  const area = height - labelH - valueH - 2;
  for (let i = 0; i < 7; i++) {
    const h = stats.days[i];
    const barH = Math.max((h / max) * area, 2);
    const x = i * slot + (slot - barW) / 2;
    const y = valueH + (area - barH);
    const path = new Path();
    path.addRoundedRect(new Rect(x, y, barW, barH), 3, 3);
    dc.addPath(path);
    dc.setFillColor(i === stats.todayIdx ? C.accent : h > 0 ? C.bar : new Color("#22364f"));
    dc.fillPath();
    dc.setTextAlignedCenter();
    dc.setFont(Font.mediumSystemFont(9));
    if (h > 0) {
      dc.setTextColor(i === stats.todayIdx ? C.text : C.muted);
      dc.drawTextInRect(String(Math.round(h)), new Rect(i * slot, y - valueH, slot, valueH));
    }
    dc.setTextColor(i === stats.todayIdx ? C.text : C.muted);
    dc.drawTextInRect(DAY_NAMES[i], new Rect(i * slot, height - labelH + 2, slot, labelH));
  }
  return dc.getImage();
}

function projectRows(w, stats) {
  const max = Math.max(...stats.topProjects.map((p) => p.hours), 1);
  for (const p of stats.topProjects) {
    const row = w.addStack();
    row.centerAlignContent();
    label(row, p.name, 12, C.text);
    row.addSpacer(8);
    const dc = new DrawContext();
    dc.size = new Size(70, 6);
    dc.opaque = false;
    dc.respectScreenScale = true;
    const track = new Path();
    track.addRoundedRect(new Rect(0, 0, 70, 6), 3, 3);
    dc.addPath(track);
    dc.setFillColor(new Color("#22364f"));
    dc.fillPath();
    const fill = new Path();
    fill.addRoundedRect(new Rect(0, 0, Math.max((p.hours / max) * 70, 4), 6), 3, 3);
    dc.addPath(fill);
    dc.setFillColor(C.accent);
    dc.fillPath();
    row.addSpacer();
    const img = row.addImage(dc.getImage());
    img.imageSize = new Size(70, 6);
    row.addSpacer(8);
    const val = row.addStack();
    val.size = new Size(48, 0);
    val.addSpacer();
    label(val, fmtHours(p.hours) + " h", 12, C.muted, "medium");
    w.addSpacer(5);
  }
}

function buildWidget(stats, family, stale) {
  const w = baseWidget();
  header(w, stats, stale);
  w.addSpacer(6);

  if (family === "small") {
    bigNumber(w, stats);
    w.addSpacer();
    facts(w, stats);
    return w;
  }

  if (family === "medium") {
    const row = w.addStack();
    const left = row.addStack();
    left.layoutVertically();
    bigNumber(left, stats);
    left.addSpacer();
    facts(left, stats);
    row.addSpacer(12);
    const img = row.addImage(dayChart(stats, 170, 104));
    img.imageSize = new Size(170, 104);
    return w;
  }

  // large
  const top = w.addStack();
  const left = top.addStack();
  left.layoutVertically();
  bigNumber(left, stats);
  top.addSpacer();
  const right = top.addStack();
  right.layoutVertically();
  right.addSpacer(8);
  facts(right, stats);
  w.addSpacer(8);
  const img = w.addImage(dayChart(stats, 310, 96));
  img.imageSize = new Size(310, 96);
  w.addSpacer(10);
  label(w, "PROJEKTE", 10, C.muted, "bold");
  w.addSpacer(6);
  if (stats.topProjects.length) projectRows(w, stats);
  else label(w, "Noch keine Projektzeiten in dieser Woche", 12, C.muted);
  w.addSpacer();
  return w;
}

function messageWidget(title, text) {
  const w = baseWidget();
  label(w, "clockin", 12, C.accent, "bold");
  w.addSpacer(8);
  label(w, title, 15, C.text, "bold");
  w.addSpacer(4);
  const t = w.addText(text);
  t.font = Font.systemFont(12);
  t.textColor = C.muted;
  return w;
}

// ---------- Ablauf ----------

async function askToken() {
  const a = new Alert();
  a.title = "clockin API-Token";
  a.message = "Lese-Token aus dem clockin Admin-Bereich einfügen. Er wird nur im Schlüsselbund dieses iPhones gespeichert.";
  a.addSecureTextField("Token");
  a.addAction("Speichern");
  a.addCancelAction("Abbrechen");
  if ((await a.presentAlert()) === -1) return null;
  const token = a.textFieldValue(0).trim();
  if (!token) return null;
  Keychain.set(KEY, token);
  return token;
}

async function makeWidget(family) {
  const token = Keychain.contains(KEY) ? Keychain.get(KEY) : null;
  if (!token) return messageWidget("Einrichtung fehlt", "Skript einmal in der Scriptable-App starten und den API-Token eingeben.");
  try {
    return buildWidget(await loadStats(token), family, false);
  } catch (e) {
    if (e instanceof AuthError) return messageWidget("Token ungültig", "Skript in Scriptable starten und „Token ändern“ wählen.");
    const cache = readCache();
    if (cache && cache.stats) return buildWidget(cache.stats, family, true);
    return messageWidget("Keine Daten", String(e.message || e));
  }
}

if (config.runsInWidget) {
  const w = await makeWidget(config.widgetFamily || "medium");
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  Script.setWidget(w);
} else {
  if (!Keychain.contains(KEY)) await askToken();
  const menu = new Alert();
  menu.title = "clockin-Auswertung";
  menu.addAction("Vorschau klein");
  menu.addAction("Vorschau mittel");
  menu.addAction("Vorschau groß");
  menu.addAction("Token ändern");
  menu.addCancelAction("Schließen");
  const choice = await menu.presentSheet();
  if (choice === 3) await askToken();
  if (choice >= 0 && choice <= 2) {
    const family = ["small", "medium", "large"][choice];
    const w = await makeWidget(family);
    if (family === "small") await w.presentSmall();
    else if (family === "medium") await w.presentMedium();
    else await w.presentLarge();
  }
}
Script.complete();
