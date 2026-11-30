# Configurazione LS.DIT

LS.DIT e' portable e usa esclusivamente la directory `config/` accanto a `LS.DIT.exe`. I file vengono generati se mancanti, senza sovrascrivere quelli esistenti.

- `config/signaling.json`: PeerJS e server STUN/TURN.
- `config/preferences.json`: ruolo, dispositivi e modello Kroko (64-L come default).
- `config/voice-commands.json`: sostituzioni vocali.
- `config/kroko.json`: soglie di fine segmento per Community e Pro.
- `config/kroko-pro.key`: chiave Pro locale, riservata.

Le soglie predefinite (`rule1MinTrailingSilence`, `rule2MinTrailingSilence`, `rule3MinUtteranceLength`) sono 0.25, 0.125 e 10 secondi. Le modifiche hanno effetto al prossimo avvio del riconoscimento.

Le precedenti installazioni SA.DIT potrebbero richiedere una copia manuale delle impostazioni: non viene usato `%APPDATA%` come fallback.
