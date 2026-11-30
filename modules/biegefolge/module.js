/**
 * Modul Biegefolge – Biegereihenfolge für die Handabkantbank
 * (Schwenkbiegemaschine ohne Hinteranschlag).
 *
 * Festlegungen (Bastian, 30.11.2026):
 * - Biegelinien werden angerissen und an die Biegekante (Vorderkante der
 *   Oberwange) gelegt. Anrissmasse = Summe der Schenkel wie die Abwicklung
 *   von OpenBender (auf ganze mm gerundete Schenkel).
 * - Winkel an der Bank = 180° − Innenwinkel (so weit schwenkt die Biegewange).
 * - Die Bank schafft höchstens 136° (Standard, Einstellung wie die Winkel-
 *   anzeige, Bastian 30.11.). Umschläge: so weit wie möglich
 *   vorbiegen, dann zudrücken. Rückfederung wird nicht eingerechnet.
 * - Sichtseite je Profil festlegbar.
 *
 * Modell der Bank (Seitenansicht, y nach oben, x nach vorne zum Bediener):
 * Biegekante im Nullpunkt, Tisch/Unterwange hinten (x < 0, y < 0),
 * Oberwange hinten oben, Vorderfläche um den grössten Biegewinkel geneigt,
 * Biegewange vorne (x > 0), schwenkt den vorderen Teil nach oben.
 * Die Rechnung steht oben als reine Funktionen (getestet in tests/biegefolge).
 */

export const STANDARD = Object.freeze({ maxWinkel: 136 }); // wie DEFAULTS.maxBend in js/utils/AngleMode.js

const UMSCHLAG_OEFFNUNG = 18;   // wie Profile.js: Öffnung ≤ 18° = Umschlag
const GERADE = 0.5;             // unter 0,5° Richtungsänderung keine Biegung
const TOL = 0.5;                // mm, Toleranz für die Lageprüfung
const ZEICHEN_UMSCHLAG = 172;   // Umschlag in Skizzen leicht offen zeichnen
const SUCHE_GRENZE = 20000;     // höchstens so viele Schritte beim Suchen der Reihenfolge

const RAD = Math.PI / 180;
const summe = (a) => a.reduce((s, x) => s + x, 0);
const abstand = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
const normWinkel = (w) => { while (w > 180) w -= 360; while (w <= -180) w += 360; return w; };
const drehe = (p, w) => ({ x: p.x * Math.cos(w) - p.y * Math.sin(w), y: p.x * Math.sin(w) + p.y * Math.cos(w) });

/** Zahl deutsch: ganze Zahl oder eine Nachkommastelle */
export function fmt(z, stellen = 1) {
    const f = 10 ** stellen;
    const r = Math.round(z * f) / f;
    const t = Number.isInteger(r) ? String(r) : r.toFixed(stellen).replace(/0+$/, '');
    return t.replace('.', ',').replace(/^-0$/, '0');
}

// --- Rechnung ---------------------------------------------------------------

/**
 * Profil (wie api.profile.get(), Bildschirm-Koordinaten y nach unten) als
 * Kette von Kante A nach Kante B. Kante A ist das Ende mit dem kleineren
 * Punkt-Index (bleibt beim Bearbeiten gleich).
 * Liefert { punkte (y nach oben), idx, laengen, hinten, conical } oder { fehler, text }.
 */
export function kette(profil) {
    const pts = (profil && profil.points) || [];
    const segs = ((profil && profil.segments) || []).filter((s) => pts[s.startIndex] && pts[s.endIndex] && s.startIndex !== s.endIndex);
    if (!segs.length) return { fehler: 'leer', text: 'Noch kein Profil gezeichnet.' };
    const nachbarn = new Map();
    segs.forEach((s, si) => {
        for (const [a, b] of [[s.startIndex, s.endIndex], [s.endIndex, s.startIndex]]) {
            if (!nachbarn.has(a)) nachbarn.set(a, []);
            nachbarn.get(a).push({ si, b });
        }
    });
    for (const l of nachbarn.values()) {
        if (l.length > 2) return { fehler: 'verzweigt', text: 'Das Profil hat eine Abzweigung. Die Biegefolge geht nur für Profile aus einem Stück ohne Abzweigung.' };
    }
    const enden = [...nachbarn].filter(([, l]) => l.length === 1).map(([i]) => i).sort((a, b) => a - b);
    if (!enden.length) return { fehler: 'geschlossen', text: 'Das Profil ist geschlossen. Die Biegefolge braucht zwei freie Blechkanten.' };
    const idx = [enden[0]];
    const folge = [];
    const benutzt = new Set();
    for (let akt = enden[0]; ;) {
        const n = nachbarn.get(akt).find((x) => !benutzt.has(x.si));
        if (!n) break;
        benutzt.add(n.si);
        folge.push(n.si);
        idx.push(n.b);
        akt = n.b;
    }
    if (benutzt.size !== segs.length) return { fehler: 'getrennt', text: 'Das Profil besteht aus mehreren getrennten Teilen.' };
    const punkte = idx.map((i) => ({ x: pts[i].x, y: -pts[i].y }));
    const laengen = folge.map((si, k) => abstand(punkte[k], punkte[k + 1]));
    if (laengen.some((l) => l < 1e-6)) return { fehler: 'null', text: 'Das Profil hat einen Schenkel mit Länge 0.' };
    const conical = !!(profil && profil.conical);
    const hinten = conical ? folge.map((si, k) => {
        const b = segs[si].backLength;
        return Number.isFinite(b) && b > 0 ? b : laengen[k];
    }) : null;
    return { punkte, idx, laengen, hinten, conical };
}

/**
 * Biegungen der Kette mit Anrissmassen. Linie 1 ist die Biegung nächst Kante A.
 * turn: Richtungsänderung (Grad, + = links herum in y-nach-oben),
 * bank: Winkel an der Bank (= 180° − Innenwinkel).
 */
