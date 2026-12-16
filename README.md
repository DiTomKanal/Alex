# clockin-Auswertung – iPhone-Widget

Home-Bildschirm-Widget für das iPhone, das die Arbeitsstunden der laufenden
Woche live aus clockin anzeigt. Es läuft in der kostenlosen App
[Scriptable](https://apps.apple.com/app/scriptable/id1405459188).

| Größe  | Inhalt                                                              |
| ------ | ------------------------------------------------------------------- |
| Klein  | Wochenstunden, Stunden heute, wie viele gerade arbeiten             |
| Mittel | zusätzlich Balken pro Wochentag (Mo–So)                             |
| Groß   | zusätzlich die fünf Projekte mit den meisten Stunden dieser Woche   |

## Einrichtung

1. **Scriptable** aus dem App Store installieren.
2. In Scriptable oben rechts auf **+** tippen, den kompletten Inhalt von
   `clockin-widget.js` einfügen und das Skript z. B. „clockin“ nennen.
3. Das Skript einmal starten (▶︎). Es fragt nach dem **API-Token**: in clockin
   im Admin-Bereich einen **Lese-Token** erzeugen und einfügen. Der Token
   liegt danach nur im Schlüsselbund des iPhones, nicht im Skript.
4. Über das Menü eine Vorschau ansehen.
5. Auf dem Home-Bildschirm lange drücken → **+** → **Scriptable** → Größe
   wählen → Widget antippen → bei **Script** „clockin“ auswählen.

iOS aktualisiert das Widget selbstständig, etwa alle 15–30 Minuten. Oben
rechts steht die Uhrzeit des letzten Abrufs; ein ⚠︎ davor bedeutet, dass
der letzte Abruf fehlschlug und der zuvor gespeicherte Stand gezeigt wird.

## So wird gerechnet

clockin liefert Stempel-Ereignisse. Jedes Ereignis eröffnet einen Abschnitt,
der bis zum nächsten Ereignis desselben Mitarbeiters am selben Tag dauert.

- Gezählt werden Projekt-, Fahr-, Lade-, Warte- und allgemeine Arbeitszeit.
- Nicht gezählt werden Pausen und „Nicht gewertet“.
- Ein offener Stempel von heute zählt bis zur aktuellen Uhrzeit (höchstens
  16 Stunden); ein Tag ohne Feierabend-Stempel endet am letzten Ereignis.
- „aktiv“ sind alle, deren letzter Stempel heute weder Feierabend noch
  Pause ist.

Die Werte sind eine Auswertung der Rohstempel und können von der
abgerechneten Zeit in clockin leicht abweichen (z. B. durch Rundungsregeln
oder nachträgliche Korrekturen).
