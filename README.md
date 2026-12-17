# Escacs

PWA en català per **jugar partides senceres contra Stockfish amb un entrenador al costat** i per **revisar pas a pas una partida en PGN**. Funciona al dispositiu, sense comptes, sense IA generativa i sense connexió un cop carregada.

Inspiració pedagògica: [study.chess](https://study-chess-silk.vercel.app/). Implementació pròpia, sense afiliació ni reutilització dels seus continguts. Vegeu `docs/plans-posicionals.md`.

## Com entrena

- **El rival juga; l’entrenador seu al teu costat.** El rival és Stockfish limitat (Aprenent, Club ≈1500, Fort ≈1900; Elo aproximat). L’entrenador és sempre Stockfish a plena força, en un motor separat: valora, explica, dona pistes i busca plans.
- **Conversa per escrit.** L’entrenador escriu al xat; el missatge més nou queda a dalt, just sota el tauler en un mòbil, amb les respostes i els botons a sota. Si tires enrere per rellegir, els missatges nous no et mouen: surt «↑ Missatges nous». Quan pregunta, o bé ofereix **respostes per triar** o bé demana que **ho mostris al tauler** (tocar una peça o casella, o fer una jugada). Les teves respostes queden al xat.
- **Preguntes durant la partida:** «Què vol el rival amb Cf6?» (opcions verificades: una és certa, les altres són falses en la posició), «Abans de moure: hi ha alguna peça que es pugui perdre o guanyar?» (només quan Stockfish confirma que importa), i en equivocar-te: «Abans que el rival respongui, què pot fer ara?» o, si no has recuperat una peça, «Hi havia alguna cosa per capturar?».
- **Plans posicionals.** «Quin és el meu pla?» i «Què vol el rival?»: el pla que es podria construir si l’altre només esperés, amb cada pas explicat, l’objectiu (guanyar un peó sense defensa, prendre una columna, una casella forta, enrocar i treure peces, portar peces cap al rei, crear un peó passat…), si comença amb una bona jugada i si aguanta la resposta real del rival. Primer, la tàctica: si hi ha una jugada que guanya material, ho diu abans de cap pla.
- **Explicacions posicionals** a cada jugada: desenvolupa, controla el centre, obre línia, porta la torre a la columna oberta, instal·la el cavall en una casella forta, ataca una peça sense defensa, prepara una captura, impedeix una jugada del rival… i també les debilitats que crea (peons aïllats o doblats, rei afeblit).
- La partida es desa sola; en acabar, la pots revisar.

**Revisió de PGN**: anàlisi completa, resum, moments clau on et pregunta abans de mostrar què vas jugar, comentari posicional de cada jugada, «Quin pla hi havia?» a qualsevol posició, gràfic de valoració i navegació amb fletxes.

Les jugades també es poden escriure (Cf3, e4, 0-0, e2e4) i les caselles (f7): al menú ☰, «Escriure les jugades amb el teclat» (activat per defecte amb teclat i ratolí, desactivat en pantalles tàctils). Al mòbil la barra superior és petita i els modes i opcions són al menú.

## Arrencar-la

```sh
npm ci
npm run build
npm run preview -- --host 127.0.0.1 --port 4176 --strictPort
```

Obre `http://127.0.0.1:4176/`.

Versió en línia: **https://escacs.alabutxaca.com** (desplegada a Vercel des de la branca `main`).

## Proves

- `npm run test:unit` — notació, trets posicionals i raons de les jugades, objectius de pla, preguntes amb opcions, valoració, explicacions, UCI.
- `npm run test:e2e` — partida real contra Stockfish, aturada amb pregunta i desfer, recaptura oblidada, amenaça del rival, pla amb passos, pregunta de perill amb opcions, mòbil, final → revisió, revisió PGN, sense xarxa.
- `npx tsc --noEmit`.

## Tecnologia i llicències

Vite + TypeScript. Tauler: [Chessground](https://github.com/lichess-org/chessground) (GPL-3.0-or-later). Regles: chess.js (BSD-2-Clause). Motor: [Stockfish.js](https://github.com/nmrugg/stockfish.js) 19 lite d’un fil (GPL-3.0), un worker per al rival i un per a l’entrenador. Veu de reserva (opcional): eSpeak NG. El projecte es distribueix sota **GPL-3.0-or-later** (vegeu `LICENSE`).
