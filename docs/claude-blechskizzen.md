# Claude-Projekt „Blechskizzen“

Mit diesem Projekt in der Claude-App wird aus einem Foto einer Handskizze ein
Block, den OpenBender mit **📋 Skizze einfügen** als Profile übernimmt.
Kostet nichts extra, läuft über das normale Claude-Abo.

## Einrichten (einmal)

1. In OpenBender links in der Profilliste auf **📋 Skizze einfügen** tippen und
   dort **Anweisung kopieren** wählen.
2. Claude-App öffnen → **Projekte** → **Neues Projekt**, Name „Blechskizzen“.
3. Bei **Anweisungen** (Projektanweisungen) einfügen und speichern.

Der Text der Anweisung steht in `js/skizze/SkizzenAnweisung.js`.

## Benutzen (jedes Mal)

1. Im Projekt „Blechskizzen“ einen neuen Chat öffnen.
2. Foto der Skizze aufnehmen oder einfügen und senden, Text ist nicht nötig.
3. Unter der Antwort am Block auf **Kopieren** tippen.
4. In OpenBender das Projekt öffnen, **📋 Skizze einfügen** tippen. Der Block
   wird aus der Zwischenablage gelesen (oder ins Feld einfügen). Vorschau
   prüfen, **Anlegen** tippen.
5. Jedes Blech wird ein eigenes Profil hinter dem aktiven, mit Material und
   Dicke des aktiven Profils. Unsichere oder fehlende Längen sind orange;
   PDF und DXF bleiben gesperrt, bis sie eingetragen sind. Winkel im
   Profil-Editor prüfen.

## Was die App daraus macht

- Längen: wie geschrieben in mm (Aussenmass). Fehlt eine, nimmt die App die
  Schätzung aus der Skizze als Platzhalter und markiert den Schenkel orange.
- Winkel: Auf dem Papier steht in der Ecke der Winkel zwischen den Schenkeln
  (90° = rechtwinklig, 45° = spitz, 0° = Umschlag). Die App rechnet ihn in den
  Biegewinkel um (180° − Winkel). Geschriebene Winkel genau, sonst Claudes
  Schätzung, eingerastet wie bei der Handskizze (Biegewinkel 45°, 90°, 135°
  bevorzugt, sonst 5°-Raster). Ab 155° Biegewinkel (unter 25° zwischen den
  Schenkeln) wird es ein Umschlag.
- Biegerichtung (links/rechts herum) aus den Laufrichtungen auf dem Papier.
- Lage: der längste Schenkel liegt wie auf dem Papier.
- Stück × Länge kommt in die Stückliste (Meter).
