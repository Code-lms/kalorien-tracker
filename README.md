# FAT BELLY

Kalorien-Tracker für zwei Personen. Web-App (PWA) auf GitHub Pages, Daten in Supabase.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `index.html`, `css/`, `js/` | die App |
| `js/config.js` | Supabase-URL und Publishable key |
| `data/bls.json` | Nährwerte aus dem Bundeslebensmittelschlüssel |
| `sw.js` | Offline-Cache. Bei jeder neuen Version `CACHE` hochzählen |
| `supabase/schema.sql` | Datenbank-Schema und Zugriffsregeln |
| `tools/convert_bls.py` | erzeugt `data/bls.json` aus der BLS-Excel-Datei |

## Datenquelle

Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 – Deutsche Nährstoffdatenbank.
Lizenz: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de).
Für diese App auf ausgewählte Nährwerte (kcal, Protein, Kohlenhydrate, Zucker, Fett, gesättigte Fettsäuren, Ballaststoffe, Salz) reduziert und gerundet.
