/**
 * Profil sperren („Mehr“ → Profil sperren; gesperrt steht die Taste in der Toolbar).
 *
 * Ein fertiges Profil lässt sich sperren, damit es nicht versehentlich
 * geändert wird: Linie, Auswahl/Verschieben, Löschen, Rückgängig/Wiederholen,
 * Masse/Winkel antippen, konisch/steckbar und Vorlagen wirken dann nicht.
 * Zoomen, Ansicht verschieben, PDF, DXF, Speichern und die Stückliste bleiben.
 * Im gesperrten Profil kann man mit dem Stift Stück × Länge aufs Raster
 * schreiben (StiftNotizen).
 *
 * Die Sperre gehört zum Profil (Eintrag im Projekt, Feld "locked" in der
 * Datei). Sie ändert nichts an Geometrie, PDF oder DXF.
 *
 * Gesperrt wird an zwei Stellen: body.profil-gesperrt graut die Knöpfe aus
 * (styles.css), main.js und EventHandler fragen `gesperrt` vor jeder Änderung ab.
 */
import { symbol } from '../ui/Symbole.js';
import { globalEventBus } from '../utils/EventBus.js';

export class ProfilSperre {
    /** onChange(): Sperre von Hand umgeschaltet (Autosave, ungespeichert) */
    constructor({ onChange = () => {} } = {}) {
        this.gesperrt = false;
        this.onChange = onChange;
        this.button = document.getElementById('btn-lock');
        if (this.button) this.button.addEventListener('click', (e) => {
            e.preventDefault();
            this.umschalten();
        });
        this.anzeigen();
    }

    /** Zustand setzen; melden: als Änderung am Dokument zählen */
    setzen(wert, { melden = true } = {}) {
        const neu = wert === true;
        const geaendert = neu !== this.gesperrt;
        this.gesperrt = neu;
        this.anzeigen();
        if (!geaendert) return;
        globalEventBus.emit('sperre:changed', this.gesperrt);
        if (melden) this.onChange();
    }

    umschalten() {
        this.setzen(!this.gesperrt);
    }

    anzeigen() {
        document.body.classList.toggle('profil-gesperrt', this.gesperrt);
        // Häkchen „Konisches Profil“ in der Statusleiste
        const chk = document.getElementById('chk-conical');
        if (chk) chk.disabled = this.gesperrt;
        if (!this.button) return;
        this.button.classList.toggle('gesperrt', this.gesperrt);
        this.button.setAttribute('aria-pressed', String(this.gesperrt));
        this.button.title = this.gesperrt
            ? 'Profil ist gesperrt. Tippen hebt die Sperre auf.'
            : 'Profil sperren: Zeichnung lässt sich nicht mehr ändern, Stück × Länge mit dem Stift aufs Raster schreiben';
        this.button.innerHTML = this.gesperrt
            ? `${symbol('schloss')}<span>Gesperrt</span>`
            : `${symbol('offen')}<span>Sperren</span>`;
    }
}
