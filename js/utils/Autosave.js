/**
 * Automatisches Zwischenspeichern im Browser (localStorage), damit nach einem
 * Neuladen oder Absturz der letzte Stand wieder da ist. Gilt nur für diesen
 * Browser auf diesem Gerät – ersetzt nicht das Speichern als JSON-Datei.
 *
 * Gespeichert wird dasselbe Format wie die JSON-Datei (ProjectStore.toFile).
 * localStorage kann fehlen oder gesperrt sein (privates Fenster, volle
 * Quote) – dann wird still ohne Autosave weitergearbeitet.
 */
const STORAGE_KEY = 'openbender.autosave';

export class Autosave {
    // onSaved(data): zusätzlich speichern (offene Baustelle), liefert evtl. ein Promise
    constructor(getData, delayMs = 500, onSaved = null) {
        this.getData = getData;
        this.delayMs = delayMs;
        this.onSaved = onSaved;
        this.timer = null;
    }

    // Mehrere Änderungen kurz hintereinander (z.B. Punkt ziehen) werden zu
    // einem Schreibvorgang zusammengefasst.
    schedule() {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.saveNow(), this.delayMs);
    }

    saveNow() {
        clearTimeout(this.timer);
        this.timer = null;
        const data = this.getData();
        Autosave.write(data);
        return this.onSaved ? Promise.resolve(this.onSaved(data)) : Promise.resolve();
    }

    // Nur den Browser-Zwischenstand schreiben (z.B. nach dem Öffnen einer Baustelle)
    static write(data) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch (e) {
            // Kein Speicher verfügbar – Autosave ist nur eine Komfortfunktion
        }
    }

    static load() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }
}
