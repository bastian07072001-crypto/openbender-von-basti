/**
 * Skizzen-Erkennung: aus einem grob mit der Hand gezeichneten Strich
 * (Bildschirm-Pixel, krumm und zittrig) ein Profil aus geraden Schenkeln
 * mit eingerasteten Winkeln machen. Reine Rechnung ohne Oberfläche, damit
 * sie sich mit node --test prüfen lässt (tests/skizze/).
 *
 * Ablauf
 *  1. Gleichmässig neu abtasten (alle 4 px ein Punkt) und leicht glätten,
 *     damit Zittern und unterschiedliche Stiftgeschwindigkeit nicht zählen.
 *  2. Knicke finden: beste Aufteilung des Strichs in gerade Stücke
 *     (knickeOptimal). Jedes Stück kostet eine feste Strafe (wächst mit der
 *     Grösse der Skizze), dazu die Abweichung der Punkte von seiner
 *     Ausgleichsgeraden. Ein leicht gebogener Schenkel bleibt so ein Stück,
 *     ein echter Knick oder ein Umschlag (Strich läuft zurück) lohnt sich.
 *  3. Aufräumen: Knicke unter 20° fallen weg (Strich war nur krumm), ebenso
 *     kurze Zwischenstücke an verrundeten Ecken und winzige Haken am Anfang
 *     und Ende (Stift aufsetzen/abheben).
 *  4. Richtung jedes Schenkels als Ausgleichsgerade durch seine Punkte
 *     (ohne die Ränder an den Knicken), nicht nur von Knick zu Knick.
 *  5. Einrasten: erste Richtung auf das Winkelraster (Vorrang für 0°, 45°,
 *     90° … bis 6° daneben). Biegewinkel: über 155° wird ein Umschlag,
 *     sonst Vorrang für 45°, 90°, 135° (bis 9° daneben), übrige auf das
 *     Raster (Standard 5°).
 *  6. Längen grob aus der Skizze (Abstand der Knicke). Sie gelten als
 *     offen und werden danach eingetragen (MassZonen).
 *
 * Richtungen wie api.profile.build / UserTemplates: 0° = rechts,
 * 90° = oben, turn = Richtungsänderung (positiv = links herum).
 * Biegewinkel = |turn| (0° = gerade, 90° = rechtwinklig).
 */

export const UMSCHLAG_AB = 155;      // Biegewinkel, ab dem ein Strich als Umschlag gilt
export const UMSCHLAG_TURN = 179;    // gespeicherte Richtungsänderung eines Umschlags
                                     // (1° offen: die Seite des Umschlags bleibt erkennbar,
                                     // Profile.classifySegment erkennt bis 18° Öffnung)
const BEVORZUGT = [45, 90, 135];
const FANG_BEVORZUGT = 9;
const FANG_RICHTUNG = 6;
const KNICK_MIN = 20;

const deg = (rad) => rad * 180 / Math.PI;
const rad = (d) => d * Math.PI / 180;
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

/** Winkel auf (-180, 180] bringen */
export function normWinkel(w) {
    let t = w % 360;
    if (t > 180) t -= 360;
    if (t <= -180) t += 360;
    return t;
}

/** Bildschirm-Richtung von a nach b (0° = rechts, 90° = oben, y nach unten) */
function richtung(a, b) {
    return deg(Math.atan2(-(b.y - a.y), b.x - a.x));
}

/** Punkte im Abstand schritt neu verteilen (entlang des Strichs) */
export function neuAbtasten(punkte, schritt = 4) {
    const p = (punkte || []).filter(q => q && Number.isFinite(q.x) && Number.isFinite(q.y));
    if (p.length < 2) return p.map(q => ({ x: q.x, y: q.y }));
    const out = [{ x: p[0].x, y: p[0].y }];
    let rest = 0;
    for (let i = 1; i < p.length; i++) {
        let a = { x: p[i - 1].x, y: p[i - 1].y };
        const b = p[i];
        let d = dist(a, b);
        while (rest + d >= schritt) {
            const t = (schritt - rest) / d;
            a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
            out.push(a);
            d = dist(a, b);
            rest = 0;
        }
        rest += d;
    }
    const letzter = p[p.length - 1];
    if (dist(out[out.length - 1], letzter) > schritt * 0.3) out.push({ x: letzter.x, y: letzter.y });
    return out;
}