export function biegungen(k, opt = {}) {
    const max = opt.maxWinkel ?? STANDARD.maxWinkel;
    const n = k.laengen.length;
    const r = k.laengen.map(Math.round);
    const rh = k.hinten ? k.hinten.map(Math.round) : null;
    const gesamt = summe(r);
    const gesamtH = rh ? summe(rh) : gesamt;
    const richtung = k.laengen.map((_, i) => Math.atan2(k.punkte[i + 1].y - k.punkte[i].y, k.punkte[i + 1].x - k.punkte[i].x) / RAD);
    const liste = [];
    let s = 0;
    let sh = 0;
    for (let v = 1; v < n; v++) {
        s += r[v - 1];
        sh += rh ? rh[v - 1] : r[v - 1];
        const turn = normWinkel(richtung[v] - richtung[v - 1]);
        const bank = Math.abs(turn);
        if (bank < GERADE) continue;
        const umschlag = 180 - bank <= UMSCHLAG_OEFFNUNG;
        liste.push({
            vertex: v, turn, bank, innen: 180 - bank, umschlag,
            ziel: umschlag ? 180 : bank,
            ueberMax: !umschlag && bank > max + 0.05,
            abA: s, abB: gesamt - s,
            abAhinten: sh, abBhinten: gesamtH - sh
        });
    }
    liste.forEach((b, i) => { b.linie = i + 1; });
    return { liste, gesamt, gesamtH, schenkel: r, schenkelHinten: rh };
}

/** Punkte der Kette mit den Winkeln (Map vertex → turn), Start im Nullpunkt nach rechts */
export function form(k, winkel) {
    const p = [{ x: 0, y: 0 }];
    let dir = 0;
    k.laengen.forEach((l, i) => {
        if (i > 0) dir += (winkel.get(i) || 0) * RAD;
        const q = p[i];
        p.push({ x: q.x + l * Math.cos(dir), y: q.y + l * Math.sin(dir) });
    });
    return p;
}

/**
 * Lage des Blechs für eine Biegung: Linie an der Biegekante, Teil der Seite
 * `vorne` ('A' oder 'B') liegt vorne auf der Biegewange. Die Innenseite der
 * Biegung liegt immer oben (die Wange biegt nach oben).
 * Liefert Punkte in Bank-Koordinaten vor und nach dem Biegen und die Warnungen.
 */
export function lage(k, b, winkel, vorne, opt = {}) {
    const max = opt.maxWinkel ?? STANDARD.maxWinkel;
    const P = form(k, winkel);
    const v = b.vertex;
    const n = k.laengen.length;
    const o = P[v];
    const ziel = vorne === 'B' ? P[v + 1] : P[v - 1];
    const L = abstand(o, ziel);
    const ux = (ziel.x - o.x) / L;
    const uy = (ziel.y - o.y) / L;
    const innenOben = vorne === 'B' ? b.turn > 0 : b.turn < 0;
    const sp = innenOben ? 1 : -1;
    const vorher = P.map((p) => {
        const dx = p.x - o.x;
        const dy = p.y - o.y;
        return { x: dx * ux + dy * uy, y: sp * (-dx * uy + dy * ux) };
    });
    // Schenkel j verbindet Punkt j und j+1
    const istVorne = (j) => (vorne === 'B' ? j >= v : j < v);
    const dreh = Math.min(b.ziel, max) * RAD;
    const nachher = vorher.map((p, i) => {
        const vorn = vorne === 'B' ? i >= v : i <= v;
        return vorn ? drehe(p, dreh) : p;
    });

    // Prüfpunkte entlang der Schenkel
    const proben = (pts, auswahl) => {
        const out = [];
        for (let j = 0; j < n; j++) {
            if (!auswahl(j)) continue;
            const a = pts[j];
            const c = pts[j + 1];
            const m = Math.max(2, Math.ceil(k.laengen[j] / 5));
            for (let t = 0; t <= m; t++) out.push({ x: a.x + (c.x - a.x) * t / m, y: a.y + (c.y - a.y) * t / m });
        }
        return out;
    };
    const hintenVor = proben(vorher, (j) => !istVorne(j));
    const vorneVor = proben(vorher, istVorne);
    const vorneNach = proben(nachher, istVorne);

    const warnungen = [];
    const treffer = [];
    const unten = hintenVor.filter((p) => p.y < -TOL);
    if (unten.length) {
        const tief = Math.max(...unten.map((p) => -p.y));
        const nah = Math.min(...unten.map((p) => -p.x));
        warnungen.push({ art: 'tisch', stufe: 'pruefen', text: `Hinten zeigt ein Schenkel ${fmt(tief, 0)} mm nach unten (ab ${fmt(nah, 0)} mm hinter der Biegekante). Das Blech liegt nicht flach auf dem Tisch. Hängt der Schenkel hinten über?` });
        treffer.push(...unten);
    }
    const hoch = hintenVor.filter((p) => p.y > TOL);
    if (hoch.length) {
        const h = Math.max(...hoch.map((p) => p.y));
        const nah = Math.min(...hoch.map((p) => -p.x));
        warnungen.push({ art: 'oberwange-hinten', stufe: 'pruefen', text: `Unter der Oberwange steht ein Schenkel ${fmt(h, 0)} mm hoch, ${fmt(nah, 0)} mm hinter der Biegekante. Passt er in die Oberwange?` });
    }
    const wange = vorneVor.filter((p) => p.y < -TOL);
    if (wange.length) {
        const tief = Math.max(...wange.map((p) => -p.y));
        const nah = Math.min(...wange.map((p) => p.x));
        warnungen.push({ art: 'wange', stufe: 'pruefen', text: `Vorne zeigt ein Schenkel ${fmt(tief, 0)} mm nach unten (ab ${fmt(nah, 0)} mm vor der Biegekante). Das Blech liegt nicht flach auf der Biegewange.` });
        treffer.push(...wange);
    }
    const grenze = (max + 0.5) * RAD;
    const stoss = vorneNach.filter((p) => p.y > TOL && Math.atan2(p.y, p.x) > grenze);
    if (stoss.length) {
        warnungen.push({ art: 'oberwange', stufe: 'kollision', text: 'Beim Hochschwenken schlägt das Blech an die Oberwange.' });
        treffer.push(...stoss);
    }
    if (b.ueberMax) {
        warnungen.push({ art: 'winkel', stufe: 'pruefen', text: `Die Bank schafft nur ${fmt(max)}°. Auf ${fmt(max)}° biegen und auf ${fmt(b.bank)}° nachdrücken.` });
    }
    const laengeVorne = summe(k.laengen.filter((_, j) => istVorne(j)));
    const punkte = 100 * warnungen.filter((w) => w.stufe === 'kollision').length + 10 * warnungen.filter((w) => w.stufe === 'pruefen').length;
    return {
        vorne, oben: b.turn > 0 ? 'L' : 'R', spiegel: sp,
        vorher, nachher, warnungen, treffer, punkte,
        anteilVorne: laengeVorne / summe(k.laengen)
    };
}

