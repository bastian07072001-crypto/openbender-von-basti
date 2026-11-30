/**
 * Stiftnotizen: Stück × Länge neben das Profil aufs Raster schreiben.
 *
 * Nur bei gesperrtem Profil (ProfilSperre). Ein Tipp aufs Raster öffnet an
 * dieser Stelle ein Schreibfeld. Auf dem iPad schreibt man mit dem Apple
 * Pencil direkt hinein, iPadOS (Scribble) macht daraus Text, offline. Am PC
 * oder ohne Stift geht die Tastatur. Die App liest daraus Stückzahl und Länge
 * (js/utils/StueckAngabe.js), zeigt sie zur Kontrolle und hängt sie auf
 * Tastendruck an die Stückliste an.
 *
 * Die Notiz bleibt als Text auf dem Raster stehen (grün, sobald übernommen).
 * Sie gehört zum Profil (Feld "notes" in der Datei: [{ x, y, text, added }],
 * x/y in Profil-mm) und kommt nicht ins PDF und nicht ins DXF.
 */
import { parseStueckAngabe, positionText } from '../utils/StueckAngabe.js';
import { Toast } from '../utils/Toast.js';
import { globalEventBus } from '../utils/EventBus.js';

const SCHRIFT_PX = 17;      // Schriftgrösse der Notiz auf dem Raster (Bildschirm-Pixel)
const RAND_PX = 6;

const sauber = (n) => ({
    x: Number.isFinite(+n?.x) ? +n.x : 0,
    y: Number.isFinite(+n?.y) ? +n.y : 0,
    text: String(n?.text ?? '').slice(0, 500),
    added: n?.added === true
});

export class StiftNotizen {
    /**
     * opts: { view, container (#canvas-container), istGesperrt () => bool,
     *         anhaengen(positionen) → ids, entfernen(ids), onChange(), redraw() }
     */
    constructor({ view, container, istGesperrt, anhaengen, entfernen, onChange = () => {}, redraw = () => {} }) {
        this.view = view;
        this.container = container;
        this.istGesperrt = istGesperrt;
        this.anhaengen = anhaengen;
        this.entfernen = entfernen;
        this.onChange = onChange;
        this.redraw = redraw;

        this.notizen = [];
        this.kaesten = [];          // zuletzt gezeichnete Kästen (Profil-mm) für das Antippen
        this.offen = null;          // { notiz | null, x, y } während das Schreibfeld offen ist

        this.baueEditor();
        globalEventBus.on('sperre:changed', (gesperrt) => { if (!gesperrt) this.schliessen(); });
        globalEventBus.on('view:changed', () => this.platzieren());
    }

    // --- Daten ----------------------------------------------------------------

    laden(liste) {
        this.schliessen();
        this.notizen = Array.isArray(liste) ? liste.map(sauber).filter(n => n.text.trim()) : [];
        this.redraw();
    }

    toJSON() {
        return this.notizen.map(n => ({ ...n }));
    }

    // --- Zeichnen (CanvasRenderer, ctx in Profil-mm) ---------------------------

    zeichnen(ctx, info) {
        const s = info.scale || 1;
        this.kaesten = [];
        if (!this.notizen.length) return;
        ctx.save();
        ctx.font = `${SCHRIFT_PX / s}px -apple-system, "Segoe UI", Roboto, sans-serif`;
        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';
        const zeile = (SCHRIFT_PX * 1.3) / s;
        const rand = RAND_PX / s;
        this.notizen.forEach((n, i) => {
            if (this.offen && this.offen.notiz === n) return;   // wird gerade bearbeitet
            const zeilen = n.text.split('\n');
            if (n.added) zeilen[0] = '✓ ' + zeilen[0];
            const breite = Math.max(...zeilen.map(z => ctx.measureText(z).width)) + 2 * rand;
            const hoehe = zeilen.length * zeile + 2 * rand;
            const farbe = n.added ? '#1e8449' : '#c0392b';
            ctx.fillStyle = n.added ? 'rgba(233, 247, 239, 0.92)' : 'rgba(253, 237, 236, 0.92)';
            ctx.strokeStyle = farbe;
            ctx.lineWidth = 1.5 / s;
            ctx.setLineDash(n.added ? [] : [5 / s, 3 / s]);
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(n.x, n.y, breite, hoehe, 4 / s);
            else ctx.rect(n.x, n.y, breite, hoehe);
            ctx.fill();
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = farbe;
            zeilen.forEach((z, k) => ctx.fillText(z, n.x + rand, n.y + rand + k * zeile));
            this.kaesten.push({ i, x: n.x, y: n.y, w: breite, h: hoehe });
        });
        ctx.restore();
    }

