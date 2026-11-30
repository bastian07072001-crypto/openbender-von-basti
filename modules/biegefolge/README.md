# Modul Biegefolge

Biegereihenfolge für die Handabkantbank (Schwenkbiegemaschine ohne Hinteranschlag). Eigener Tab **🔢 Biegefolge** beim Blechprofil, ganz rechts nach der 3D Vorschau.

**Stand: Etappe 1 – Rechenkern und Tab.** PDF-Ausdruck folgt in Etappe 2, eine genaue Kollisionsprüfung mit den Massen der Oberwange danach.

## Was der Tab zeigt

- **Profil und Sichtseite:** fertiges Profil mit Kante A und B, Biegelinien 1, 2, 3 … und den Seiten I und II. Die gewählte Sichtseite wird orange gezeigt, auch im Profil-Editor und in jeder Skizze. Sie wird pro Profil in der Projektdatei gespeichert.
- **Anreissen:** Zuschnitt mit allen Biegelinien, Masse ab Kante A und ab Kante B, Winkel an der Bank, Innenwinkel, Sichtseite innen oder aussen. Bei konischen Profilen vorne / hinten.
- **Schritte:** je Biegung eine Kachel mit Winkel an der Bank, Seitenansicht in der Bank (Blech vor dem Biegen dunkel, danach blau gestrichelt), Anweisungen (welche Linie an die Biegekante, welche Kante nach vorne, Sichtseite oben/unten), Hinweisen „Blech wenden“ und „Enden tauschen“ sowie Warnungen.
- Mit ▲ ▼ die Reihenfolge ändern, mit „Lage tauschen“ das Blech andersherum einlegen. „Vorschlag wiederherstellen“ setzt beides zurück.

## Festlegungen (Bastian, 30.11.2026)

- Winkel an der Bank = 180° − Innenwinkel (so weit schwenkt die Biegewange). Rückfederung wird nicht eingerechnet.
- Grösster Biegewinkel der Bank 130°. Dieselbe Einstellung wie die Winkelanzeige von OpenBender (⚙️ Einstellungen → Allgemein → Winkel); ohne diese Einstellung gilt 130°.
- Umschläge (Öffnung ≤ 18°, wie OpenBender sie erkennt): auf 130° vorbiegen, dann zudrücken. Spitzere Winkel als 130° ohne Umschlag: auf 130° biegen, dann nachdrücken (Hinweis).
- Biegelinien werden angerissen und an die Vorderkante der Oberwange gelegt, kein Hinteranschlag. Anrissmasse = Summe der auf ganze mm gerundeten Schenkel, genau wie die Abwicklung.

## Rechnung

Die Bank wird als Seitenansicht gerechnet: Biegekante im Nullpunkt, Tisch und Oberwange hinten, Biegewange vorne. Die Innenseite der Biegung liegt immer oben, weil die Wange nach oben biegt. Für jede Biegung gibt es zwei Lagen (Kante A vorne oder hinten). Geprüft wird:

| Prüfung | Stufe |
|---|---|
| Vorderer Teil schwenkt über die Vorderfläche der Oberwange (Neigung = grösster Biegewinkel) | Kollision (rot) |
| Gebogener Schenkel hinten zeigt nach unten in den Tisch | Hinweis |
| Gebogener Schenkel hinten steht unter der Oberwange hoch (Höhe und Abstand werden genannt) | Hinweis |
| Gebogener Schenkel vorne zeigt nach unten in die Biegewange | Hinweis |
| Winkel grösser als die Bank schafft | Hinweis |

Vorschlag: Umschläge zuerst, dann von aussen nach innen. Unter allen Reihenfolgen gilt die mit den wenigsten Warnungen; je Schritt die Lage mit weniger Warnungen, bei Gleichstand der kürzere Teil vorne.

Grenzen: Profile mit Abzweigung oder geschlossene Profile gehen nicht. Die Oberwange ist nur schematisch, ihre Masse fehlen noch (offener Punkt).

## Prüfen

Im Repository-Ordner:

```
node --test tests/biegefolge/rechnung.test.mjs
```