/** Bessere der beiden Lagen (weniger Warnungen, dann kürzerer Teil vorne) */
function besteLage(k, b, winkel, opt) {
    const a = lage(k, b, winkel, 'A', opt);
    const c = lage(k, b, winkel, 'B', opt);
    const wert = (x) => x.punkte + x.anteilVorne;
    return wert(a) <= wert(c) ? a : c;
}

/**
 * Vorschlag für die Reihenfolge: zuerst die Umschläge, dann von aussen nach
 * innen; unter allen Reihenfolgen die mit den wenigsten Warnungen (bei
 * Gleichstand die zuerst gefundene, also die nach dieser Regel).
 */
export function vorschlag(k, liste, opt = {}) {
    const nahEnde = (b) => Math.min(b.abA, b.abB);
    const sortiert = [...liste].sort((x, y) => (y.umschlag - x.umschlag) || (nahEnde(x) - nahEnde(y)) || (x.linie - y.linie));
    let beste = null;
    let besteWert = Infinity;
    let knoten = 0;
    const winkel = new Map();
    const suche = (folge, rest, wert) => {
        if (wert >= besteWert) return;
        if (!rest.length) { beste = folge.slice(); besteWert = wert; return; }
        if (knoten > SUCHE_GRENZE) return;
        const kandidaten = rest.some((b) => b.umschlag) ? rest.filter((b) => b.umschlag) : rest;
        for (const b of kandidaten) {
            knoten++;
            const l = besteLage(k, b, winkel, opt);
            winkel.set(b.vertex, Math.sign(b.turn) * b.ziel);
            folge.push(b);
            suche(folge, rest.filter((x) => x !== b), wert + l.punkte);
            folge.pop();
            winkel.delete(b.vertex);
        }
    };
    suche([], sortiert, 0);
    return (beste || sortiert).map((b) => b.linie);
}

/** Gespeicherte Reihenfolge gültig? (genau die Linien des Profils, jede einmal) */
export function reihenfolgeGueltig(reihenfolge, liste) {
    if (!Array.isArray(reihenfolge) || reihenfolge.length !== liste.length) return false;
    const soll = new Set(liste.map((b) => b.linie));
    return new Set(reihenfolge).size === reihenfolge.length && reihenfolge.every((l) => soll.has(l));
}

/**
 * Ganzer Plan. opt: { maxWinkel, reihenfolge?: [Linie], lage?: { Linie: 'A'|'B' } }
 * Liefert { fehler } oder { kette, biegung, schritte, vonHand }.
 */
export function planen(profil, opt = {}) {
    const k = kette(profil);
    if (k.fehler) return { fehler: k.fehler, text: k.text };
    const bg = biegungen(k, opt);
    if (!bg.liste.length) return { kette: k, biegung: bg, schritte: [], vonHand: false };
    const vonHand = reihenfolgeGueltig(opt.reihenfolge, bg.liste);
    const folge = vonHand ? opt.reihenfolge : vorschlag(k, bg.liste, opt);
    const festLage = opt.lage || {};
    const winkel = new Map();
    const schritte = [];
    folge.forEach((linie, i) => {
        const b = bg.liste.find((x) => x.linie === linie);
        const fest = festLage[linie] === 'A' || festLage[linie] === 'B' ? festLage[linie] : null;
        const l = fest ? lage(k, b, winkel, fest, opt) : besteLage(k, b, winkel, opt);
        const vor = schritte[i - 1];
        schritte.push({
            nr: i + 1, biegung: b, ...l,
            lageVonHand: !!fest,
            wenden: !!vor && vor.oben !== l.oben,
            drehen: !!vor && vor.vorne !== l.vorne,
            winkelVorher: new Map(winkel)
        });
        winkel.set(b.vertex, Math.sign(b.turn) * b.ziel);
    });
    return { kette: k, biegung: bg, schritte, vonHand };
}

// --- Skizzen (SVG) ------------------------------------------------------------

const FARBE = { blech: '#2c3e50', nachher: '#2471a3', sicht: '#e67e22', maschine: '#aab7b8', maschineRand: '#7f8c8d', rot: '#c0392b', text: '#34495e' };

/** Text mit weissem Rand (bleibt auf Linien lesbar); y schon in SVG-Richtung */
function text(x, y, inhalt, fs, anker = 'middle', farbe = FARBE.text) {
    return `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" font-size="${fs.toFixed(2)}" text-anchor="${anker}" fill="${farbe}" font-weight="bold" paint-order="stroke" stroke="#fff" stroke-width="${(fs * 0.22).toFixed(2)}" stroke-linejoin="round">${inhalt}</text>`;
}

