LS.DIT - Sottotitolazione attiva
=================================

LS.DIT consente di trasmettere sottotitoli e comunicare fra due computer
attraverso la rete. I due ruoli sono "Interprete" e "Sala".

AVVIO RAPIDO
------------

1. Estrarre tutti i file dell'archivio in una cartella scrivibile.
   Non separare LS.DIT.exe dalle DLL; i modelli si scaricano al primo utilizzo.
2. Avviare LS.DIT.exe su entrambi i computer.
3. Selezionare il ruolo Interprete oppure Sala.
4. Sul computer Interprete scegliere una delle due modalita':
   - Riconoscimento vocale integrato: genera sottotitoli dal microfono
     con il modello italiano Kroko, in locale.
   - Riconoscimento vocale esterno: condivide una finestra di un'altra
     applicazione (per esempio, un programma di sottotitolazione).
5. Comunicare alla Sala il PIN a sei cifre visualizzato dall'Interprete.
6. In Sala inserire il PIN e premere Connettiti.

La Sala trasmette l'audio all'Interprete, che puo' ascoltarlo in cuffia.
Con il riconoscimento integrato, la Sala riceve il testo definitivo.
Con il riconoscimento esterno, riceve l'immagine della finestra condivisa.

FUNZIONI PRINCIPALI
-------------------

- Riconoscimento vocale in italiano con Kroko, senza inviare l'audio
  del microfono a servizi di trascrizione remoti.
- Visualizzazione locale dei risultati provvisori; proiezione del testo
  consolidato nella Sala.
- Comandi vocali personalizzabili per punteggiatura, maiuscole e a capo.
- "Pulisci sottotitoli" svuota la finestra dei sottotitoli in Sala
  e riparte con un nuovo testo, senza interrompere il riconoscimento.
- "Sospendi invio" interrompe solo la trasmissione dei sottotitoli,
  lasciando attivo il microfono e il riconoscimento. "Riprendi invio"
  torna a trasmettere i segmenti successivi: quelli pronunciati durante
  la sospensione non vengono inviati successivamente.
- Scelta del microfono dell'Interprete e delle cuffie in Setup.
- Scelta del microfono della Sala e cambio ingresso durante la sessione.
- Finestra di proiezione separata, riposizionabile e ridimensionabile.
  E' possibile nascondere la barra del titolo; nella modalita' di
  condivisione esterna e' disponibile anche il ritaglio dell'immagine.
- Chat testuale fra i due operatori.
- Configurazione locale conservata insieme all'applicazione.

Il riconoscimento Kroko e' offline. Per collegare Sala e Interprete,
invece, e' necessaria la connettivita' verso il server PeerJS e,
quando richiesto dalla rete, verso i server STUN/TURN configurati.
L'applicazione puo' inoltre richiedere accesso alla rete per caricare
alcune risorse dell'interfaccia.

CONFIGURAZIONE PORTABLE
-----------------------

Tutti i file di configurazione si trovano nella sottocartella "config",
accanto a LS.DIT.exe. Se mancano, vengono creati automaticamente al
primo avvio. I file esistenti non vengono sovrascritti.

config\signaling.json
  host       Nome del server di collegamento PeerJS.
  port       Porta del server.
  path       Percorso del servizio, normalmente "/".
  secure     true per usare una connessione protetta (TLS).
  iceServers Elenco dei server STUN/TURN; per TURN possono essere
             richiesti username e credential.
  Modificare questi valori solo se si utilizza un'infrastruttura
  di collegamento diversa da quella predefinita.
  Attenzione: eventuali credenziali TURN sono memorizzate in chiaro.

config\preferences.json
  common.role                  Ultimo ruolo selezionato.
  interpreter.outputDeviceId   Uscita audio/cuffie dell'Interprete.
  interpreter.microphoneId     Microfono usato dal riconoscimento.
  room.inputDeviceId          Ingresso audio della Sala.
  room.hideProjectionTitlebar Nasconde la barra titolo della proiezione.
  room.projection             Coordinate x/y e dimensioni width/height,
                              salvate automaticamente (se presenti).
  Il vecchio formato preferences.json non viene migrato.

