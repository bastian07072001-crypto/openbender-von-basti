/**
 * Winkelanzeige im Editor, im PDF und in der 3D-Vorschau.
 *
 * Intern rechnet OpenBender immer mit dem Innenwinkel zwischen den beiden
 * Schenkeln (0..180°, 90° = rechtwinklig). Angezeigt und eingegeben wird
 * wahlweise:
 *  - 'biege': Biegewinkel wie an der Abkantbank = 180° − Innenwinkel
 *             (0° = gerade, 90° = rechtwinklig, 141° = spitzer Winkel von 39°)
 *  - 'innen': Innenwinkel zwischen den Schenkeln (bisherige Anzeige)
 *
 * maxBend: grösster Biegewinkel der Abkantbank. Kantungen darüber gehen nur
 * mit Vorbiegen und Zudrücken und werden in der Anzeige markiert
 * (0 = kein Hinweis). Gilt in beiden Anzeigearten.
 *
 * Nur Anzeige und Eingabe: Geometrie, gespeicherte Profile, DXF und
 * Abwicklung bleiben unverändert.
 */
const STORAGE_KEY = 'openbender.winkel';
export const ANGLE_MODE_EVENT = 'openbender:winkelanzeige';
const DEFAULTS = { mode: 'biege', maxBend: 130 };

let current = null;

function load() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}; } catch (e) { saved = {}; }
    const mode = saved.mode === 'innen' ? 'innen' : 'biege';
    const max = Number(saved.maxBend);
    const maxBend = Number.isFinite(max) && max >= 0 && max < 180 ? max : DEFAULTS.maxBend;
    return { mode, maxBend };
}

export const AngleMode = {
    get() {
        if (!current) current = load();
        return { ...current };
    },

    set(changes) {
        const next = { ...this.get(), ...changes };
        if (next.mode !== 'innen') next.mode = 'biege';
        const max = Number(next.maxBend);
        next.maxBend = Number.isFinite(max) && max >= 0 && max < 180 ? max : DEFAULTS.maxBend;
        current = next;
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch (e) { /* nur Komfort */ }
        if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent(ANGLE_MODE_EVENT, { detail: { ...next } }));
    },

    isBend() {
        return this.get().mode === 'biege';
    },

    /** Angezeigter Wert aus dem Innenwinkel (Grad) */
    display(inner) {
        return this.isBend() ? 180 - inner : inner;
    },

    /** Innenwinkel aus einem eingegebenen Wert (Grad) */
    toInner(value) {
        return this.isBend() ? 180 - value : value;
    },

    /** Biegewinkel über dem Maximum der Abkantbank? (Innenwinkel in Grad) */
    overMax(inner) {
        const { maxBend } = this.get();
        return maxBend > 0 && Math.round(180 - inner) > maxBend;
    },

    /** Schlüssel für Zwischenspeicher, die von der Anzeige abhängen */
    key() {
        const s = this.get();
        return `${s.mode}:${s.maxBend}`;
    }
};
