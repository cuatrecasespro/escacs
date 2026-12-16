# Plans posicionals: què fa study.chess i com ho portem a Escac i Veu

Font: auditoria de la interfície pública de [study.chess](https://study-chess-silk.vercel.app/) (16-12-2026). S’ha jugat una Gambit de Dama Acceptat contra el coach i s’han obert «Show me plans», «Who’s better?», «Compare the two moves» i els plans de [Kasparov–Topalov](https://study-chess-silk.vercel.app/game/353367). **Observat** = vist a la pantalla. **Inferit** = mecanisme deduït del comportament, no verificat al codi.

## 1. Què ensenya i com ho presenta (observat)

| Peça del sistema | Exemple real a la pantalla |
|---|---|
| **El pla que podries construir «si jo només esperés i responguera amenaces»** | «Guanya el meu peó de c4: Nf3 (porta el cavall al joc) → e4 (fa lloc a Bxc4 i obre l’alfil) → Bxc4 (guanya el peó)». I després: «Nothing defends my pawn on c4. Look for pieces without a defender first». |
| **Comprovació de realisme** | «No esperaré, però: respondria Nf3 amb a6. El teu pla encara funciona.» · «Comença amb una de les millors jugades.» |
| **Primer, la tàctica** | Si hi ha una captura o tàctica que guanya material, no mostra plans: «Before any plan, look again». |
| **Pla d’obertura i caselles de les peces** | «El cavall de g1 va a f3», «El rei ha d’enrocar», «Ja al seu lloc: cavall a c3», «A la llarga: planta un peó a e5, després pren la columna c i la d». |
| **El pla del rival, i que el manté** | «Continuo amb el mateix pla: vull guanyar el teu peó d’e4: e6 (treu l’alfil i treu el teu cavall de d5), Ab7 (dona suport a Cxe4), Cxe4.» · «bxc4 havia de venir primer, però el pla es manté.» |
| **El que impedeix una jugada (profilaxi)** | «Cf6 també t’impedeix una cosa: sense ella, podries jugar Cf3 i e4, que guanya el peó de c4.» |
| **Explicació posicional d’una jugada millor** | «a4 ataca el peó de b5. Si es canvien, s’obre una columna per a les teves torres. Forma part d’un pla: avançar els peons del flanc de dama.» |
| **Comparació de dues jugades** | «Si a4: la idea és axb5 i guanyar el peó; acabes 1 punt millor. Després d’Axc4: les negres conserven la parella d’alfils i tu n’has perdut un.» |
| **Qui va millor i per què** | «Les negres van 3,4 peons millor: 3 són material. La resta: parella d’alfils. A l’altra banda: cavall b8 i alfils c8/f8 sense desenvolupar.» · «Encara no: Ca4 per anar a c5 — sense el cavall a c3, el peó d’e4 queda mal defensat.» |
| **Debilitats estàtiques** | Peons aïllats, doblats, forats («d3 és un forat: cap peó blanc no pot fer fora una peça d’allà»). |
| **Què feien els mestres** | «4.359 partides amb aquests peons: e4 21 % (normalment 8 %), Dc2 19 %…» i tres partides guanyades amb aquesta estructura. |
| **Plans d’una partida de mestre** | Capítols per franges de jugades: «18–20 Porta les peces cap al rei», «21–25 Obre la columna e», «26–28 Ataca el peó feble de d4». |

Al peu: «Les explicacions venen de Stockfish, les regles i partides de mestres. No les escriu cap IA.»

## 2. Com ho fa (inferit)

1. **Plans = cerca amb el rival «passant»**: es dona el torn a l’altre bàndol (jugada nul·la), es demana a Stockfish la millor jugada pròpia, es repeteix 2–4 vegades i s’atura quan s’aconsegueix un objectiu mesurable (guanyar material, ocupar una casella, obrir una columna…). El nom del pla surt de l’objectiu aconseguit, i cada pas s’explica per allò que canvia al tauler.
2. **Realisme**: es juga el primer pas, Stockfish respon de debò, i es torna a provar el pla.
3. **Explicació de cada jugada = diferències de trets posicionals** abans/després (desenvolupa, treu una peça, ataca un peó, obre una columna, controla una casella, prepara una captura) + **profilaxi**: l’amenaça o el pla del rival abans de la jugada que ja no funciona després.
4. **«Qui va millor» per contrafactuals**: «Provant cada peça en altres caselles per veure què importa» — es mou o es treu una peça i es torna a valorar, per saber quin factor pesa.
5. **Coneixement d’obertures i estructures de peons** a partir de 432.000 partides de mestres: caselles habituals per obertura, jugades típiques per estructura de peons, plans a llarg termini.

## 3. Què adoptem i com (proposta)

**F1 — Trets posicionals (pur, sense motor, amb proves).** Mòdul `src/position.ts`: desenvolupament (peces a la primera fila), enroc i escut del rei, columnes obertes i semiobertes i torres a sobre, 7a fila, peons aïllats, doblats, endarrerits i passats, forats i avançades (*outposts*), parella d’alfils, espai i centre, mobilitat i peça més passiva. Cada tret dona una frase catalana i caselles a ressaltar.

**F2 — Cercador de plans (motor de l’entrenador).** «Si el rival només esperés»: fins a 4 jugades pròpies amb jugada nul·la intercalada; objectiu mesurable i nomenat (guanyar el peó de c4, portar les peces cap al rei, ocupar la columna oberta, crear un peó passat, enrocar i connectar torres). Cada pas amb la seva raó (diferència de trets). Comprovació real: resposta de Stockfish al primer pas → «el pla aguanta» / «ara no: després de…». Si hi ha tàctica guanyadora, primer la tàctica.

**F3 — Explicacions posicionals a tot arreu.** A la valoració de cada jugada, a les pistes, a la refutació i a la revisió PGN: «Cf3 desenvolupa i controla e5», «a4 obre la columna a per a les torres», «això deixa d3 com un forat», més la profilaxi («impedeix Ce5»). Botó nou **«Quin és el pla?»** (teu) i **«Què vol el rival?»** (estratègic, no només l’amenaça immediata).

**F4 — Qui va millor i per què.** Valoració − material = part posicional, repartida entre trets a favor de cada bàndol; opcionalment contrafactuals (treure o moure una peça i revalorar) per a les posicions clau.

**F5 (opcional) — Obertures i mestres.** Estadístiques precalculades i compactes (caselles típiques per obertura, jugades per estructura de peons) a partir de partides de mestres amb llicència oberta (p. ex. bases de dades de Lichess, CC0). Cal pressupost de mida (< 5–10 MB) i treball fora de línia; és la part més cara i la deixem per al final.

## 4. Nivells i motor de l’entrenador

- **Tres nivells per jugar**, aprox.: *Aprenent* (Skill Level baix), *Club* (≈1500 Elo), *Fort* (≈1900–2000 Elo). L’Elo de Stockfish (`UCI_Elo` ≥ 1320) és aproximat; cal calibrar-ho amb partides reals.
- **L’entrenador sempre amb Stockfish a força completa**, en un motor separat del rival (ja és així a la 0.2). Ha de ser l’únic que valora, explica, dona pistes i proposa plans.
- **Canvi de veu**: ara el coach parla com el rival («He jugat…»). Amb un rival limitat, això és enganyós: les jugades del rival no tenen un pla. Proposta: **el rival juga; l’entrenador seu al teu costat** i comenta («El rival ha jugat Cf6. Què creus que vol?»). Quan el rival limitat s’equivoca, l’entrenador ho aprofita per preguntar: «El rival s’ha equivocat. Troba com castigar-ho.»
- **Més qualitat sense un motor més gros.** Mesurat a Edge en aquest PC: el motor *lite* arriba a profunditat ~18 en 1 s i carrega en < 0,3 s; el complet (99 MB) arriba a la mateixa profunditat en 1 s i triga ~2 s a carregar. Per tant: lite, però **més temps i MultiPV 3** per a l’entrenador (no castigar una jugada que és tan bona com la millor), i **verificació llarga (2–3 s)** de les posicions clau abans d’aturar l’alumne.
