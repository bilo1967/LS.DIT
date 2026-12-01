# Verifica di LS.DIT

## Test automatici e build

La piattaforma di riferimento è Windows x64 con WebView2. Per compilare servono Go 1.26 e Wails 3.1.0; i test JavaScript richiedono Node.js (la CI usa Node 22).

Dalla root del repository, in PowerShell:

```powershell
gofmt -w (git ls-files '*.go')
go mod tidy
go mod verify
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
& "$(go env GOPATH)\bin\wails3.exe" generate bindings -names
node --test
go test ./...
go vet ./...
go install github.com/tc-hib/go-winres@v0.3.3
& "$(go env GOPATH)\bin\go-winres.exe" make --arch amd64
New-Item -ItemType Directory -Force dist | Out-Null
go build -tags production -trimpath -ldflags="-s -w -H=windowsgui" -o dist/LS.DIT.exe .
```

La CI controlla anche che formattazione e file delle dipendenze siano aggiornati, esegue il race detector su `internal/kroko` e `internal/portable`, e verifica versione, compagnia e copyright nell’eseguibile prodotto.

La generazione delle risorse usa `winres/winres.json` e le icone nelle diverse risoluzioni presenti in `winres/`. Per eseguire il riconoscimento occorre anche il runtime nella cartella `dist/kroko-pro/`: il [workflow Windows](.github/workflows/windows-prototype.yml) ne gestisce download, verifica SHA-256 e inclusione nel pacchetto. Scaricare l'artefatto **LS.DIT-Windows-amd64** da una sua esecuzione riuscita è il percorso completo per ottenere la distribuzione portatile.

| Area | Verifica automatica |
| --- | --- |
| `internal/desktop/` | Configurazione, comandi vocali e diagnostica |
| `internal/kroko/` | Configurazione del motore, modelli, downloader e protocollo audio |
| `internal/portable/` | Percorsi portatili e lettura/scrittura dei file |
| `tests/` | Assemblaggio sottotitoli, log, ciclo del riconoscitore, comandi vocali e proiezione |

I test senza dispositivi non dimostrano il funzionamento di microfoni, WebView2, runtime nativo e reti reali. Lo smoke test Kroko è facoltativo e usa un pacchetto portatile preparato:

```powershell
$env:LSDIT_KROKO_SMOKE = 'C:\percorso\LS.DIT'
go test ./internal/kroko -run TestCommunityRuntime -v
Remove-Item Env:LSDIT_KROKO_SMOKE
```

Richiede Windows, il runtime e il modello Community; può scaricare il modello se assente. Controlla l'avvio senza chiave e lo scambio audio/terminazione, senza verificare la qualità della trascrizione parlata.

## Sessione su due postazioni

Usare due PC oppure due cartelle distinte sullo stesso PC, così configurazioni e diagnostica restano separate. Sullo stesso PC utilizzare cuffie per evitare feedback.

1. Estrarre il pacchetto e avviare le due istanze. Scegliere **Interprete** e **Sala**.
2. Nel Setup dell'Interprete selezionare cuffie e microfono; nella Sala scegliere l'ingresso audio.
3. Ripetere il collegamento prima in modalità integrata, poi esterna. Il PIN deve collegare la Sala all'Interprete corretto.
4. Verificare la chat in entrambe le direzioni e l'audio **Sala → Interprete** contemporaneamente ai sottotitoli o al video **Interprete → Sala**.
5. Cambiare cuffie e ingresso della Sala durante la sessione; verificare la continuità del collegamento.
6. Disconnettere prima un lato e poi l'altro, ripetendo il collegamento con un nuovo PIN. Chat, audio e proiezione devono ripartire.
7. Provare PIN inesistente, permesso microfono negato, annullamento della scelta finestra e dispositivo scollegato: l'errore deve essere comprensibile e consentire un nuovo tentativo.

Ripetere su reti differenti e, dove necessario, con TURN. Il PIN è un identificatore di abbinamento: queste prove non costituiscono una verifica dell'autenticazione.

## Riconoscimento integrato e log

1. Senza chiave Pro, provare Community 64-L e 128-L. Al primo avvio verificare download, messaggio di disponibilità e attivazione del microfono; al successivo, il modello deve essere riutilizzato dalla cache.
2. Se si dispone di una chiave Pro valida, ripetere con Pro 32-L. Una chiave mancante o non valida deve produrre un errore comprensibile.
3. Pronunciare alcune frasi, poi comandi vocali, inclusi `punto fermo`, `a capo`, `virgolette apri` e `virgolette chiudi`. Provare un comando diviso da una breve pausa: la Sala deve ricevere anche la correzione del testo già mostrato.
4. Controllare che il registro mostri solo il segmento aggiunto o la correzione interessata, senza ristampare l'intera trascrizione. Il provvisorio deve aggiornare una sola riga e sparire alla finalizzazione.
5. Interrompere e riprendere il riconoscimento, poi cambiare microfono. Non devono comparire risultati o errori appartenenti a uno stream già chiuso.
6. Durante **Sospendi invio**, pronunciare una frase; dopo **Riprendi invio**, pronunciarne un'altra. La frase sospesa deve restare esclusa dai sottotitoli della Sala.
7. Premere **Pulisci sottotitoli**: il testo della Sala deve svuotarsi; quello successivo deve apparire senza riaprire la sessione.
8. Provare **Copia** e **Pulisci** del registro. Con `logs/` e `debug/` assenti non devono essere creati file di log. Con le cartelle presenti controllare i file descritti in [configuration.md](docs/configuration.md).

Per i problemi di trascrizione confrontare i segmenti grezzi in `debug/kroko-final-segments.txt` con gli eventi `asr-final` e `outgoing` del JSONL. Gli snapshot `outgoing` sono cumulativi per protocollo: la loro dimensione non indica una duplicazione nel registro visibile.

## Proiezione

| Prova | Risultato atteso |
| --- | --- |
| Minimizzare la finestra principale | Proiezione utilizzabile e collegamento attivo |
| Mostra/Nascondi e X della proiezione | Stessa finestra riutilizzata, testo/video e selezione conservati |
| Chiudere l'applicazione principale | Chiusura anche della proiezione e arresto delle acquisizioni |
| Testo, comandi di a capo e cambio dimensione carattere | Formattazione conservata e ultime righe visibili |
| Tema chiaro/scuro e trasparenza 0/50/100% | Sfondo testuale aggiornato; proiezione video invariata |
| Nascondere la barra titolo e trascinare la maniglia | Finestra spostabile e ridimensionabile |
| Sottotitoli in primo piano | Livello della finestra coerente con la selezione |
| Riavviare l'app dopo spostamento/ridimensionamento | Geometria e preferenze salvate ripristinate |

In modalità esterna, verificare leggibilità, bande nere e ridimensionamento. Provare **Crop** trascinando in entrambe le direzioni, conferma con **OK/Invio**, annullamento con **Cancel/Esc** e **Restore**. Il ritaglio deve seguire l'immagine anche dopo il ridimensionamento; una nuova sessione deve ripartire dall'immagine intera. Provare **Cambia condivisione** e **Interrompi** senza perdere chat e audio.

## Segnalazione di un problema

Indicare numero build, versione di Windows, ruolo, modalità, modello, sequenza riproducibile e comportamento atteso. Aggiungere il registro copiato e, se utili, i file diagnostici dopo aver rimosso informazioni riservate. Non allegare chiavi Pro o credenziali TURN.
