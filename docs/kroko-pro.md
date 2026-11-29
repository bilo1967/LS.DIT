# Kroko Pro: valutazione tecnica

Stato: supporto Pro NON ancora abilitato. Il motore Community utilizza sherpa-onnx-go con componenti ONNX estratti dal contenitore .data; un modello Pro non e' intercambiabile con questi componenti.

## Runtime

Il repository Kroko kroko-ai/kroko-onnx documenta un build Windows con licenza abilitata (KROKO_LICENSE=ON, build_windows.bat --variant pro). Il build produce server WebSocket Pro, wheel Python Pro e artefatti bin-pro. Richiede anche libssl-3-x64.dll e libcrypto-3-x64.dll, oltre alle DLL del runtime Kroko/ONNX e, secondo la distribuzione, al runtime VC++. Copiare solo le due DLL OpenSSL nel bundle sherpa Community non abilita il supporto Pro.

## Piano minimo

1. Compilare e provare il server Kroko Pro per Windows, e verificare che accetti il modello italiano Streaming 32-L in formato .data.
2. Verificare le credenziali: il Key Prefix visualizzato nell'account non dimostra di possedere la chiave completa richiesta dal parametro key. Verificare inoltre scadenza e limite di una sessione.
3. Integrare il server come processo locale su 127.0.0.1, convertendo audio a 16 kHz mono float32 e traducendo i pacchetti JSON partial/final nei messaggi del recognizer esistente. Evitare di modificare la pipeline Community.
4. Scaricare il file Kroko-IT-Pro-32-L-Streaming-001.data on demand in una cache separata; verificare HTTPS, dimensioni e un SHA-256 ufficiale fissato prima della distribuzione.
5. Conservare la chiave solo sul PC utente, possibilmente con Credential Manager/DPAPI; non includerla nei log, negli artefatti o nel repository. L'esempio upstream --key=... espone il segreto nella command line del processo: va verificata una modalita' di passaggio piu' sicura.
6. Solo dopo un test Windows reale, includere nel bundle le DLL della medesima build Pro, controllare i diritti di redistribuzione e aggiungere un smoke test.

## Scopo del branch attuale

Selezionabili soltanto i modelli Community 64-L e 128-L. Nessun modello Pro o chiave viene incluso nel repository pubblico. Evitiamo una voce Pro nell'interfaccia fino a quando il runtime non sara' funzionante.

Riferimenti:
https://github.com/kroko-ai/kroko-onnx
https://docs.kroko.ai/on-premise/
https://download.kroko.ai/models/Kroko-IT-Pro-32-L-Streaming-001.data
