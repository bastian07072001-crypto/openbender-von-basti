/**
 * Stückzahl × Länge aus einer handschriftlichen Notiz lesen (Stiftnotiz auf
 * dem Raster, Text kommt von iPadOS-Scribble oder der Tastatur).
 *
 * Erkannt wird z.B.:
 *   "3x2, 1x2,50"      → 3 Stk × 2,00 m, 1 Stk × 2,50 m
 *   "3 x 2 m 1 x 2,5m" → dasselbe (Leerzeichen trennt die Positionen)
 *   "3*2,50" "3×2.5" "3 mal 2,5" "3 Stk 2,50" "3 Stk à 2,50 m"
 *   "1 x 2500"         → 2,500 m (Zahl über 50 ohne Einheit = mm, wie in der Stückliste)
 *   "2,50"             → 1 Stk × 2,50 m
 *   "4 x 180 cm"       → 4 Stk × 1,80 m
 *   "3 x 2 Meter"      → 3 Stk × 2,00 m
 * Positionen trennen: Leerzeichen, Komma, Strichpunkt, neue Zeile, „+“, „und“.
 *
 * Ein Komma direkt vor der nächsten Stückzahl ("3x2,1x2,50") gilt als
 * Trennung, nicht als Dezimalkomma. Die Kontrolle zeigt immer an, was
 * erkannt wurde, bevor etwas in die Stückliste kommt.
 *
 * Rückgabe: { positionen: [{ quantity, length (m), text }], rest: [nicht erkannte Teile] }
 */

const MAL = '(?:[x×✕✖*]|mal|stk\\.?|stück|st\\.)';
// Dezimalteil nur, wenn danach nicht gleich die nächste Stückzahl mit „x“ folgt
const ZAHL = `\\d+(?:[.,]\\d+(?!\\d*\\s*${MAL}))?`;
const MUSTER = new RegExp(
    `(?:(\\d+)\\s*${MAL}\\s*(?:à|a|zu|je|@)?\\s*)?(${ZAHL})\\s*(mm|cm|m(?:eter)?(?![a-zä]))?`,
    'giu'
);
// Was zwischen den Positionen stehen darf
const TRENNER = /^[\s,;/+&]*(?:und[\s,;/+&]*)*$/iu;

const zahl = (t) => parseFloat(String(t).replace(',', '.'));

export function laengeInMeter(wert, einheit) {
    const e = (einheit || '').toLowerCase();
    if (e === 'mm') return wert / 1000;
    if (e === 'cm') return wert / 100;
    if (e === 'm' || e === 'meter') return wert;
    return wert > 50 ? wert / 1000 : wert;   // ohne Einheit: über 50 = mm
}

export function parseStueckAngabe(text) {
    const quelle = String(text || '')
        .replace(/[\u00a0\u2009\u202f]/g, ' ')
        .replace(/[’'`]/g, '');              // Tausender-Apostroph 2'500
    const positionen = [];
    const rest = [];
    let ende = 0;
    const restPruefen = (stueck) => {
        if (!TRENNER.test(stueck)) rest.push(stueck.trim().replace(/^[,;/+&\s]+|[,;/+&\s]+$/g, ''));
    };

    for (const m of quelle.matchAll(MUSTER)) {
        restPruefen(quelle.slice(ende, m.index));
        ende = m.index + m[0].length;
        const quantity = m[1] !== undefined ? parseInt(m[1], 10) : 1;
        const length = Math.round(laengeInMeter(zahl(m[2]), m[3]) * 1000) / 1000;
        if (!(quantity >= 1) || !(length > 0)) {
            rest.push(m[0].trim());
            continue;
        }
        positionen.push({ quantity, length, text: m[0].trim() });
    }
    restPruefen(quelle.slice(ende));
    return { positionen, rest: rest.filter(Boolean) };
}

/** "3 Stk × 2,00 m" für Kontrolle und Meldungen */
export function positionText(p) {
    return `${p.quantity} Stk × ${p.length.toFixed(2).replace('.', ',')} m`;
}
