#!/usr/bin/env python3
"""Wandelt die BLS-4.0-Excel-Datei in eine kompakte JSON-Datei für die App um.

Aufruf:
    python3 tools/convert_bls.py BLS_4_0_Daten_2025_DE.xlsx data/bls.json

Ausgabe-Format (pro Lebensmittel eine Zeile, Werte pro 100 g):
    {"source": ..., "fields": [...], "items": [[code, name, kcal, protein, carbs, fat, sat_fat, fiber, sugar, salt], ...]}

Datenquelle: Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS),
Version 4.0 — Deutsche Nährstoffdatenbank. Lizenz CC BY 4.0. Für die App auf
wenige Nährwerte reduziert und gerundet.
"""
import json
import sys

import openpyxl

# Nährstoff-Codes aus der BLS-Dokumentation -> Feldname in der App
NUTRIENTS = [
    ("ENERCC", "kcal"),
    ("PROT625", "protein"),
    ("CHO", "carbs"),
    ("FAT", "fat"),
    ("FASAT", "sat_fat"),
    ("FIBT", "fiber"),
    ("SUGAR", "sugar"),
    ("NACL", "salt"),
]
FIELDS = ["code", "name"] + [name for _, name in NUTRIENTS]


def to_number(value):
    """Zahl aus Zelle lesen; Text mit Komma, leere Zellen und Platzhalter abfangen."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(",", ".")
    if text in ("", "-", "n.a.", "k.A."):
        return None
    if text.upper() == "TR":  # Spuren: vorhanden, aber vernachlässigbar
        return 0.0
    if text.startswith("<"):  # z. B. "<0,1" = Spuren
        return 0.0
    try:
        return float(text)
    except ValueError:
        return None


OPTIONAL = {"FASAT", "FIBT", "SUGAR", "NACL"}


def find_column(headers, code):
    """Wertspalte eines Nährstoffs finden: Header beginnt mit 'CODE ' und ist
    weder die Datenherkunfts- noch die Referenzspalte."""
    for idx, header in enumerate(headers):
        if header is None:
            continue
        h = str(header).strip()
        if h.split(" ", 1)[0] != code:
            continue
        if "Datenherkunft" in h or "Referenz" in h:
            continue
        return idx
    if code in OPTIONAL:
        print(f"Hinweis: Spalte {code} nicht gefunden, Feld bleibt leer.")
        return None
    raise SystemExit(f"Spalte für {code} nicht gefunden. Vorhandene Header prüfen.")


def find_named(headers, *names):
    for idx, header in enumerate(headers):
        if header is not None and str(header).strip() in names:
            return idx
    raise SystemExit(f"Spalte {names} nicht gefunden.")


def main(src, dst):
    wb = openpyxl.load_workbook(src, read_only=True, data_only=True)
    ws = wb.worksheets[0]
    rows = ws.iter_rows(values_only=True)
    headers = list(next(rows))

    col_code = find_named(headers, "BLS Code", "BLS-Code")
    col_name = find_named(headers, "Lebensmittelbezeichnung")
    nutrient_cols = [(name, find_column(headers, code)) for code, name in NUTRIENTS]

    items, skipped = [], 0
    for row in rows:
        code = row[col_code]
        name = row[col_name]
        if not code or not name:
            continue
        values = {name_: (to_number(row[idx]) if idx is not None else None)
                  for name_, idx in nutrient_cols}
        if values["kcal"] is None:
            skipped += 1
            continue
        item = [str(code).strip(), str(name).strip()]
        for _, field in NUTRIENTS:
            v = values[field]
            if v is None:
                item.append(None)
            else:
                item.append(round(v, 2 if field == "salt" else 1))
        items.append(item)

    items.sort(key=lambda it: it[1].lower())
    out = {
        "source": "Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), "
                  "Version 4.0 — Deutsche Nährstoffdatenbank. CC BY 4.0. "
                  "Auf ausgewählte Nährwerte reduziert und gerundet.",
        "license": "https://creativecommons.org/licenses/by/4.0/deed.de",
        "fields": FIELDS,
        "items": items,
    }
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(items)} Lebensmittel geschrieben, {skipped} ohne kcal übersprungen -> {dst}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