/** Linienzug in SVG-Punkten (y gespiegelt) */
const pfad = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${(-p.y).toFixed(2)}`).join(' ');

/** Linienzug um d seitlich versetzt (seite +1 = links der Laufrichtung), je Schenkel einzeln */
function versatz(pts, d, seite) {
    const out = [];
    for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i];
        const c = pts[i + 1];
        const l = abstand(a, c) || 1;
        const nx = -(c.y - a.y) / l * d * seite;
        const ny = (c.x - a.x) / l * d * seite;
        out.push([{ x: a.x + nx, y: a.y + ny }, { x: c.x + nx, y: c.y + ny }]);
    }
    return out;
}

/** Winkel für Skizzen: geschlossene Umschläge leicht offen */
function zeichenWinkel(winkel) {
    const w = new Map();
    winkel.forEach((t, v) => w.set(v, Math.abs(t) >= 179.9 ? Math.sign(t) * ZEICHEN_UMSCHLAG : t));
    return w;
}

function rahmen(pts, rand) {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => -p.y);
    const x0 = Math.min(...xs) - rand;
    const y0 = Math.min(...ys) - rand;
    return { x0, y0, w: Math.max(...xs) - Math.min(...xs) + 2 * rand, h: Math.max(...ys) - Math.min(...ys) + 2 * rand };
}

/** Fertiges Profil wie gezeichnet: Kanten A/B, Linien-Nummern, Seiten ① ② und Sichtseite */
export function profilSvg(plan, sicht, opt = {}) {
    const k = plan.kette;
    const p = k.punkte;
    const rb = rahmen(p, 1);
    const S = Math.max(rb.w, rb.h, 40);
    const rand = S * 0.16;
    const r = rahmen(p, rand);
    const fs = S * 0.055;
    const sw = opt.strich || 2.5;
    const teile = [];
    if (sicht === 'L' || sicht === 'R') {
        versatz(p, S * 0.018, sicht === 'L' ? 1 : -1).forEach(([a, c]) => {
            teile.push(`<path d="${pfad([a, c])}" stroke="${FARBE.sicht}" stroke-width="${sw * 2}" vector-effect="non-scaling-stroke" fill="none" stroke-linecap="round"/>`);
        });
    }
    teile.push(`<path d="${pfad(p)}" stroke="${FARBE.blech}" stroke-width="${sw}" vector-effect="non-scaling-stroke" fill="none" stroke-linejoin="round"/>`);
    // Seiten ① und ② am längsten Schenkel
    const j = k.laengen.indexOf(Math.max(...k.laengen));
    const a = p[j];
    const c = p[j + 1];
    const m = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
    const l = k.laengen[j];
    const nx = -(c.y - a.y) / l;
    const ny = (c.x - a.x) / l;
    const marke = (seite, z) => {
        const q = { x: m.x + nx * seite * S * 0.08, y: m.y + ny * seite * S * 0.08 };
        const farbe = sicht === (seite > 0 ? 'L' : 'R') ? FARBE.sicht : FARBE.text;
        return text(q.x, -q.y + fs * 0.35, z, fs * 1.05, 'middle', farbe);
    };
    teile.push(marke(1, 'I'), marke(-1, 'II'));
    // Kanten
    const kante = (pt, nb, txt) => {
        const dx = pt.x - nb.x;
        const dy = pt.y - nb.y;
        const ll = Math.hypot(dx, dy) || 1;
        const q = { x: pt.x + dx / ll * fs * 1.3, y: pt.y + dy / ll * fs * 1.3 };
        return `<circle cx="${pt.x.toFixed(2)}" cy="${(-pt.y).toFixed(2)}" r="${(fs * 0.22).toFixed(2)}" fill="${FARBE.blech}"/>${text(q.x, -q.y + fs * 0.35, txt, fs)}`;
    };
    teile.push(kante(p[0], p[1], 'A'), kante(p[p.length - 1], p[p.length - 2], 'B'));
    // Linien-Nummern an den Biegungen
    plan.biegung.liste.forEach((b) => {
        const q = p[b.vertex];
        const d1 = p[b.vertex - 1];
        const d2 = p[b.vertex + 1];
        const ax = (d1.x - q.x) / abstand(q, d1) + (d2.x - q.x) / abstand(q, d2);
        const ay = (d1.y - q.y) / abstand(q, d1) + (d2.y - q.y) / abstand(q, d2);
        const al = Math.hypot(ax, ay);
        const ox = al > 1e-6 ? -ax / al : -(d2.y - q.y) / abstand(q, d2);
        const oy = al > 1e-6 ? -ay / al : (d2.x - q.x) / abstand(q, d2);
        const t = { x: q.x + ox * fs * 1.1, y: q.y + oy * fs * 1.1 };
        teile.push(`<circle cx="${t.x.toFixed(2)}" cy="${(-t.y).toFixed(2)}" r="${(fs * 0.62).toFixed(2)}" fill="#fff" stroke="${FARBE.nachher}" stroke-width="1.2" vector-effect="non-scaling-stroke"/>
            <text x="${t.x.toFixed(2)}" y="${(-t.y + fs * 0.33).toFixed(2)}" font-size="${(fs * 0.9).toFixed(2)}" text-anchor="middle" fill="${FARBE.nachher}" font-weight="bold">${b.linie}</text>`);
    });
    return `<svg class="${opt.klasse || 'bf-svg'}" viewBox="${r.x0.toFixed(2)} ${r.y0.toFixed(2)} ${r.w.toFixed(2)} ${r.h.toFixed(2)}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Profil mit Biegelinien">${teile.join('')}</svg>`;
}

/** Zuschnitt flach von oben: Kante A links, Biegelinien mit Nummer und Mass */
export function zuschnittSvg(plan) {
    const bg = plan.biegung;
    const W = 600;
    const H = 132;
    const x = (s) => 16 + (s / bg.gesamt) * (W - 32);
    const teile = [`<rect x="16" y="34" width="${W - 32}" height="50" fill="#f4f6f7" stroke="${FARBE.blech}" stroke-width="2"/>`,
        text(16, 26, 'Kante A', 19, 'start'), text(W - 16, 26, 'Kante B', 19, 'end')];
    bg.liste.forEach((b) => {
        const xx = x(b.abA);
        teile.push(`<line x1="${xx}" y1="34" x2="${xx}" y2="84" stroke="${FARBE.nachher}" stroke-width="2" stroke-dasharray="6 4"/>`,
            `<circle cx="${xx}" cy="59" r="13" fill="#fff" stroke="${FARBE.nachher}" stroke-width="2"/>`,
            text(xx, 66, String(b.linie), 18, 'middle', FARBE.nachher),
            text(xx, 106, fmt(b.abA, 0), 19));
    });
    teile.push(`<text x="${W / 2}" y="${H - 4}" font-size="15" text-anchor="middle" fill="#7f8c8d">Zuschnitt ${fmt(bg.gesamt, 0)} mm · Masse ab Kante A</text>`);
    return `<svg class="bf-svg bf-zuschnitt" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Zuschnitt mit Biegelinien">${teile.join('')}</svg>`;
}

