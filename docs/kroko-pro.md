# Kroko Pro: valutazione tecnica

Stato: Kroko Pro 32-L integrato con runtime locale WebSocket su 127.0.0.1 e download modello on demand.

## Runtime

Il repository Kroko kroko-ai/kroko-onnx documenta un build Windows con licenza abilitata (KROKO_LICENSE=ON, build_windows.bat --variant pro). Il build produce server WebSocket Pro, wheel Python Pro e artefatti bin-pro. Richiede anche libssl-3-x64.dll e libcrypto-3-x64.dll, oltre alle DLL del runtime Kroko/ONNX e, secondo la distribuzione, al runtime VC++. Copiare solo le due DLL OpenSSL nel bundle sherpa Community non abilita il supporto Pro.

## Piano minimo

1. Compilare e provare il server Kroko Pro per Windows, e verificare che accetti il modello italiano Streaming 32-L in formato .data.
2. Usare come chiave di attivazione i 64 caratteri alfanumerici forniti da GET FREE KEY, anche se il pannello li chiama Key Prefix. La data di scadenza e' indicata come '-'. Verificare il comportamento direttamente durante la prima esecuzione e rispettare il limite di una sessione.
3. Integrare il server come processo locale su 127.0.0.1, convertendo audio a 16 kHz mono float32 e traducendo i pacchetti JSON partial/final nei messaggi del recognizer esistente. Evitare di modificare la pipeline Community.
4. Scaricare il file Kroko-IT-Pro-32-L-Streaming-001.data on demand in una cache separata; verificare HTTPS, dimensioni e un SHA-256 ufficiale fissato prima della distribuzione.
5. Conservare la chiave solo sul PC utente, possibilmente con Credential Manager/DPAPI; non includerla nei log, negli artefatti o nel repository. L'esempio upstream --key=... espone il segreto nella command line del processo: va verificata una modalita' di passaggio piu' sicura.
6. Solo dopo un test Windows reale, includere nel bundle le DLL della medesima build Pro, controllare i diritti di redistribuzione e aggiungere un smoke test.

## Build sperimentale Windows Pro

Il workflow .github/workflows/kroko-pro-runtime.yml compila il runtime Windows dal commit upstream f572b3b9494bef692142e05f3e1f0120845109b5 con l'opzione Pro, senza segreti. Pubblica solo gli artefatti nativi in una build separata. Il workflow principale include il runtime nel pacchetto portable.

## Stato attuale

Il ramo `main` offre Community 64-L (default), Community 128-L e Pro 32-L. La chiave non e' inclusa nel repository o negli artefatti. Le soglie di fine segmento sono lette da `config/kroko.json` prima dell'avvio.

Riferimenti:
https://github.com/kroko-ai/kroko-onnx
https://docs.kroko.ai/on-premise/
https://download.kroko.ai/models/Kroko-IT-Pro-32-L-Streaming-001.data


## Runtime unificato (dicembre 2026)
Community 64/128 e Pro 32 usano lo stesso runtime Kroko WebSocket su 127.0.0.1 e lo stesso downloader verificato, adattati da DIT.tafono. I file Community rimangono in formato .data, non vengono piu' estratti in quattro componenti ONNX. La chiave viene passata esclusivamente per Pro. I modelli Community precedentemente estratti in models/kroko-it/community-* non vengono cancellati automaticamente; il nuovo loader scarica e conserva il corrispondente .data in models/kroko/. Rimane invariata la gestione della sessione: il server viene avviato all'inizio del riconoscimento e arrestato alla fine.
