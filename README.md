# Note Leora

Appunti locali, privati e offline per Mac (Apple Silicon), con interfaccia in tre colonne: cartelle, elenco appunti e testo.

## Cosa fa

- Cartelle: creare, rinominare, eliminare, spostare appunti.
- Appunti: creare, modificare, salvataggio automatico, fissare in alto, eliminare con “Eliminati di recente” e recupero.
- Testo: titolo, intestazioni, grassetto, corsivo, sottolineato, barrato, elenchi puntati e numerati, liste da spuntare, link, tabelle semplici.
- Immagini: incollare, trascinare, scegliere da file. Restano dopo il riavvio.
- Ricerca istantanea in tutti gli appunti, annulla/ripeti, scorciatoie Mac (Cmd+N, Cmd+F, Cmd+B…), menu in italiano.
- Esportare un appunto in PDF o testo.

## Avvio dal sorgente

```sh
npm ci
npm start
```

## Prove

```sh
npm run test:all
```

`test` (archivio), `test:ui`, `test:kill` e `test:long`. Ogni prova deve arrivare in fondo, stampare il suo “OK” e uscire con codice 1 se non ci arriva.

## Costruzione app Mac

```sh
npm run build:mac
```

Su Mac l’app viene firmata ad hoc con `codesign` e **non** è notarizzata da Apple: al primo avvio macOS la blocca. Aprila da Impostazioni di Sistema → Privacy e sicurezza → “Apri comunque”, o dal Terminale con `xattr -d com.apple.quarantine "Note Leora.app"`.

## Limiti noti

- Appunti molto lunghi sono lenti: 100.000 caratteri circa 0,2 s per tasto, 400.000 alcuni secondi.
- Uccidendo l’app si può perdere l’ultimo secondo.
- L’esportazione PDF può scaricare immagini remote presenti in testo incollato.
- “Elimina per sempre” non cancella i file immagine.
- Se l’archivio è rotto viene conservato ma senza avviso a schermo.

## Licenza

MIT, titolare niosoulmusic.

## English

Local, private, offline notes for Mac (Apple Silicon). Run from source with `npm ci && npm start`, run the tests with `npm run test:all`, build the Mac app with `npm run build:mac` (ad hoc signed, not Apple-notarized).

Known limitations: very long notes are slow to type in; force-killing the app can lose the last second of typing; PDF export may download remote images found in pasted content; permanently deleting a note keeps its image files; a damaged archive is preserved without an on-screen warning.
