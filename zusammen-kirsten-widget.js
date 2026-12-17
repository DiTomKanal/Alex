// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: pink; icon-glyph: heart;

// Zusammen-seit-Widget für die App "Scriptable"
// Zeigt, wie lange ihr schon zusammen seid: Jahre, Monate und Tage, die
// Gesamtzahl der Tage und einen Zähler, der im Sekundentakt weiterläuft.

// ---------- Einstellungen ----------
const NAME = "Thomas";
// Jahr, Monat, Tag, Stunde, Minute – die Uhrzeit kannst du anpassen.
const START = new Date(2002, 8 - 1, 30, 0, 0);

// CORE-START (reine Berechnung, ohne Scriptable-Abhängigkeiten)

function addMonths(date, months) {
  const d = new Date(date.getTime());
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return d;
}

function together(start, now) {
  let months = (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth();
  if (addMonths(start, months) > now) months--;
  const anchor = addMonths(start, months);
  const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const ms = now - start;

  const next = addMonths(start, (Math.floor(months / 12) + 1) * 12);
  const nextDay = new Date(next.getFullYear(), next.getMonth(), next.getDate());

  return {
    years: Math.floor(months / 12),
    months: months % 12,
    days: Math.floor((now - anchor) / 86400000),
    totalDays: Math.round((today - startDay) / 86400000),
    totalWeeks: Math.floor(ms / (7 * 86400000)),
    totalHours: Math.floor(ms / 3600000),
    totalMinutes: Math.floor(ms / 60000),
    totalSeconds: Math.floor(ms / 1000),
    nextYears: Math.floor(months / 12) + 1,
    daysToNext: Math.round((nextDay - today) / 86400000),
    isAnniversary: months > 0 && months % 12 === 0 && anchor.getDate() === now.getDate() && anchor.getMonth() === now.getMonth(),
  };
}

function thousands(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function plural(n, one, many) {
  return n + " " + (n === 1 ? one : many);
}

function breakdown(t) {
  const parts = [];
  if (t.years) parts.push(plural(t.years, "Jahr", "Jahre"));
  if (t.months) parts.push(plural(t.months, "Monat", "Monate"));
  parts.push(plural(t.days, "Tag", "Tage"));
  return parts.join(" · ");
}

// CORE-END

// ---------- Darstellung ----------

const C = {
  bgTop: new Color("#3a1030"),
  bgBottom: new Color("#7a1f47"),
  text: new Color("#fff5f8"),
  muted: new Color("#f0b8cc"),
  accent: new Color("#ff8fb3"),
};

function label(stack, text, size, color, weight) {
  const t = stack.addText(text);
  t.font = weight === "bold" ? Font.boldRoundedSystemFont(size) : weight === "medium" ? Font.mediumRoundedSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.5;
  return t;
}

// Läuft auch zwischen den Aktualisierungen im Sekundentakt weiter.
function liveTimer(stack, size) {
  const d = stack.addDate(START);
  d.applyTimerStyle();
  d.font = Font.boldMonospacedSystemFont(size);
  d.textColor = C.text;
  d.lineLimit = 1;
  d.minimumScaleFactor = 0.5;
  return d;
}

function statTile(row, value, caption) {
  const s = row.addStack();
  s.layoutVertically();
  label(s, value, 16, C.text, "bold");
  label(s, caption, 10, C.muted);
}

function buildWidget(family) {
  const t = together(START, new Date());
  const w = new ListWidget();
  const g = new LinearGradient();
  g.colors = [C.bgTop, C.bgBottom];
  g.locations = [0, 1];
  w.backgroundGradient = g;
  w.setPadding(14, 14, 14, 14);

  const head = w.addStack();
  head.centerAlignContent();
  label(head, "♥ ", 12, C.accent, "bold");
  label(head, "Mit " + NAME + " zusammen", 12, C.muted, "medium");

  if (family === "small") {
    w.addSpacer();
    label(w, thousands(t.totalDays), 38, C.text, "bold");
    label(w, "Tage", 12, C.muted, "medium");
    w.addSpacer();
    label(w, breakdown(t), 11, C.muted);
    w.addSpacer(2);
    liveTimer(w, 13);
    return w;
  }

  if (family === "medium") {
    w.addSpacer();
    const row = w.addStack();
    row.bottomAlignContent();
    const left = row.addStack();
    left.layoutVertically();
    label(left, thousands(t.totalDays), 40, C.text, "bold");
    label(left, "Tage", 12, C.muted, "medium");
    row.addSpacer();
    const right = row.addStack();
    right.layoutVertically();
    label(right, breakdown(t), 14, C.text, "medium");
    right.addSpacer(6);
    label(right, "Stunden : Minuten : Sekunden", 9, C.muted);
    liveTimer(right, 20);
    w.addSpacer();
    return w;
  }

  // large
  w.addSpacer();
  label(w, thousands(t.totalDays), 54, C.text, "bold");
  label(w, "Tage", 14, C.muted, "medium");
  w.addSpacer(10);
  label(w, breakdown(t), 18, C.text, "medium");
  w.addSpacer(14);
  label(w, "Stunden : Minuten : Sekunden", 10, C.muted);
  liveTimer(w, 30);
  w.addSpacer(14);
  const df = new DateFormatter();
  df.dateFormat = "HH:mm";
  label(w, "STAND " + df.string(new Date()) + " UHR", 10, C.muted, "bold");
  w.addSpacer(6);
  const tiles = w.addStack();
  statTile(tiles, thousands(t.totalWeeks), "Wochen");
  tiles.addSpacer();
  statTile(tiles, thousands(t.totalMinutes), "Minuten");
  tiles.addSpacer();
  statTile(tiles, thousands(t.totalSeconds), "Sekunden");
  w.addSpacer(12);
  const next =
    t.isAnniversary
      ? "Heute ist euer " + t.years + ". Jahrestag ♥"
      : "Noch " + plural(t.daysToNext, "Tag", "Tage") + " bis zum " + t.nextYears + ". Jahrestag";
  label(w, next, 12, C.accent, "medium");
  w.addSpacer();
  return w;
}

// ---------- Ablauf ----------

if (config.runsInWidget) {
  const w = buildWidget(config.widgetFamily || "medium");
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  Script.setWidget(w);
} else {
  const menu = new Alert();
  menu.title = "Mit " + NAME + " zusammen";
  menu.addAction("Vorschau klein");
  menu.addAction("Vorschau mittel");
  menu.addAction("Vorschau groß");
  menu.addCancelAction("Schließen");
  const choice = await menu.presentSheet();
  if (choice === 0) await buildWidget("small").presentSmall();
  if (choice === 1) await buildWidget("medium").presentMedium();
  if (choice === 2) await buildWidget("large").presentLarge();
}
Script.complete();