/** Seitenansicht eines Schritts: Blech in der Bank vor (dunkel) und nach dem Biegen (blau) */
export function schrittSvg(plan, schritt, sicht, opt = {}) {
    const max = opt.maxWinkel ?? STANDARD.maxWinkel;
    const k = plan.kette;
    const b = schritt.biegung;
    // gleiche Lage, aber mit leicht offenen Umschlägen gezeichnet
    const z = lage(k, b, zeichenWinkel(schritt.winkelVorher), schritt.vorne, { maxWinkel: max });
    const vor = z.vorher;
    const nach = z.nachher;
    // Bildausschnitt: vorderer Teil ganz, hinten nur der Bereich nahe der Biegekante
    const istVorn = (i) => (schritt.vorne === 'B' ? i >= b.vertex : i <= b.vertex);
    const vorn = [];
    vor.forEach((p, i) => { if (istVorn(i)) vorn.push(p, nach[i]); });
    const weite = Math.max(30, ...vorn.map((p) => Math.hypot(p.x, p.y)));
    const R = Math.max(weite * 2, 60);
    const hinten = [];
    vor.forEach((p, i) => {
        if (istVorn(i)) return;
        const d = Math.hypot(p.x, p.y);
        if (d <= R || (Math.abs(p.y) > TOL && d <= 2.5 * R)) hinten.push(p);
    });
    if (vor.some((p, i) => !istVorn(i) && Math.hypot(p.x, p.y) > R)) hinten.push({ x: -R, y: 0 });
    const alle = [...vorn, ...hinten, { x: 0, y: 0 }];
    const rb = rahmen(alle, 1);
    const S = Math.max(rb.w, rb.h, 60);
    // Maschine (schematisch, Grösse aus der Skizze)
    const oh = S * 0.3;
    const ot = S * 0.42;
    const tisch = S * 0.08;
    const wl = Math.min(S * 0.3, Math.max(...vor.map((p) => p.x), S * 0.15));
    const wd = S * 0.07;
    const fx = oh / Math.tan(max * RAD);
    const spalt = S * 0.012;
    const oberwange = [{ x: 0, y: spalt }, { x: fx, y: oh }, { x: -ot, y: oh }, { x: -ot, y: spalt }];
    const tischP = [{ x: 0, y: -spalt }, { x: -ot, y: -spalt }, { x: -ot, y: -spalt - tisch }, { x: 0, y: -spalt - tisch }];
    const wangeVor = [{ x: 0, y: -spalt }, { x: wl, y: -spalt }, { x: wl, y: -spalt - wd }, { x: 0, y: -spalt - wd }];
    const dreh = Math.min(b.ziel, max) * RAD;
    const wangeNach = wangeVor.map((p) => drehe(p, dreh));
    const rahmenPts = [...alle, ...oberwange, ...wangeVor, ...wangeNach];
    const r = rahmen(rahmenPts, S * 0.06);
    const fs = S * 0.05;
    // Tisch bis an den Bildrand
    tischP[1].x = tischP[2].x = Math.min(-ot, r.x0);
    const poly = (pts, attr) => `<path d="${pfad(pts)} Z" ${attr}/>`;
    const teile = [];
    teile.push(poly(tischP, `fill="${FARBE.maschine}" opacity=".55"`));
    teile.push(poly(oberwange, `fill="${FARBE.maschine}" stroke="${FARBE.maschineRand}" stroke-width="1" vector-effect="non-scaling-stroke"`));
    teile.push(poly(wangeVor, `fill="#d6eaf8" stroke="#85929e" stroke-width="1" vector-effect="non-scaling-stroke"`));
    teile.push(poly(wangeNach, `fill="none" stroke="${FARBE.maschineRand}" stroke-width="1" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"`));
    // Schwenkbogen
    const rr = Math.min(wl * 0.8, S * 0.22);
    const bogenEnde = drehe({ x: rr, y: 0 }, dreh);
    teile.push(`<path d="M${rr.toFixed(2)} 0 A${rr.toFixed(2)} ${rr.toFixed(2)} 0 ${dreh > Math.PI ? 1 : 0} 0 ${bogenEnde.x.toFixed(2)} ${(-bogenEnde.y).toFixed(2)}" stroke="${FARBE.nachher}" stroke-width="1.5" fill="none" vector-effect="non-scaling-stroke" marker-end="url(#bf-pfeil)"/>`);
    // Sichtseite am Blech vorher
    if (sicht === 'L' || sicht === 'R') {
        const seite = (sicht === 'L' ? 1 : -1) * z.spiegel;
        versatz(vor, S * 0.016, seite).forEach(([a, c]) => {
            teile.push(`<path d="${pfad([a, c])}" stroke="${FARBE.sicht}" stroke-width="4" vector-effect="non-scaling-stroke" fill="none" stroke-linecap="round"/>`);
        });
    }
    // vorderer Teil nach dem Biegen
    const vorneIdx = vor.map((_, i) => i).filter(istVorn);
    teile.push(`<path d="${pfad(vorneIdx.map((i) => nach[i]))}" stroke="${FARBE.nachher}" stroke-width="2.5" stroke-dasharray="7 4" fill="none" vector-effect="non-scaling-stroke"/>`);
    teile.push(`<path d="${pfad(vor)}" stroke="${FARBE.blech}" stroke-width="3" fill="none" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`);
    // Kollisionspunkte
    schritt.treffer.slice(0, 60).forEach((p) => {
        teile.push(`<circle cx="${p.x.toFixed(2)}" cy="${(-p.y).toFixed(2)}" r="${(S * 0.008).toFixed(2)}" fill="${FARBE.rot}"/>`);
    });
    // Kante A markieren (ausserhalb des Bilds: am Rand mit Pfeil)
    const kA = vor[0];
    const imRahmen = kA.x >= r.x0 && kA.x <= r.x0 + r.w && -kA.y >= r.y0 && -kA.y <= r.y0 + r.h;
    if (imRahmen) {
        teile.push(`<circle cx="${kA.x.toFixed(2)}" cy="${(-kA.y).toFixed(2)}" r="${(fs * 0.25).toFixed(2)}" fill="${FARBE.blech}"/>`,
            text(kA.x, -kA.y - fs * 0.6, 'A', fs, 'middle'));
    } else {
        const links = kA.x < r.x0;
        const y = Math.min(Math.max(-kA.y - fs * 0.6, r.y0 + fs), r.y0 + r.h - fs * 1.5);
        teile.push(text(links ? r.x0 + fs * 0.3 : r.x0 + r.w - fs * 0.3, y, links ? '← A' : 'A →', fs, links ? 'start' : 'end'));
    }
    // vorne / hinten
    teile.push(text(r.x0 + r.w - fs * 0.3, r.y0 + r.h - fs * 0.4, 'vorne (du)', fs * 0.8, 'end', '#7f8c8d'),
        text(r.x0 + fs * 0.3, r.y0 + r.h - fs * 0.4, 'hinten', fs * 0.8, 'start', '#7f8c8d'));
    const defs = `<defs><marker id="bf-pfeil" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${FARBE.nachher}"/></marker></defs>`;
    return `<svg class="bf-svg bf-schritt-svg" viewBox="${r.x0.toFixed(2)} ${r.y0.toFixed(2)} ${r.w.toFixed(2)} ${r.h.toFixed(2)}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Lage in der Abkantbank">${defs}${teile.join('')}</svg>`;
}