/** Gleitender Mittelwert über ±k Punkte, Enden bleiben */
function glaetten(p, k = 1) {
    if (p.length < 3) return p;
    return p.map((q, i) => {
        if (i === 0 || i === p.length - 1) return q;
        let sx = 0, sy = 0, n = 0;
        for (let j = Math.max(0, i - k); j <= Math.min(p.length - 1, i + k); j++) { sx += p[j].x; sy += p[j].y; n++; }
        return { x: sx / n, y: sy / n };
    });
}

/**
 * Beste Aufteilung in gerade Stücke (dynamische Programmierung): Summe der
 * quadrierten Abstände zur Ausgleichsgeraden jedes Stücks plus eine feste
 * Strafe je Stück. Ein leicht gebogener Schenkel bleibt so ein Stück, ein
 * echter Knick lohnt sich. Rückgabe: Indizes der Knickpunkte (mit Anfang und Ende).
 */
export function knickeOptimal(p, strafe) {
    const n = p.length;
    const Sx = [0], Sy = [0], Sxx = [0], Syy = [0], Sxy = [0], Weg = [0];
    p.forEach((q, i) => {
        Weg.push(Weg[i] + (i > 0 ? dist(p[i - 1], q) : 0));
        Sx.push(Sx[i] + q.x); Sy.push(Sy[i] + q.y);
        Sxx.push(Sxx[i] + q.x * q.x); Syy.push(Syy[i] + q.y * q.y); Sxy.push(Sxy[i] + q.x * q.y);
    });
    const fehler = (i, j) => {          // Punkte i … j
        const m = j - i + 1;
        const mx = (Sx[j + 1] - Sx[i]) / m, my = (Sy[j + 1] - Sy[i]) / m;
        const cxx = (Sxx[j + 1] - Sxx[i]) / m - mx * mx;
        const cyy = (Syy[j + 1] - Syy[i]) / m - my * my;
        const cxy = (Sxy[j + 1] - Sxy[i]) / m - mx * my;
        const lmin = (cxx + cyy) / 2 - Math.sqrt(((cxx - cyy) / 2) ** 2 + cxy * cxy);
        // Umweg (Strich läuft zurück, z.B. Umschlag): liegt auf derselben
        // Geraden, ist aber kein gerades Stück
        const umweg = (Weg[j + 1] - Weg[i + 1]) - dist(p[i], p[j]);
        return m * Math.max(0, lmin) + umweg * umweg;
    };
    const best = new Array(n).fill(Infinity);
    const von = new Array(n).fill(-1);
    best[0] = 0;
    for (let j = 1; j < n; j++) {
        for (let i = 0; i < j; i++) {
            if (best[i] === Infinity) continue;
            const c = best[i] + fehler(i, j) + strafe;
            if (c < best[j]) { best[j] = c; von[j] = i; }
        }
    }
    const out = [n - 1];
    for (let j = n - 1; von[j] >= 0; j = von[j]) out.push(von[j]);
    return out.reverse();
}

