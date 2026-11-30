/**
 * Masse freihand schreiben (Taste ✍️ Masse, nach „Übernehmen“ einer Skizze
 * von selbst an).
 *
 * Über jedem Längen- und Winkelmass der Zeichnung liegt eine unsichtbare
 * Schreibzone (ein durchsichtiges Textfeld). Auf dem iPad schreibt man mit
 * dem Apple Pencil einfach über die Zahl; iPadOS (Scribble) macht daraus
 * Text, offline. Ohne Stift tippt man die Zone an und gibt die Zahl ein.
 * Kurz nach dem Schreiben übernimmt die App den Wert:
 *  - Länge: Schenkel wird so lang, alles dahinter rückt mit (Winkel bleiben),
 *    wie beim Antippen des Masses (LabelEditController.applyLength).
 *  - Winkel: wie angezeigt (Biegewinkel oder Innenwinkel, AngleMode).
 *
 * Offene Längen: Ein Profil aus der Skizze hat noch keine echten Masse.
 * Solche Schenkel tragen seg.massOffen = true (gespeichert mit dem Profil,
 * Teil von Rückgängig). Sie zeigen ein oranges „?“ statt der Zahl; PDF und
 * DXF bleiben gesperrt, bis alle eingetragen sind (main.js). Eintragen
 * hier oder über das Antippen des Masses macht den Schenkel fertig.
 */
import { globalEventBus } from '../utils/EventBus.js';
import { AngleMode } from '../utils/AngleMode.js';
import { Geometry } from '../utils/Geometry.js';
import { Toast } from '../utils/Toast.js';

const WARTEN_MS = 1100;          // so lange nach dem letzten Strich, dann übernehmen
const ZONE_MIN_B = 120, ZONE_MIN_H = 60;   // Mindestgrösse einer Zone (px)
const ZONE_MAX_B = 180, ZONE_MAX_H = 80;

export const SCHENKEL_NAMEN = 'abcdefghijklmnopqrstuvwxyz';
export const schenkelName = (i) => SCHENKEL_NAMEN[i % SCHENKEL_NAMEN.length] + (i >= SCHENKEL_NAMEN.length ? Math.floor(i / SCHENKEL_NAMEN.length) + 1 : '');

/** offene Längen eines Profils (Datenobjekt mit segments): Liste der Schenkel-Indizes */
export function offeneLaengen(profilDaten) {
    const segs = (profilDaten && profilDaten.segments) || [];
    return segs.map((s, i) => (s && s.massOffen ? i : -1)).filter(i => i >= 0);
}

/**
 * Handschrift-Text (Scribble) zu einer Zahl. Verbessert typische
 * Verwechslungen (O → 0, l/I/| → 1, S → 5), erlaubt Komma, „mm“ und „°“.
 * Ergebnis: Zahl oder null.
 */
export function zahlLesen(text) {
    let t = String(text || '').trim().toLowerCase();
    if (!t) return null;
    t = t.replace(/mm$|°$|grad$/g, '').trim();
    t = t.replace(/[o]/g, '0').replace(/[il|!]/g, '1').replace(/s/g, '5').replace(/\s+/g, '');
    t = t.replace(',', '.');
    if (!/^\d+(\.\d+)?$|^\.\d+$/.test(t)) return null;
    const v = parseFloat(t);
    return Number.isFinite(v) ? v : null;
}

export class MassZonen {
    /**
     * opts: { profile, view, canvas, container, button, renderer (lastLabels),
     *         labelEdit (applyAngle), darf () → bool, einpassen () (ganzes Profil zeigen) }
     */
    constructor({ profile, view, canvas, container, button, renderer, labelEdit, darf, einpassen = () => {} }) {
        this.einpassen = einpassen;
        this.profile = profile;
        this.view = view;
        this.canvas = canvas;
        this.container = container;
        this.button = button;
        this.renderer = renderer;
        this.labelEdit = labelEdit;
        this.darf = darf;

        this.aktiv = false;
        this.zonen = new Map();      // key → { el, label, timer }
        this.geplant = false;

        const ebene = document.createElement('div');
        ebene.className = 'mass-zonen hidden';
        this.container.appendChild(ebene);
        this.ebene = ebene;

        if (this.button) this.button.addEventListener('click', (e) => {
            e.preventDefault();
            this.setzen(!this.aktiv);
        });
        globalEventBus.on('sperre:changed', () => this.planen());
        globalEventBus.on('tab:changed', () => this.planen());
    }