    trefferBei(pos) {
        const tol = 6 / (this.view.scale || 1);
        for (let k = this.kaesten.length - 1; k >= 0; k--) {
            const b = this.kaesten[k];
            if (pos.x >= b.x - tol && pos.x <= b.x + b.w + tol && pos.y >= b.y - tol && pos.y <= b.y + b.h + tol) {
                return this.notizen[b.i] || null;
            }
        }
        return null;
    }

    // --- Antippen der Zeichenfläche (EventHandler, nur bei gesperrtem Profil) ---

    /** worldPos in Profil-mm; maus: Eingabe mit der Maus (dann gleich Tastatur-Fokus) */
    tippen(worldPos, { maus = false } = {}) {
        if (this.offen) {           // offenes Feld: Tipp daneben schliesst es nur
            this.schliessen();
            return;
        }
        const notiz = this.trefferBei(worldPos);
        if (notiz) this.oeffnen(notiz, notiz.x, notiz.y, maus);
        else this.oeffnen(null, worldPos.x, worldPos.y, maus);
    }

    // --- Schreibfeld ----------------------------------------------------------

    baueEditor() {
        const el = document.createElement('div');
        el.className = 'stift-notiz hidden';
        el.innerHTML = `
            <div class="sn-kopf">
                <span>Stück × Länge</span>
                <button type="button" class="sn-zu" aria-label="Schliessen">✕</button>
            </div>
            <textarea class="sn-text" rows="2" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
                placeholder="Mit dem Stift schreiben, z.B. 3x2  1x2,50"></textarea>
            <div class="sn-kontrolle" aria-live="polite"></div>
            <div class="sn-tasten">
                <button type="button" class="sn-loeschen">🗑 Notiz löschen</button>
                <button type="button" class="sn-ok">In Stückliste übernehmen</button>
            </div>`;
        (this.container || document.body).appendChild(el);
        this.el = el;
        this.feld = el.querySelector('.sn-text');
        this.kontrolle = el.querySelector('.sn-kontrolle');
        this.btnOk = el.querySelector('.sn-ok');
        this.btnLoeschen = el.querySelector('.sn-loeschen');

        this.feld.addEventListener('input', () => this.pruefen());
        el.querySelector('.sn-zu').addEventListener('click', () => this.schliessen());
        this.btnOk.addEventListener('click', () => this.uebernehmen());
        this.btnLoeschen.addEventListener('click', () => this.loeschen());
        this.feld.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { e.preventDefault(); this.schliessen(); }
            // Enter übernimmt, Umschalt+Enter macht eine neue Zeile
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!this.btnOk.disabled) this.uebernehmen(); }
        });
        // Tasten und Tipps im Feld gehen nicht an die Zeichenfläche oder Tastenkürzel
        ['pointerdown', 'mousedown', 'touchstart', 'wheel'].forEach(t => el.addEventListener(t, (e) => e.stopPropagation(), { passive: true }));
    }

    oeffnen(notiz, x, y, fokus) {
        this.offen = { notiz, x, y };
        this.feld.value = notiz ? notiz.text : '';
        this.btnLoeschen.classList.toggle('hidden', !notiz);
        this.el.classList.remove('hidden');
        this.platzieren();
        this.pruefen();
        this.redraw();
        // Mit dem Stift (Scribble) kein Fokus: sonst schiebt das iPad die Tastatur hoch
        if (fokus) this.feld.focus({ preventScroll: true });
    }

    platzieren() {
        if (!this.offen) return;
        const p = this.view.worldToScreen(this.offen.x, this.offen.y);
        const box = this.container ? this.container.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
        const w = this.el.offsetWidth || 340;
        const h = this.el.offsetHeight || 220;
        const left = Math.max(8, Math.min(p.x, box.width - w - 8));
        const top = Math.max(8, Math.min(p.y, box.height - h - 8));
        this.el.style.left = `${left}px`;
        this.el.style.top = `${top}px`;
    }

    pruefen() {
        const text = this.feld.value;
        const { positionen, rest } = parseStueckAngabe(text);
        const k = this.kontrolle;
        k.textContent = '';
        if (!text.trim()) {
            k.textContent = 'z.B. „3x2 1x2,50“ oder „3 x 2 m, 1 x 2,50 m“. Zahlen über 50 ohne Einheit gelten als mm.';
            k.className = 'sn-kontrolle sn-hinweis';
        } else {
            k.className = 'sn-kontrolle';
            positionen.forEach(p => {
                const z = document.createElement('div');
                z.className = 'sn-pos';
                z.textContent = positionText(p);
                k.appendChild(z);
            });
            if (rest.length) {
                const z = document.createElement('div');
                z.className = 'sn-rest';
                z.textContent = `Nicht erkannt: ${rest.join(' · ')}`;
                k.appendChild(z);
            }
            if (!positionen.length && !rest.length) k.textContent = 'Keine Länge erkannt.';
        }
        const schon = !!(this.offen && this.offen.notiz && this.offen.notiz.added);
        this.btnOk.disabled = positionen.length === 0 || rest.length > 0;
        const n = positionen.length;
        this.btnOk.textContent = n
            ? `${schon ? 'Nochmal übernehmen' : 'In Stückliste übernehmen'} (${n} Pos.)`
            : 'In Stückliste übernehmen';
        if (schon) {
            const z = document.createElement('div');
            z.className = 'sn-hinweis';
            z.textContent = 'Schon in der Stückliste. Nochmal übernehmen hängt die Positionen ein zweites Mal an.';
            k.appendChild(z);
        }
        this.platzieren();
    }

    uebernehmen() {
        if (!this.offen || !this.istGesperrt()) return;
        const text = this.feld.value.trim();
        const { positionen, rest } = parseStueckAngabe(text);
        if (!positionen.length || rest.length) return;

        let notiz = this.offen.notiz;
        if (!notiz) {
            notiz = { x: this.offen.x, y: this.offen.y, text, added: false };
            this.notizen.push(notiz);
        }
        notiz.text = text;
        const warVorher = notiz.added;
        const ids = this.anhaengen(positionen.map(p => ({ quantity: p.quantity, length: p.length })));
        notiz.added = true;
        this.schliessen();
        this.onChange();

        const liste = positionen.map(positionText).join(', ');
        Toast.show(`In die Stückliste übernommen: ${liste}`, 'info', 7000, {
            label: 'Rückgängig',
            onClick: () => {
                this.entfernen(ids);
                notiz.added = warVorher;
                this.onChange();
                this.redraw();
            }
        });
    }

    loeschen() {
        const notiz = this.offen && this.offen.notiz;
        this.schliessen();
        if (!notiz) return;
        const index = this.notizen.indexOf(notiz);
        if (index < 0) return;
        this.notizen.splice(index, 1);
        this.onChange();
        this.redraw();
        Toast.show(notiz.added ? 'Notiz gelöscht. Die Positionen bleiben in der Stückliste.' : 'Notiz gelöscht.', 'info', 6000, {
            label: 'Rückgängig',
            onClick: () => {
                this.notizen.splice(Math.min(index, this.notizen.length), 0, notiz);
                this.onChange();
                this.redraw();
            }
        });
    }

    schliessen() {
        if (!this.offen) return;
        this.offen = null;
        if (this.el) {
            this.el.classList.add('hidden');
            if (document.activeElement === this.feld) this.feld.blur();
        }
        this.redraw();
    }

    get istOffen() { return !!this.offen; }
}