config\voice-commands.json
  Contiene le frasi riconosciute e le relative sostituzioni.
  Ogni voce contiene "t" (frase pronunciata) e "r" (testo inserito).
  Esempio: {"t": "punto fermo", "r": ". "}
  Si puo' modificare anche dalla finestra "Comandi vocali".

config\kroko.json
  Regola la segmentazione del riconoscimento vocale. I valori sono
  espressi in SECONDI:

  {
    "model": "64",
    "rule1MinTrailingSilence": 0.25,
    "rule2MinTrailingSilence": 0.125,
    "rule3MinUtteranceLength": 10
  }

  model
    Modello scelto: "64" (Community 64-L predefinito), "128" oppure
    "pro32" (richiede una chiave Pro).

  rule1MinTrailingSilence
    Durata del silenzio necessaria a chiudere un segmento quando il
    riconoscitore non ha ancora prodotto parole.
    Diminuirla puo' provocare piu' chiusure durante le pause; aumentarla
    fa attendere piu' a lungo prima di considerare concluso il segmento.

  rule2MinTrailingSilence
    Durata del silenzio necessaria a chiudere un segmento dopo che
    il riconoscitore ha prodotto delle parole.
    Diminuirla rende piu' rapida la comparsa del testo definitivo,
    ma puo' spezzare una frase in piu' segmenti.
    Aumentarla lascia piu' tempo per continuare la frase, ma ritarda
    la finalizzazione quando ci si ferma.

  rule3MinUtteranceLength
    Durata massima di un segmento prima di forzarne la chiusura,
    anche se non c'e' una pausa sufficiente.
    Diminuirla produce segmenti piu' brevi; aumentarla consente
    segmenti piu' lunghi. Non accelera il calcolo del modello.

  Queste tre soglie NON modificano la velocita' di inferenza:
  modificano soltanto quando il testo viene considerato definitivo.
  Il testo provvisorio puo' comparire prima della finalizzazione.

  I nuovi default privilegiano la latenza dei sottotitoli. Per
  registrazioni e dettatura convengono soglie piu' conservative.
  I valori gia' presenti in config\\kroko.json non vengono sovrascritti:
  per applicare i nuovi default, aggiornare manualmente il file oppure
  eliminarlo prima dell'avvio dell'applicazione.

  Per provarne altri valori:
    1. Interrompere il riconoscimento nell'applicazione.
    2. Modificare config\kroko.json con un editor di testo.
    3. Salvare un JSON valido, mantenendo i numeri senza virgolette.
    4. Riavviare il riconoscimento: le nuove soglie saranno lette
       all'inizio della sessione, senza riavviare LS.DIT.

  I valori devono essere maggiori di zero e non superiori a 120.
  Se il file non e' valido, Kroko segnala un errore.

DIAGNOSTICA DEL RICONOSCIMENTO
------------------------------

Solo se la directory debug esiste accanto all'eseguibile, l'Interprete
registra i risultati dettagliati in:
  debug\kroko-final-segments.txt
  debug\kroko-debug.jsonl

Il primo contiene SOLO i risultati definitivi di Kroko, uno per riga,
nel loro ordine originale. Non vengono eseguiti trim, sostituzioni delle
keyword o correzioni di punteggiatura. Spazi iniziali e finali sono
conservati. Solo eventuali ritorni a capo interni e backslash vengono
rappresentati con sequenze escape, per mantenere una riga per segmento.
Il file si accumula nelle sessioni successive: eliminarlo o rinominarlo
prima di una nuova prova permette di ottenere un corpus separato.

Il secondo file contiene la diagnostica dettagliata:

Ogni riga contiene un evento con data/ora. In particolare:
  model-ready   Modello caricato e pronto; tempo di inizializzazione.
  first-audio   Arrivo dei primi campioni dal microfono.
  first-result  Tempo trascorso fino al primo risultato riconosciuto.
  asr-interim   Testo provvisorio grezzo di Kroko.
  asr-final     Segmento definitivo grezzo di Kroko.
  outgoing      Sottotitoli o comandi di sistema passati all'invio
                verso la Sala ("transcript" e "subtitle-clear").

Nel riconoscimento integrato, l'assemblaggio dei sottotitoli considera
gli spazi indicati dai token Kroko, anche quando il testo definitivo
presentato dal modello non li mostra. Tutti i segmenti finali vengono trasmessi immediatamente. Se un comando
vocale viene completato dal segmento seguente, la Sala riceve uno
snapshot aggiornato che corregge il testo precedentemente visualizzato.

