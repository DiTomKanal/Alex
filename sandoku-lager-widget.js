// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: orange; icon-glyph: boxes;

// SanDoku-Lagerbestand – iPhone-Widget für die App "Scriptable"
// Zeigt, welche Artikel unter oder am Mindestbestand sind, dazu Artikelzahl,
// Lagerwert und die letzten Lagerbewegungen.
//
// Einrichtung: siehe README.md. Beim ersten Start in der App meldest du dich
// mit deinem SanDoku-Login an. Das Passwort wird nicht gespeichert, nur das
// Anmelde-Token im iOS-Schlüsselbund dieses Geräts.

const SUPABASE_URL = "https://cyesfgqohnjmngcaqgwn.supabase.co";
const SUPABASE_KEY = "sb_publishable_ta8kvXs9q5VUHrOd9R8ViA_NkytZCAn"; // öffentlicher Schlüssel der App
const KEY = "sandoku_session";

// CORE-START (reine Berechnung, ohne Scriptable-Abhängigkeiten)

function computeStock(products, logs) {
  const visible = products.filter((p) => !p.is_hidden);
  const critical = [];
  let below = 0;
  let atMin = 0;
  let value = 0;
  for (const p of visible) {
    const stock = Number(p.current_stock) || 0;
    const min = Number(p.min_stock) || 0;
    value += Math.max(stock, 0) * (Number(p.ek_preis) || 0);
    let level = null;
    if (stock < min || stock < 0) level = "below";
    else if (min > 0 && stock === min) level = "min";
    if (!level) continue;
    if (level === "below") below++;
    else atMin++;
    critical.push({
      name: p.name,
      stock,
      min,
      unit: p.unit || "",
      level,
      ratio: min > 0 ? stock / min : 0,
    });
  }
  critical.sort((a, b) => a.ratio - b.ratio || a.name.localeCompare(b.name, "de"));

  const names = {};
  for (const p of products) names[p.id] = p.name;
  const moves = (logs || []).map((l) => ({
    amount: Number(l.change_amount) || 0,
    name: names[l.product_id] || "Unbekannter Artikel",
    reason: (l.reason || "").replace(/^[^\p{L}\p{N}]+/u, ""),
    at: new Date(l.created_at).getTime(),
  }));

  return { count: visible.length, below, atMin, value, critical, moves };
}

function fmtEuro(v) {
  return Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " €";
}

function fmtAmount(n) {
  return (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n);
}

// CORE-END

// ---------- Anmeldung ----------

class AuthError extends Error {}

function readSession() {
  try {
    return Keychain.contains(KEY) ? JSON.parse(Keychain.get(KEY)) : null;
  } catch (e) {
    return null;
  }
}

function saveSession(res) {
  const session = {
    access: res.access_token,
    refresh: res.refresh_token,
    expires: Date.now() + (res.expires_in || 3600) * 1000,
  };
  Keychain.set(KEY, JSON.stringify(session));
  return session;
}