/** Ausgleichsgerade (Hauptachse) durch p[a..b], Richtung wie von p[a] nach p[b] */
function schenkelRichtung(p, a, b) {
    const n = b - a;
    const rand = n >= 8 ? Math.floor(n * 0.15) : 0;
    const von = a + rand, bis = b - rand;
    let mx = 0, my = 0, k = 0;
    for (let i = von; i <= bis; i++) { mx += p[i].x; my += p[i].y; k++; }
    if (k < 3) return richtung(p[a], p[b]);
    mx /= k; my /= k;
    let sxx = 0, syy = 0, sxy = 0;
    for (let i = von; i <= bis; i++) {
        const dx = p[i].x - mx, dy = p[i].y - my;
        sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
    const phi = 0.5 * Math.atan2(2 * sxy, sxx - syy);   // Bildschirm-Achse
    let ux = Math.cos(phi), uy = Math.sin(phi);
    const vx = p[b].x - p[a].x, vy = p[b].y - p[a].y;
    if (ux * vx + uy * vy < 0) { ux = -ux; uy = -uy; }
    return deg(Math.atan2(-uy, ux));
}

/** Richtung einrasten: Raster, Vorrang für Vielfache von 45° */
export function richtungEinrasten(w, raster = 5) {
    const t = normWinkel(w);
    const r45 = Math.round(t / 45) * 45;
    if (Math.abs(t - r45) <= FANG_RICHTUNG) return normWinkel(r45);
    return normWinkel(Math.round(t / raster) * raster);
}

/**
 * Biegewinkel einrasten (Betrag der Richtungsänderung, 0 … 180).
 * Ergebnis: { biege, umschlag } oder null (gerade, kein Knick)
 */
export function biegewinkelEinrasten(biege, raster = 5) {
    const b = Math.abs(biege);
    if (b >= UMSCHLAG_AB) return { biege: 180, umschlag: true };
    const nah = BEVORZUGT.find(v => Math.abs(b - v) <= FANG_BEVORZUGT);
    let w = nah !== undefined ? nah : Math.round(b / raster) * raster;
    if (w < raster) return null;
    w = Math.min(w, UMSCHLAG_AB - raster);
    return { biege: w, umschlag: false };
}

/**
 * Hauptfunktion. punkte: [{x, y}] in Bildschirm-Pixel in Zeichenrichtung.
 * opts: { raster (Grad, Standard 5), minSchenkel (px, Standard 10),
 *         strafe (je geradem Stück, mal Diagonale der Skizze, Standard 2) }
 * Ergebnis: { start, direction, steps: [{ length (px), turn }], umschlaege: [Index des Umschlag-Schenkels],
 *             roh: [{x,y}] (geglättete Knickpunkte) } oder { error }
 */
export function skizzeErkennen(punkte, opts = {}) {
    const raster = opts.raster > 0 ? opts.raster : 5;
    const minSchenkel = opts.minSchenkel > 0 ? opts.minSchenkel : 10;

    const p = glaetten(neuAbtasten(punkte, 4), 1);
    if (p.length < 2) return { error: 'Der Strich ist zu kurz.' };
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    p.forEach(q => { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y); });
    const diag = Math.hypot(maxX - minX, maxY - minY);
    if (diag < 2 * minSchenkel) return { error: 'Der Strich ist zu kurz.' };

    let ecken = knickeOptimal(p, (opts.strafe || 2) * diag);
    const minInnen = Math.max(minSchenkel, Math.min(25, diag * 0.06));

    // Aufräumen, bis sich nichts mehr ändert
    let geaendert = true;
    while (geaendert && ecken.length >= 2) {
        geaendert = false;
        // Haken an den Enden (kurzer erster/letzter Schenkel)
        if (ecken.length > 2 && dist(p[ecken[0]], p[ecken[1]]) < minSchenkel) { ecken.splice(1, 1); ecken[0] = 0; geaendert = true; continue; }
        if (ecken.length > 2 && dist(p[ecken[ecken.length - 2]], p[ecken[ecken.length - 1]]) < minSchenkel) {
            ecken.splice(ecken.length - 2, 1); geaendert = true; continue;
        }
        // kurze Schenkel innen (meist eine verrundete Ecke): beide Knicke zu
        // einem zusammenfassen
        for (let i = 1; i + 2 < ecken.length; i++) {
            if (dist(p[ecken[i]], p[ecken[i + 1]]) < minInnen) {
                ecken.splice(i, 2, Math.round((ecken[i] + ecken[i + 1]) / 2));
                geaendert = true;
                break;
            }
        }
        if (geaendert) continue;
        // flache Knicke weglassen (Strich war nur krumm)
        for (let i = 1; i + 1 < ecken.length; i++) {
            const t = normWinkel(richtung(p[ecken[i]], p[ecken[i + 1]]) - richtung(p[ecken[i - 1]], p[ecken[i]]));
            if (Math.abs(t) < KNICK_MIN) { ecken.splice(i, 1); geaendert = true; break; }
        }
    }
    if (ecken.length < 2) return { error: 'Der Strich ist zu kurz.' };

    // Richtungen (Ausgleichsgerade) und Längen (Knick zu Knick)
    const roh = [];
    for (let i = 0; i + 1 < ecken.length; i++) {
        roh.push({ dir: schenkelRichtung(p, ecken[i], ecken[i + 1]), len: dist(p[ecken[i]], p[ecken[i + 1]]) });
    }

    // Einrasten; gerade gewordene Knicke zusammenfassen
    const steps = [];
    const umschlaege = [];
    let rohVorher = roh[0].dir;
    steps.push({ length: roh[0].len, turn: 0, rohDir: roh[0].dir });
    for (let i = 1; i < roh.length; i++) {
        const t = normWinkel(roh[i].dir - rohVorher);
        rohVorher = roh[i].dir;
        const w = biegewinkelEinrasten(t, raster);
        if (!w) {                          // gerade weiter: Längen addieren
            const s0 = steps[steps.length - 1];
            if (roh[i].len > s0.length) s0.rohDir = roh[i].dir;
            s0.length += roh[i].len;
            continue;
        }
        const sign = t < 0 ? -1 : 1;
        if (w.umschlag) {
            // Am Umschlag ist der kürzere der beiden Schenkel der Umschlag; er muss
            // deutlich kürzer sein als der andere (Profile.classifySegment)
            const vorher = steps[steps.length - 1];
            let len = roh[i].len;
            const diesIst = len <= vorher.length;
            if (diesIst) len = Math.min(len, vorher.length * 0.6);
            else vorher.length = Math.min(vorher.length, len * 0.6);
            steps.push({ length: len, turn: sign * UMSCHLAG_TURN, rohDir: roh[i].dir });
            umschlaege.push(diesIst ? steps.length - 1 : steps.length - 2);
        } else {
            steps.push({ length: roh[i].len, turn: sign * w.biege, rohDir: roh[i].dir });
        }
    }

    // Lage: der längste Schenkel rastet ein (kurze Schenkel zittern mehr),
    // die übrigen folgen über die eingerasteten Biegewinkel
    let summe = 0, lang = 0, langSumme = 0;
    steps.forEach((s, i) => {
        summe += i === 0 ? 0 : s.turn;
        if (!umschlaege.includes(i) && s.length > steps[lang].length) { lang = i; langSumme = summe; }
        if (i === 0) langSumme = 0;
    });
    const dir0 = normWinkel(richtungEinrasten(steps[lang].rohDir, raster) - langSumme);
    steps.forEach(s => delete s.rohDir);

    return {
        start: { x: p[0].x, y: p[0].y },
        direction: dir0,
        steps,
        umschlaege,
        roh: ecken.map(i => ({ x: p[i].x, y: p[i].y }))
    };
}

