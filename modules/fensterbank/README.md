# Modul Fensterbank

Rechnet den Zuschnitt einer Fensterbank und zeigt im Ausklinkplan, wo geschnitten, gekantet und gefaltet wird. Eigene Art unter „+ Neues Blech“, eigener Tab, PDF über den Knopf **PDF**. DXF gibt es noch nicht.

## Ausführungen

- **Falzen** (z.B. farbbeschichtetes Aluminium): Die Ecken werden nicht eingeschnitten. Hinten Falte unter 45°, umgelegt hinter die Aufkantung. Vorne Falte unter 45°, der Lappen liegt aussen an der Seite und schliesst die Tropfkante.
- **Löten** (z.B. Titanzink): Ecken ausgeklinkt, hinten ein Lötlappen an der Aufkantung.
- **Tropfkante seitlich** bei beiden: mit Lappen geschlossen oder offen ausgeklinkt.

Linien im Plan: schwarz = schneiden, blau gestrichelt = zur Sichtseite (hoch) kanten, blau punktiert = von der Sichtseite weg (runter) kanten, rot = Falte, nicht einschneiden.

## Rechenweg

- Fertige Breite = lichte Breite − 2 × Luft
- Zuschnitt Breite = fertige Breite + 2 × Zugabe; Zugabe = Aufkantung Seite + Putzkante, mindestens Lappen bzw. Lötlappen
- Zuschnitt Tiefe = hinten + Fläche + Tropfkante + Rückkantung
- Die vordere Falte liegt nur bei genau 45° flach an der Seite. Der Lappen muss deshalb mindestens so breit sein wie die Aufkantung Seite.
- Ohne Biegeabzug, alle Kantungen 90° zur Fläche (Gefälle nicht eingerechnet)

Das Modul faltet jeden Zuschnitt rechnerisch zusammen und prüft: Alle Kanten treffen sich, kein Teil wird gedehnt, alle Teile zusammen ergeben den Zuschnitt. Die Materialdicke ist nicht berücksichtigt.

## Offen (Stand 30.12.2026)

- Die Vorgabewerte in `STANDARD` sind Beispiele, bis Bastian seine üblichen Masse nennt. In der App lassen sie sich mit „Als meine üblichen Masse merken“ pro Gerät ersetzen; bis dahin steht im Plan und im PDF ein Hinweis.
- Unterschiede je Fassade (Putz, Blech, Holz) sind noch nicht abgestimmt.

## Prüfen

```
node --test tests/fensterbank/rechnung.test.mjs
node --test tests/fensterbank/pdf.test.mjs      # braucht einmalig: npm install --no-save jspdf@2.5.1
```