/** Text-Anweisungen eines Schritts */
export function anweisungen(schritt, sicht, opt = {}) {
    const max = opt.maxWinkel ?? STANDARD.maxWinkel;
    const b = schritt.biegung;
    const z = [];
    z.push(`Linie ${b.linie} an die Biegekante (Vorderkante Oberwange).`);
    z.push(schritt.vorne === 'A' ? 'Kante A nach vorne zu dir.' : 'Kante A nach hinten, Kante B nach vorne zu dir.');
    if (sicht === 'L' || sicht === 'R') z.push(schritt.oben === sicht ? 'Sichtseite oben.' : 'Sichtseite unten.');
    if (b.umschlag) z.push(`Auf ${fmt(max)}° vorbiegen, dann zudrücken.`);
    else if (b.ueberMax) z.push(`Auf ${fmt(max)}° biegen, dann auf ${fmt(b.bank)}° nachdrücken.`);
    else z.push(`Auf ${fmt(b.bank)}° biegen.`);
    return z;
}

// --- Stil ---------------------------------------------------------------------

const STIL = `
.bf { display: grid; grid-template-columns: minmax(300px, 430px) minmax(0, 1fr); gap: 20px; align-items: start; color: #2c3e50; }
.bf * { box-sizing: border-box; }
.bf-karte { background: #fff; border: 1px solid #e3e7eb; border-radius: 10px; padding: 14px 16px; margin-bottom: 14px; }
.bf-karte h3 { margin: 0 0 10px; font-size: 1rem; text-transform: uppercase; letter-spacing: .03em; color: #34495e; }
.bf-segment { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
.bf-segment button { flex: 1 1 0; min-height: 48px; min-width: 80px; padding: 8px 10px; font-size: 1rem; font-weight: bold; border: 2px solid #ced4da; background: #f8f9fa; color: #495057; border-radius: 8px; cursor: pointer; }
.bf-segment button.aktiv { border-color: #e67e22; background: #fdebd0; color: #935116; }
.bf-svg { width: 100%; height: auto; display: block; background: #fff; font-family: inherit; }
.bf-profil { max-height: 260px; }
.bf-hinweis { color: #7f8c8d; font-size: .88rem; margin: 8px 0 0; }
.bf-meldung { border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; font-size: 1rem; }
.bf-meldung.leer { background: #eaf2f8; color: #1f618d; border: 1px solid #aed6f1; }
.bf-meldung.warnung { background: #fef5e7; color: #935116; border: 1px solid #f8c471; }
.bf-tabelle-rahmen { overflow-x: auto; margin-top: 10px; }
.bf-tabelle { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.bf-tabelle th, .bf-tabelle td { padding: 10px 6px; text-align: right; border-bottom: 1px solid #eef0f2; white-space: nowrap; }
.bf-tabelle th { background: #f1f3f5; font-size: .8rem; color: #495057; }
.bf-tabelle td:first-child, .bf-tabelle th:first-child { text-align: center; font-weight: bold; }
.bf-tabelle td.bf-links, .bf-tabelle th.bf-links { text-align: left; }
.bf-kopf { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.bf-kopf .bf-status { flex: 1 1 200px; color: #495057; }
.bf-knopf { min-height: 48px; padding: 8px 16px; font-size: 1rem; font-weight: bold; border: 2px solid #ced4da; background: #f8f9fa; color: #2c3e50; border-radius: 8px; cursor: pointer; }
.bf-knopf:disabled { opacity: .35; cursor: default; }
.bf-schritte { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 14px; }
.bf-schritt { background: #fff; border: 1px solid #e3e7eb; border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
.bf-schritt.kollision { border-color: #c0392b; box-shadow: 0 0 0 1px #c0392b inset; }
.bf-schritt-kopf { display: flex; align-items: baseline; gap: 10px; }
.bf-nr { background: #2c3e50; color: #fff; border-radius: 8px; padding: 4px 10px; font-weight: bold; font-size: 1.1rem; }
.bf-linie { font-weight: bold; font-size: 1.05rem; flex: 1; }
.bf-grad { font-size: 1.9rem; font-weight: bold; color: #2471a3; line-height: 1; }
.bf-grad small { display: block; font-size: .72rem; color: #7f8c8d; font-weight: normal; text-align: right; }
.bf-schritt-svg { border: 1px solid #eef0f2; border-radius: 8px; max-height: 260px; }
.bf-anw { margin: 0; padding-left: 20px; font-size: 1.02rem; }
.bf-anw li { margin: 3px 0; }
.bf-marken { display: flex; gap: 6px; flex-wrap: wrap; }
.bf-marke { border-radius: 999px; padding: 5px 12px; font-weight: bold; font-size: .95rem; background: #eaf2f8; color: #1f618d; }
.bf-marke.wenden { background: #fdebd0; color: #935116; }
.bf-marke.hand { background: #f2f3f4; color: #616a6b; }
.bf-warn { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; }
.bf-warn li { border-radius: 8px; padding: 8px 10px; font-size: .93rem; }
.bf-warn li.pruefen { background: #fef5e7; color: #935116; }
.bf-warn li.kollision { background: #fdedec; color: #922b21; font-weight: bold; }
.bf-tasten { display: flex; gap: 8px; }
.bf-tasten button { min-height: 48px; min-width: 56px; font-size: 1.2rem; border: 2px solid #ced4da; background: #f8f9fa; border-radius: 8px; cursor: pointer; color: #2c3e50; }
.bf-tasten button.bf-lage { flex: 1; font-size: 1rem; font-weight: bold; }
.bf-tasten button:disabled { opacity: .35; cursor: default; }
@media (max-width: 1150px) { .bf { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 520px) {
  .bf-schritte { grid-template-columns: minmax(0, 1fr); }
  .bf-tabelle th, .bf-tabelle td { padding: 8px 5px; font-size: .9rem; }
}
`;