    /** an/aus; leise: ohne Hinweis (nach Übernehmen einer Skizze kommt ein eigener) */
    setzen(an, { leise = false } = {}) {
        if (an && !this.darf()) {
            Toast.show('Das Profil ist gesperrt. Zum Ändern der Masse zuerst 🔒 Gesperrt antippen.', 'info', 3500);
            return;
        }
        this.aktiv = !!an;
        if (this.button) {
            this.button.classList.toggle('active', this.aktiv);
            this.button.setAttribute('aria-pressed', this.aktiv ? 'true' : 'false');
        }
        if (this.aktiv && !leise) Toast.show('Masse schreiben: mit dem Stift einfach über die Zahl (oder das orange ?) schreiben. Ohne Stift die Zahl antippen.', 'info', 6000);
        this.planen();
    }

    // --- Darstellung (aus dem Overlay des Renderers, ctx in Profil-mm) --------

    /** Orange „?“ über offenen Längen, danach die Zonen nachführen */
    zeichnen(ctx, info) {
        const offen = offeneLaengen(this.profile);
        if (offen.length && info.side !== 'back') {
            const s = info.scale || 1;
            const labels = this.renderer.lastLabels || [];
            ctx.save();
            ctx.font = `bold ${15 / s}px -apple-system, "Segoe UI", Roboto, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            offen.forEach(i => {
                const l = labels.find(x => x.type === 'length' && x.segmentIndex === i);
                if (!l) return;
                const rand = 3 / s;
                const text = `${schenkelName(i)} ?`;
                const b = Math.max(l.width, ctx.measureText(text).width) + 2 * rand;
                const h = Math.max(l.height, 18 / s) + 2 * rand;
                const cx = l.x, cy = l.y;     // Label-Position ist die Mitte des Textes
                ctx.fillStyle = '#fdebd0';
                ctx.strokeStyle = '#e67e22';
                ctx.lineWidth = 1.5 / s;
                ctx.beginPath();
                if (ctx.roundRect) ctx.roundRect(cx - b / 2, cy - h / 2, b, h, 4 / s);
                else ctx.rect(cx - b / 2, cy - h / 2, b, h);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = '#d35400';
                ctx.fillText(text, cx, cy);
            });
            ctx.restore();
        }
        this.planen();
    }

    planen() {
        if (this.geplant) return;
        this.geplant = true;
        requestAnimationFrame(() => {
            this.geplant = false;
            this.zonenSetzen();
        });
    }

    zonenSetzen() {
        const sichtbar = this.aktiv && this.darf() && !this.profile.isEditingBack();
        this.ebene.classList.toggle('hidden', !sichtbar);
        if (!sichtbar) {
            this.zonen.forEach((z, key) => this.entfernen(key));
            return;
        }
        const labels = (this.renderer.lastLabels || []).filter(l => l.type === 'length' || l.type === 'angle');
        const s = this.view.scale;
        const breite = this.container.clientWidth, hoehe = this.container.clientHeight;
        const benutzt = new Set();
        labels.forEach(l => {
            const key = l.type === 'length' ? `l${l.segmentIndex}` : `w${l.vertexIndex}`;
            benutzt.add(key);
            let z = this.zonen.get(key);
            if (!z) z = this.neueZone(key, l.type);
            z.label = l;
            // Während geschrieben wird, bleibt die Zone, wo sie ist
            if (z.el.value) return;
            const mitte = this.view.worldToScreen(l.x, l.y);      // Mitte des Textes
            const b = Math.min(ZONE_MAX_B, Math.max(ZONE_MIN_B, l.width * s + 40));
            const h = Math.min(ZONE_MAX_H, Math.max(ZONE_MIN_H, l.height * s + 28));
            const links = Math.max(0, Math.min(breite - b, mitte.x - b / 2));
            const oben = Math.max(0, Math.min(hoehe - h, mitte.y - h / 2));
            z.el.style.left = `${links}px`;
            z.el.style.top = `${oben}px`;
            z.el.style.width = `${b}px`;
            z.el.style.height = `${h}px`;
            z.el.classList.toggle('offen', l.type === 'length' && !!(this.profile.segments[l.segmentIndex] || {}).massOffen);
        });
        [...this.zonen.keys()].filter(k => !benutzt.has(k)).forEach(k => this.entfernen(k));
    }

    neueZone(key, typ) {
        const el = document.createElement('input');
        el.type = 'text';
        el.className = `mass-zone mass-zone-${typ === 'length' ? 'laenge' : 'winkel'}`;
        el.setAttribute('inputmode', 'decimal');
        el.setAttribute('autocomplete', 'off');
        el.setAttribute('autocorrect', 'off');
        el.setAttribute('autocapitalize', 'off');
        el.spellcheck = false;
        el.setAttribute('aria-label', typ === 'length' ? 'Länge schreiben' : 'Winkel schreiben');
        el.dataset.key = key;
        const z = { el, label: null, timer: null, key };
        el.addEventListener('input', () => {
            clearTimeout(z.timer);
            el.classList.toggle('schreibt', !!el.value);
            if (el.value) z.timer = setTimeout(() => this.anwenden(z), WARTEN_MS);
        });
        el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); this.anwenden(z); el.blur(); }
            if (e.key === 'Escape') { e.preventDefault(); el.value = ''; el.classList.remove('schreibt'); el.blur(); }
        });
        el.addEventListener('blur', () => { if (el.value) this.anwenden(z); });
        // Eingaben in der Zone gehen nicht an die Zeichenfläche
        ['pointerdown', 'mousedown', 'touchstart', 'wheel'].forEach(t => el.addEventListener(t, (e) => e.stopPropagation(), { passive: true }));
        this.ebene.appendChild(el);
        this.zonen.set(key, z);
        return z;
    }

    entfernen(key) {
        const z = this.zonen.get(key);
        if (!z) return;
        clearTimeout(z.timer);
        z.el.remove();
        this.zonen.delete(key);
    }

    anwenden(z) {
        clearTimeout(z.timer);
        const text = z.el.value;
        if (!text.trim()) return;
        z.el.value = '';
        z.el.classList.remove('schreibt');
        const l = z.label;
        if (!l || !this.darf()) return;
        const v = zahlLesen(text);
        if (v === null) {
            Toast.show(`„${text}“ ist keine Zahl. Bitte nochmal schreiben.`, 'warning', 4000);
            return;
        }
        const wert = Math.round(v);
        const vorher = this.profile.merken();
        let einheit;
        if (l.type === 'length') {
            einheit = ' mm';
            if (wert < 1) {
                Toast.show('Länge muss mindestens 1 mm betragen.', 'warning', 4000);
                return;
            }
            if (!this.laengeSetzen(l.segmentIndex, wert)) return;
        } else {
            einheit = '°';
            if (wert <= 0 || wert >= 180) {
                Toast.show('Winkel muss grösser als 0° und kleiner als 180° sein.', 'warning', 4000);
                return;
            }
            this.labelEdit.applyAngle(l, AngleMode.toInner(wert));
        }
        this.profile.reclassifySegments();
        if (this.profile.neueKreuzung(vorher)) {
            this.profile.zurueckholen(vorher);
            Toast.show(`Mit ${wert}${einheit} würden sich Linien kreuzen. Nicht übernommen.`, 'warning', 5000);
            globalEventBus.emit('profile:updated');
            return;
        }
        globalEventBus.emit('profile:updated');
        // Mit echten Massen wird das Profil oft viel grösser als die Skizze
        if (!this.ganzSichtbar()) this.einpassen();
        const rest = offeneLaengen(this.profile).length;
        if (l.type === 'length' && rest === 0 && offeneLaengenVorher(vorher)) {
            Toast.show('Alle Längen eingetragen. PDF und DXF gehen wieder.', 'info', 4000);
        }
    }

    ganzSichtbar(rand = 24) {
        const b = this.container.clientWidth, h = this.container.clientHeight;
        return this.profile.points.every(pt => {
            const q = this.view.worldToScreen(pt.x, pt.y);
            return q.x >= rand && q.y >= rand && q.x <= b - rand && q.y <= h - rand;
        });
    }

    // Wie LabelEditController.applyLength, aber eine bestehende Längensperre bleibt
    laengeSetzen(segIndex, wert) {
        const seg = this.profile.segments[segIndex];
        if (!seg) return false;
        const p1 = this.profile.points[seg.startIndex];
        const p2 = this.profile.points[seg.endIndex];
        if (!p1 || !p2) return false;
        const neu = Geometry.pointAtLength(p1, p2, wert);
        const dx = neu.x - p2.x, dy = neu.y - p2.y;
        Geometry.collectDownstreamPoints(this.profile, seg.endIndex, seg.startIndex).forEach(idx => {
            const pt = this.profile.points[idx];
            pt.x += dx;
            pt.y += dy;
        });
        if (seg.lengthLocked) seg.lockedLength = wert;
        delete seg.massOffen;
        return true;
    }
}

function offeneLaengenVorher(stand) {
    try { return offeneLaengen(JSON.parse(stand)).length > 0; } catch (e) { return false; }
}