/** Punkte eines Ergebnisses (für die Vorschau), in derselben Einheit wie die Längen */
export function schrittePunkte(start, direction, steps) {
    const pts = [{ x: start.x, y: start.y }];
    let d = direction;
    steps.forEach((s, i) => {
        d = i === 0 ? direction : d + s.turn;
        const last = pts[pts.length - 1];
        pts.push({ x: last.x + s.length * Math.cos(rad(d)), y: last.y - s.length * Math.sin(rad(d)) });
    });
    return pts;
}

/**
 * Mehrere Striche zu einem Linienzug verbinden: beginnt der neue Strich am
 * Ende (oder Anfang) des bisherigen, wird er angehängt (bzw. vorne
 * angesetzt). Sonst ist er eine neue Skizze. Rückgabe: { punkte, neu }.
 */
export function strichAnhaengen(bisher, strich, fang = 30) {
    if (!bisher || bisher.length < 2 || !strich || strich.length < 1) return { punkte: strich.slice(), neu: true };
    const a0 = bisher[0], a1 = bisher[bisher.length - 1];
    const s0 = strich[0], s1 = strich[strich.length - 1];
    if (dist(a1, s0) <= fang) return { punkte: bisher.concat(strich), neu: false };
    if (dist(a0, s1) <= fang) return { punkte: strich.concat(bisher), neu: false };
    if (dist(a0, s0) <= fang) return { punkte: strich.slice().reverse().concat(bisher), neu: false };
    if (dist(a1, s1) <= fang) return { punkte: bisher.concat(strich.slice().reverse()), neu: false };
    return { punkte: strich.slice(), neu: true };
}