I testi sono registrati senza eliminare eventuali spazi iniziali
o finali. Il file permette di confrontare il riconoscimento con i
sottotitoli effettivamente trasmessi e di studiare la punteggiatura.

Attenzione: il log contiene il testo pronunciato. Non condividerlo
senza aver verificato l'assenza di informazioni riservate.
Il file puo' essere eliminato dopo i test.

NOTE D'USO
----------

- Il software necessita del runtime Microsoft WebView2 su Windows.
- Per il riconoscimento integrato, autorizzare l'uso del microfono.
- Non eseguire LS.DIT.exe direttamente dall'archivio compresso.
- Per trasportare le proprie impostazioni su un altro PC, copiare
  l'intera cartella, inclusa "config".
- Il PIN serve per abbinare i due computer: non e' una password
  e non sostituisce un sistema di autenticazione.
- Non diffondere archivi che contengano credenziali TURN riservate.

CREDITI
-------

Kroko ASR (modello italiano Community):
https://kroko.ai/
https://huggingface.co/Banafo/Kroko-ASR

Il modello Community e' ridistribuito con attribuzione e secondo
le condizioni della sua licenza Creative Commons BY-SA.
Le informazioni di attribuzione sono nella cartella "licenses".

Motore di inferenza sherpa-onnx: https://github.com/k2-fsa/sherpa-onnx


MODELLI KROKO COMMUNITY
----------------------

Nel Setup dell'Interprete si puo' scegliere il modello italiano Community
64-L (predefinito) oppure 128-L. Il download automatico da Hugging Face
(circa 156 MB) avviene al primo utilizzo, con verifica SHA-256.
Dopo il download, il riconoscimento funziona senza connessione Internet.
La cartella del programma deve essere scrivibile. I componenti ONNX
sono salvati in models\kroko-it\community-64 e community-128.
Il file .data e' un contenitore dei file ONNX per sherpa-onnx.
I modelli Pro richiedono un runtime e una licenza separati e non sono
ancora supportati.


KROKO PRO 32-L (SPERIMENTALE)
----------------------------

Nel Setup dell'Interprete selezionare Italiano Pro 32-L e inserire la
propria chiave Kroko di 64 caratteri. Il modello .data viene scaricato
alla prima esecuzione da download.kroko.ai in models\\kroko-it\\pro-32.
L'inferenza e' locale e usa il runtime in kroko-pro\\.
Il runtime Pro fornito con questa versione ascolta soltanto su
127.0.0.1, senza esporre il WebSocket alla rete locale.
Non pubblicare config\\kroko-pro.key, ne' condividere la propria chiave.

Kroko Pro e Community condividono le tre soglie di fine segmento definite
in config\\kroko.json. Le modifiche hanno effetto al prossimo avvio del
riconoscimento.


LOG FACOLTATIVI E NUOVA CONFIGURAZIONE
------------------------------------
Per salvare il registro eventi, creare la cartella logs accanto a LS.DIT.exe.
I log sono separati per ruolo/sessione: YYYYMMDD-HHMMSS-interpreter.log oppure -room.log.
Per la diagnostica Kroko creare la cartella debug: kroko-debug.jsonl e
kroko-final-segments.txt vengono scritti solo se debug esiste.
LS.DIT non crea automaticamente queste cartelle.
preferences.json contiene le sezioni common, interpreter e room.
Il modello Kroko e' in kroko.json, campo model (64, 128, pro32).
La geometria della finestra proiezione viene conservata in room.projection.
Il vecchio preferences.json non viene migrato.
I log possono contenere informazioni sensibili: non distribuirli.

TRASPARENZA PROIEZIONE (SOTTOTITOLI TESTUALI)
------------------------------------------------
Nella finestra di proiezione testuale, accanto al cambio colori compare lo
slider Trasparenza (0%=sfondo opaco, 100%=sfondo invisibile).
Il valore viene salvato in config\\preferences.json, room.subtitleTransparency.
L'opzione 'Nascondi barra titolo finestra di proiezione' rimuove anche il bordo
DWM, come verificato nel prototipo Windows. La trasparenza non modifica il
video della proiezione in modalita' screen share.