// --- Modul --------------------------------------------------------------------

const WINKEL_SCHLUESSEL = 'openbender.winkel';
const WINKEL_EVENT = 'openbender:winkelanzeige';

function leseWinkelEinstellung() {
    try { return JSON.parse(localStorage.getItem(WINKEL_SCHLUESSEL) || '{}') || {}; } catch (e) { return {}; }
}

/** maxBend der Winkelanzeige; 0 (= kein Hinweis) oder ungültig: Standard 136° */
export function maxAusEinstellung(e) {
    const m = Number(e && e.maxBend);
    return Number.isFinite(m) && m >= 90 && m < 180 ? m : STANDARD.maxWinkel;
}

let abmelden = null;

const leereDaten = () => ({ v: 1, sicht: null, reihenfolge: null, lage: {} });

function vervollstaendige(d) {
    const x = d && typeof d === 'object' ? d : {};
    return {
        v: 1,
        sicht: x.sicht === 'L' || x.sicht === 'R' ? x.sicht : null,
        reihenfolge: Array.isArray(x.reihenfolge) ? x.reihenfolge.filter(Number.isInteger) : null,
        lage: x.lage && typeof x.lage === 'object' ? { ...x.lage } : {}
    };
}

export default {
    id: 'biegefolge',
    name: 'Biegefolge',
    version: '0.1.0',
    apiVersion: 1,
    author: 'Bastian',
    description: 'Biegereihenfolge für die Handabkantbank: Anrissmasse, Winkel an der Bank, Lage des Blechs je Biegung und Sichtseite.',

    dispose() {
        if (abmelden) abmelden();
        abmelden = null;
    },

    register(api) {
        const esc = api.ui.esc;
        let daten = leereDaten();
        let plan = null;

        // Grösster Biegewinkel: dieselbe Einstellung wie die Winkelanzeige von
        // OpenBender (⚙️ Einstellungen → Allgemein → Winkel, js/utils/AngleMode.js).
        // Die Modul-Schnittstelle kennt sie noch nicht, darum direkt gelesen.
        const maxWinkel = () => maxAusEinstellung(leseWinkelEinstellung());
        const neuZeichnen = () => { if (sichtbar()) zeigen(); };
        document.addEventListener(WINKEL_EVENT, neuZeichnen);
        abmelden = () => document.removeEventListener(WINKEL_EVENT, neuZeichnen);

        const tab = api.ui.addTab({
            id: 'folge',
            label: '🔢 Biegefolge',
            shortLabel: '🔢',
            title: 'Biegereihenfolge für die Abkantbank',
            docType: 'profile',
            onShow: () => zeigen()
        });
        const el = tab.container;

        const sichtbar = () => api.ui.currentTab() === tab.key && api.documents.current() === 'profile';
        api.on('profile:updated', () => { if (sichtbar()) zeigen(); });
        api.on('document:loaded', () => { if (sichtbar()) zeigen(); });

        // Sichtseite im Profil-Editor zeigen
        api.canvas.onDraw((ctx, info) => {
            if (api.documents.current() !== 'profile') return;
            const d = vervollstaendige(api.data.get());
            if (!d.sicht) return;
            const k = kette({ points: info.points, segments: info.segments });
            if (k.fehler) return;
            const seite = d.sicht === 'L' ? 1 : -1;
            ctx.strokeStyle = 'rgba(230, 126, 34, 0.85)';
            ctx.lineWidth = 4 / info.scale;
            ctx.lineCap = 'round';
            versatz(k.punkte, 5 / info.scale, seite).forEach(([a, c]) => {
                ctx.beginPath();
                ctx.moveTo(a.x, -a.y);
                ctx.lineTo(c.x, -c.y);
                ctx.stroke();
            });
        });

        const speichern = () => {
            api.data.set(daten);
            api.canvas.redraw();
        };

        function zeigen() {
            daten = vervollstaendige(api.data.get());
            const max = maxWinkel();
            plan = planen(api.profile.get(), { maxWinkel: max, reihenfolge: daten.reihenfolge, lage: daten.lage });
            // ungültige gespeicherte Reihenfolge (Profil geändert) verwerfen
            if (!plan.fehler && daten.reihenfolge && !plan.vonHand) {
                daten.reihenfolge = null;
                daten.lage = {};
                api.data.set(daten);
                api.ui.toast('Das Profil hat sich geändert. Die Biegefolge ist neu vorgeschlagen.', 'info', 4000);
                plan = planen(api.profile.get(), { maxWinkel: max });
            }
            el.innerHTML = `<style>${STIL}</style><div class="bf">${plan.fehler ? fehlerHtml() : `<div class="bf-links">${linksHtml(max)}</div><div class="bf-rechts">${rechtsHtml(max)}</div>`}</div>`;
        }

        function fehlerHtml() {
            return `<div class="bf-meldung leer" style="grid-column: 1 / -1">${esc(plan.text)}</div>`;
        }

        function linksHtml(max) {
            const bg = plan.biegung;
            const s = daten.sicht;
            const knopf = (wert, text) => `<button type="button" data-act="sicht" data-wert="${wert}" class="${(s || '') === wert ? 'aktiv' : ''}">${text}</button>`;
            const konisch = plan.kette.conical;
            const zeilen = bg.liste.map((b) => `<tr>
                <td>${b.linie}</td>
                <td>${konisch ? `${fmt(b.abA, 0)} / ${fmt(b.abAhinten, 0)}` : fmt(b.abA, 0)}</td>
                <td>${konisch ? `${fmt(b.abB, 0)} / ${fmt(b.abBhinten, 0)}` : fmt(b.abB, 0)}</td>
                <td><b>${fmt(b.bank)}°</b>${b.umschlag ? ' U' : ''}</td>
                <td>${fmt(b.innen)}°</td>
                ${s ? `<td class="bf-links">${(b.turn > 0 ? 'L' : 'R') === s ? 'innen' : 'aussen'}</td>` : ''}
            </tr>`).join('');
            return `
            <div class="bf-karte">
                <h3>Profil und Sichtseite</h3>
                ${profilSvg(plan, s, { klasse: 'bf-svg bf-profil' })}
                <div class="bf-segment">${knopf('', 'Keine')}${knopf('L', 'Seite I')}${knopf('R', 'Seite II')}</div>
                <p class="bf-hinweis">Die Sichtseite wird orange gezeigt, auch im Profil-Editor und in jeder Skizze.</p>
            </div>
            <div class="bf-karte">
                <h3>Anreissen</h3>
                ${bg.liste.length ? zuschnittSvg(plan) : ''}
                <div class="bf-tabelle-rahmen"><table class="bf-tabelle">
                    <thead><tr><th>Linie</th><th>ab Kante A${konisch ? '<br>vorne / hinten' : ''}</th><th>ab Kante B${konisch ? '<br>vorne / hinten' : ''}</th><th>Bank</th><th>Innen</th>${s ? '<th class="bf-links">Sicht&shy;seite</th>' : ''}</tr></thead>
                    <tbody>${zeilen}</tbody>
                </table></div>
                <p class="bf-hinweis">Masse in mm, Schenkel wie in der Abwicklung. Bank = Winkel an der Abkantbank (180° − Innenwinkel), ohne Rückfederung. U = Umschlag.</p>
            </div>
            <div class="bf-karte">
                <h3>Abkantbank</h3>
                <p>Grösster Biegewinkel: <b>${esc(fmt(max))}°</b>. Darüber: auf ${esc(fmt(max))}° biegen, dann zudrücken oder nachdrücken.</p>
                <p class="bf-hinweis">Einstellen unter ⚙️ Einstellungen → Allgemein → Winkel. Die Masse der Oberwange fehlen noch. Bis dahin prüft die App nur grob und zeigt Hinweise zum Kontrollieren.</p>
            </div>`;
        }

        function rechtsHtml(max) {
            if (!plan.schritte.length) return '<div class="bf-meldung leer">Das Profil hat keine Biegung.</div>';
            const n = plan.schritte.length;
            const kollisionen = plan.schritte.filter((x) => x.warnungen.some((w) => w.stufe === 'kollision')).length;
            const karten = plan.schritte.map((st, i) => {
                const b = st.biegung;
                const marken = [];
                if (st.wenden) marken.push('<span class="bf-marke wenden">↻ Blech wenden</span>');
                if (st.drehen) marken.push('<span class="bf-marke">⇄ Enden tauschen</span>');
                if (st.lageVonHand) marken.push('<span class="bf-marke hand">Lage von Hand</span>');
                const kol = st.warnungen.some((w) => w.stufe === 'kollision');
                return `<div class="bf-schritt${kol ? ' kollision' : ''}">
                    <div class="bf-schritt-kopf">
                        <span class="bf-nr">${st.nr}</span>
                        <span class="bf-linie">Linie ${b.linie}${b.umschlag ? ' · Umschlag' : ''}</span>
                        <span class="bf-grad">${fmt(Math.min(b.ziel, b.umschlag ? max : b.ziel))}°<small>Bank${b.umschlag ? ', dann zu' : ''}</small></span>
                    </div>
                    ${schrittSvg(plan, st, daten.sicht, { maxWinkel: max })}
                    ${marken.length ? `<div class="bf-marken">${marken.join('')}</div>` : ''}
                    <ol class="bf-anw">${anweisungen(st, daten.sicht, { maxWinkel: max }).map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
                    ${st.warnungen.length ? `<ul class="bf-warn">${st.warnungen.map((w) => `<li class="${w.stufe}">${esc(w.text)}</li>`).join('')}</ul>` : ''}
                    <div class="bf-tasten">
                        <button type="button" data-act="hoch" data-i="${i}" title="Früher biegen" aria-label="Früher biegen"${i === 0 ? ' disabled' : ''}>▲</button>
                        <button type="button" data-act="runter" data-i="${i}" title="Später biegen" aria-label="Später biegen"${i === n - 1 ? ' disabled' : ''}>▼</button>
                        <button type="button" class="bf-lage" data-act="lage" data-i="${i}">⇄ Lage tauschen</button>
                    </div>
                </div>`;
            }).join('');
            const status = plan.vonHand || Object.keys(daten.lage).length ? 'Reihenfolge von Hand angepasst.' : 'Vorschlag der App: Umschläge zuerst, dann von aussen nach innen.';
            return `
            <div class="bf-kopf">
                <span class="bf-status">${esc(status)}</span>
                <button type="button" class="bf-knopf" data-act="vorschlag"${plan.vonHand || Object.keys(daten.lage).length ? '' : ' disabled'}>Vorschlag wiederherstellen</button>
            </div>
            ${kollisionen ? `<div class="bf-meldung warnung">${kollisionen === 1 ? 'Ein Schritt stösst' : `${kollisionen} Schritte stossen`} an die Oberwange. Reihenfolge oder Lage ändern.</div>` : ''}
            <div class="bf-schritte">${karten}</div>`;
        }

        el.addEventListener('click', (e) => {
            const t = e.target.closest('[data-act]');
            if (!t || !plan || plan.fehler) return;
            const act = t.dataset.act;
            const folge = plan.schritte.map((s) => s.biegung.linie);
            const i = Number(t.dataset.i);
            if (act === 'sicht') {
                daten.sicht = t.dataset.wert || null;
            } else if (act === 'hoch' && i > 0) {
                [folge[i - 1], folge[i]] = [folge[i], folge[i - 1]];
                daten.reihenfolge = folge;
            } else if (act === 'runter' && i < folge.length - 1) {
                [folge[i + 1], folge[i]] = [folge[i], folge[i + 1]];
                daten.reihenfolge = folge;
            } else if (act === 'lage') {
                const st = plan.schritte[i];
                daten.lage = { ...daten.lage, [st.biegung.linie]: st.vorne === 'A' ? 'B' : 'A' };
                daten.reihenfolge = folge;
            } else if (act === 'vorschlag') {
                daten.reihenfolge = null;
                daten.lage = {};
            } else return;
            speichern();
            zeigen();
        });

    }
};
