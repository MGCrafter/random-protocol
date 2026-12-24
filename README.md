# Valorant_Bronze_Braverey

Arbeitsordner für **random-protocol.eu**.

| Ordner | Inhalt |
|---|---|
| `random-protocol/` | Das Projekt. Hier wird entwickelt und deployt. |
| `design/embeds/` | Original-Embeds (og.png, og-de.png), unoptimiert, 1200×630. |
| `design/favicons/` | Favicon-Paket von Claude Design als Zip. |
| `design/handoff/` | Design-Handoff vom 16.08. (.dc.html + README). |
| `screenshots/` | Screenshots zur Dokumentation, z. B. Search Console. |
| `archiv/` | Alte Stände. |

## Hinweise

- Die Embeds in `design/embeds/` sind die **Originale** (je 472 KB). Im Projekt
  liegen unter `random-protocol/public/` auf 256 Farben reduzierte Fassungen
  (je 140 KB), damit WhatsApp die Link-Vorschau überhaupt anzeigt.
- `archiv/Valorant Random Agent Builder.zip` ist ein byteidentisches Duplikat
  von `design/handoff/` und kann gelöscht werden.
- Deploy-Tarballs entstehen mit `random-protocol/scripts/make_tarball.sh` und
  landen in `random-protocol/TMP for Caprover Tarballs/<Datum>/<Uhrzeit>/`.