async function authRequest(grant, body) {
  const req = new Request(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`);
  req.method = "POST";
  req.headers = { apikey: SUPABASE_KEY, "Content-Type": "application/json" };
  req.body = JSON.stringify(body);
  req.timeoutInterval = 20;
  const res = await req.loadJSON();
  const status = req.response ? req.response.statusCode : 0;
  if (status >= 400 || !res.access_token) {
    const msg = res.error_description || res.msg || res.message || "Anmeldung fehlgeschlagen";
    if (status >= 400 && status < 500) throw new AuthError(msg);
    throw new Error(msg);
  }
  return saveSession(res);
}

async function accessToken() {
  const s = readSession();
  if (!s) throw new AuthError("Nicht angemeldet");
  if (s.access && s.expires - Date.now() > 60 * 1000) return s.access;
  return (await authRequest("refresh_token", { refresh_token: s.refresh })).access;
}

// SanDoku meldet mit Benutzernamen an; intern gehört dazu eine Adresse
// der Form benutzername@ditom.local.
function loginEmail(input) {
  const name = input.trim().toLowerCase();
  return name.includes("@") ? name : name.replace(/\s+/g, ".") + "@ditom.local";
}

async function login() {
  const a = new Alert();
  a.title = "SanDoku-Anmeldung";
  a.message = "Mit Benutzername und Passwort wie in SanDoku anmelden. Das Passwort wird nicht gespeichert.";
  a.addTextField("Benutzername");
  a.addSecureTextField("Passwort");
  a.addAction("Anmelden");
  a.addCancelAction("Abbrechen");
  if ((await a.presentAlert()) === -1) return false;
  try {
    await authRequest("password", { email: loginEmail(a.textFieldValue(0)), password: a.textFieldValue(1) });
    return true;
  } catch (e) {
    const err = new Alert();
    err.title = "Anmeldung fehlgeschlagen";
    err.message = String(e.message || e);
    err.addAction("OK");
    await err.presentAlert();
    return false;
  }
}

// ---------- Daten laden ----------

async function rest(token, path) {
  const req = new Request(`${SUPABASE_URL}/rest/v1/${path}`);
  req.headers = { apikey: SUPABASE_KEY, Authorization: "Bearer " + token, Accept: "application/json" };
  req.timeoutInterval = 20;
  const res = await req.loadJSON();
  const status = req.response ? req.response.statusCode : 0;
  if (status === 401) throw new AuthError("Sitzung abgelaufen");
  if (status >= 400) throw new Error((res && res.message) || "Fehler " + status);
  return res;
}

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.cacheDirectory(), "sandoku-lager-widget.json");

function readCache() {
  try {
    return fm.fileExists(cachePath) ? JSON.parse(fm.readString(cachePath)) : null;
  } catch (e) {
    return null;
  }
}

async function loadStats() {
  const token = await accessToken();
  const products = await rest(
    token,
    "inventory_products?select=id,name,current_stock,min_stock,unit,ek_preis,is_hidden&order=name"
  );
  const logs = await rest(
    token,
    "inventory_logs?select=product_id,change_amount,reason,created_at&order=created_at.desc&limit=4"
  );
  const stats = computeStock(products, logs);
  stats.updated = Date.now();
  fm.writeString(cachePath, JSON.stringify(stats));
  return stats;
}

// ---------- Darstellung ----------

const C = {
  bgTop: new Color("#1c1a17"),
  bgBottom: new Color("#2a241d"),
  text: new Color("#f6f2ec"),
  muted: new Color("#a89c8c"),
  accent: new Color("#ffa53d"),
  track: new Color("#3d352b"),
  good: new Color("#5fd38d"),
  warn: new Color("#ffc857"),
  bad: new Color("#ff6b5e"),
};

function baseWidget() {
  const w = new ListWidget();
  const g = new LinearGradient();
  g.colors = [C.bgTop, C.bgBottom];
  g.locations = [0, 1];
  w.backgroundGradient = g;
  w.setPadding(14, 14, 14, 14);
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

function timeText(ms, pattern) {
  const df = new DateFormatter();
  df.dateFormat = pattern;
  return df.string(new Date(ms));
}

function header(w, stats, stale) {
  const row = w.addStack();
  row.centerAlignContent();
  label(row, "SanDoku", 12, C.accent, "bold");
  label(row, "  Lager", 12, C.muted, "medium");
  row.addSpacer();
  label(row, (stale ? "⚠︎ " : "") + timeText(stats.updated, "HH:mm"), 10, stale ? C.warn : C.muted);
}

function bigNumber(stack, stats) {
  const color = stats.below > 0 ? C.bad : stats.atMin > 0 ? C.warn : C.good;
  label(stack, String(stats.below), 34, color, "bold");
  label(stack, "unter Mindestbestand", 11, C.muted);
}

function facts(stack, stats) {
  label(stack, stats.atMin + " am Minimum", 12, stats.atMin > 0 ? C.warn : C.muted, "medium");
  stack.addSpacer(2);
  label(stack, stats.count + " Artikel", 12, C.muted);
}

function levelBar(item, width) {
  const dc = new DrawContext();
  dc.size = new Size(width, 6);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const track = new Path();
  track.addRoundedRect(new Rect(0, 0, width, 6), 3, 3);
  dc.addPath(track);
  dc.setFillColor(C.track);
  dc.fillPath();
  const share = Math.min(Math.max(item.ratio, 0), 1);
  if (share > 0) {
    const fill = new Path();
    fill.addRoundedRect(new Rect(0, 0, Math.max(share * width, 6), 6), 3, 3);
    dc.addPath(fill);
    dc.setFillColor(item.level === "below" ? C.bad : C.warn);
    dc.fillPath();
  }
  return dc.getImage();
}

function criticalRows(stack, stats, limit, withBar) {
  const items = stats.critical.slice(0, limit);
  if (!items.length) {
    label(stack, "Alles über Mindestbestand", 12, C.good, "medium");
    return;
  }
  for (const item of items) {
    const row = stack.addStack();
    row.centerAlignContent();
    label(row, "● ", 7, item.level === "below" ? C.bad : C.warn);
    label(row, item.name, 12, C.text);
    row.addSpacer(6);
    if (withBar) {
      const img = row.addImage(levelBar(item, 54));
      img.imageSize = new Size(54, 6);
      row.addSpacer(8);
    }
    const t = label(row, item.stock + " / " + item.min, 12, item.level === "below" ? C.bad : C.warn, "medium");
    t.minimumScaleFactor = 1;
    stack.addSpacer(4);
  }
  const rest = stats.critical.length - items.length;
  if (rest > 0) label(stack, "+ " + rest + " weitere", 10, C.muted);
}

function statTile(row, value, caption, color) {
  const s = row.addStack();
  s.layoutVertically();
  label(s, value, 20, color, "bold");
  label(s, caption, 10, C.muted);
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
    left.size = new Size(104, 0);
    bigNumber(left, stats);
    left.addSpacer();
    facts(left, stats);
    row.addSpacer(10);
    const right = row.addStack();
    right.layoutVertically();
    criticalRows(right, stats, 5, false);
    right.addSpacer();
    return w;
  }

  // large
  const tiles = w.addStack();
  statTile(tiles, String(stats.below), "unter Mindest", stats.below > 0 ? C.bad : C.good);
  tiles.addSpacer();
  statTile(tiles, String(stats.atMin), "am Minimum", stats.atMin > 0 ? C.warn : C.muted);
  tiles.addSpacer();
  statTile(tiles, String(stats.count), "Artikel", C.text);
  tiles.addSpacer();
  statTile(tiles, fmtEuro(stats.value), "Lagerwert", C.text);
  w.addSpacer(12);

  label(w, "NACHBESTELLEN", 10, C.muted, "bold");
  w.addSpacer(6);
  criticalRows(w, stats, 6, true);
  w.addSpacer(8);

  label(w, "LETZTE BEWEGUNGEN", 10, C.muted, "bold");
  w.addSpacer(6);
  for (const m of stats.moves.slice(0, 3)) {
    const row = w.addStack();
    row.centerAlignContent();
    const amount = row.addStack();
    amount.size = new Size(34, 0);
    label(amount, fmtAmount(m.amount), 12, m.amount < 0 ? C.accent : C.good, "medium");
    amount.addSpacer();
    label(row, m.name + (m.reason ? " · " + m.reason : ""), 12, C.text);
    row.addSpacer(6);
    row.addSpacer();
    const t = label(row, timeText(m.at, "dd.MM. HH:mm"), 10, C.muted);
    t.minimumScaleFactor = 1;
    w.addSpacer(4);
  }
  w.addSpacer();
  return w;
}

function messageWidget(title, text) {
  const w = baseWidget();
  label(w, "SanDoku", 12, C.accent, "bold");
  w.addSpacer(8);
  label(w, title, 15, C.text, "bold");
  w.addSpacer(4);
  const t = w.addText(text);
  t.font = Font.systemFont(12);
  t.textColor = C.muted;
  return w;
}

// ---------- Ablauf ----------

async function makeWidget(family) {
  if (!readSession()) return messageWidget("Anmeldung fehlt", "Skript einmal in der Scriptable-App starten und anmelden.");
  try {
    return buildWidget(await loadStats(), family, false);
  } catch (e) {
    if (e instanceof AuthError) return messageWidget("Bitte neu anmelden", "Skript in Scriptable starten und „Neu anmelden“ wählen.");
    const cache = readCache();
    if (cache) return buildWidget(cache, family, true);
    return messageWidget("Keine Daten", String(e.message || e));
  }
}

if (config.runsInWidget) {
  const w = await makeWidget(config.widgetFamily || "medium");
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  Script.setWidget(w);
} else {
  if (!readSession()) await login();
  const menu = new Alert();
  menu.title = "SanDoku-Lagerbestand";
  menu.addAction("Vorschau klein");
  menu.addAction("Vorschau mittel");
  menu.addAction("Vorschau groß");
  menu.addAction("Neu anmelden");
  menu.addDestructiveAction("Abmelden");
  menu.addCancelAction("Schließen");
  const choice = await menu.presentSheet();
  if (choice === 3) await login();
  if (choice === 4 && Keychain.contains(KEY)) Keychain.remove(KEY);
  if (choice >= 0 && choice <= 2) {
    const family = ["small", "medium", "large"][choice];
    const w = await makeWidget(family);
    if (family === "small") await w.presentSmall();
    else if (family === "medium") await w.presentMedium();
    else await w.presentLarge();
  }
}
Script.complete();
