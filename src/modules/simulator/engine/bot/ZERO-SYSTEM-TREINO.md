# Zero System — plano e diário de treino

Documento de passagem de contexto: qualquer sessão (sua ou do Claude, no CLI, na web ou em outra máquina) deve ler
isto antes de mexer no treino. **Atualize o diário a cada rodada.**

Material de jogo (fontes, princípios, linhas por deck): [`LINHAS-DE-JOGO.md`](./LINHAS-DE-JOGO.md).

## Objetivo

Um bot que **lê as cartas** (não decora códigos) e decide melhor que a heurística, aprendendo coleção por coleção:
GD01 → GD02 → … → GD06. Cada onda acumula o pool das anteriores e parte do campeão da anterior. Depois: spoilers
entram direto no treino; partidas de jogadores humanos ganham peso; dados de torneio (Egman/DigiLab) calibram os
pools.

Decisões já tomadas pelo dono do projeto:

- Nível do bot: **manter só o Normal por enquanto** (a ideia futura é um modelo só com força ajustável:
  Treino / Normal / Zero System).
- Treinar **de baixo pra cima**, uma coleção por vez, começando só pela 1ª onda (GD01).
- LR/R importam todas, não só as do meta (cartas antigas voltam: Barbatos, RX-78). Staples cruzam decks
  (Altron EW, Darkness Finger em qualquer vermelho; Silver Bullet + Harry).
- Rodar o mais rápido possível, em paralelo (Actions e/ou o PC local).

## Arquitetura (código)

| Peça | Arquivo | O que faz |
|---|---|---|
| Vocabulário de cartas | `engine/bot/cardVocab.ts` | carta → vetor de ~51 dims (tipo, atributos, keywords, famílias de efeito, gatilhos, requisitos), lido dos `EffectSpec` |
| Features v2 | `engine/bot/features.ts` | 72 features agregadas + vocabulário somado por zona (meu campo/mão/trash, campo/trash do oponente) = 327 |
| Rede de valor | `engine/bot/valueNet.ts` | MLP em JS puro (roda no navegador); pesos em JSON |
| Policy de valor | `engine/bot/valuePolicy.ts` | aplica cada ação num estado determinizado, avalia pela rede; troca a jogada da heurística só se ganhar por `margin` (0.15) |
| Pipeline | `scripts/train/wave.mjs` | `selfplay` / `fit` / `gate` / `report` |
| Pool da onda | `scripts/train/wave-pool.mjs` | decks de torneio (metaCores) das temporadas, validados no motor |
| Onda local | `scripts/train/wave-local.mjs` | pipeline inteiro na máquina local, todos os núcleos |
| TensorFlow | `scripts/train/tf.mjs` | nativo (`SIM_TRAINER_TF_BACKEND=node|gpu|js`, `SIM_TRAINER_TF_DIR=pasta`); shim pro Node 23+ |
| Teste de staple | `scripts/train/staple.mjs` | Δ de vitória por carta ao entrar em decks da mesma cor |
| Workflows | `.github/workflows/train-wave.yml`, `staple-test.yml` | sob demanda; precisam existir no `main` pra disparar |

Iteração de especialista: o campeão da rodada N joga metade dos assentos do self-play da rodada N+1 e é o ponto de
partida do fit. Portão: rede × heurística normal, assentos alternados.

## Critérios

- **Aprovação de rodada**: IC95 > 50% e taxa ≥ 52% contra a heurística normal.
- **Meta da onda ("ganho considerável")**: **≥ 65%** no geral (limite inferior do IC95 > 62%) **e nenhum deck com
  perda significativa**: nenhum deck vence menos pilotado pela rede do que pilotado pelo Normal contra a rede (IC95
  superior do ganho < 0, sem espelhos). O `report` calcula isso (`decksComPerda`, `metaOnda`). Só então passar à
  próxima onda. Até 07/12 exigia ganho significativo em todo deck (ver "Critério novo e r9 no motor atual").
  - Decidido em 05/12/2026, no lugar de "todo deck acima de 45%": esse corte media a força da lista, não a jogada —
    o azul-verde GD01-024 v2 (3 listas, muitas 2-cópias) vence só 24% pilotado pela heurística; com a rede, 35–46%.
- **Parada por platô**: duas rodadas seguidas subindo < 1 ponto → parar e mudar a estrutura (rede maior, olhar 2
  jogadas à frente, features novas) em vez de mais rodadas iguais.

## Diário de rodadas — onda GD01 (27 decks)

| Rodada | Run | Dados | Fit | Portão | Notas |
|---|---|---|---|---|---|
| 1 | [47467206524](https://github.com/WillenWorks/portal-gundam-tcg-br/actions/runs/47467206524) | 40 partidas/par, 683 mil amostras | 10 ép., JS puro, 29 min, val 0,535 | **57,6%** (55,0–60,1) | 5 decks brancos abaixo de 45% |
| 2 | [47470546247](https://github.com/WillenWorks/portal-gundam-tcg-br/actions/runs/47470546247) | 40/par, 717 mil, campeão r1 | 10 ép., JS puro, val 0,535 | **57,7%** (55,2–60,3) | brancos melhoram; roxo-branco ST05 cai pra 34% |
| 3 | [47475081241](https://github.com/WillenWorks/portal-gundam-tcg-br/actions/runs/47475081241) | 120/par, 2,1 mi, campeão r2 | 15 ép., nativo, 9 min, val 0,568* | **61,5%** (59,1–64,0) | 22/27 decks acima de 50%; piores: roxo-branco ST05 46%, azul-verde GD01-024 v2 46%, branco ST04 48% |
| 4 | [47477094316](https://github.com/WillenWorks/portal-gundam-tcg-br/actions/runs/47477094316) | 200/par, 3,58 mi, campeão r3 | — | — | **falhou**: fit estourou a memória do runner (16 GB). Corrigido: fit em lotes a partir dos bytes |
| 4b | [47479341199](https://github.com/WillenWorks/portal-gundam-tcg-br/actions/runs/47479341199) | 200/par, 3,6 mi, campeão r3, portão 8/par | 15 ép., nativo em lotes, 21 min, val 0,589* | **63,5%** (61,8–65,2) | 24/27 acima de 50%; piores: azul-verde GD01-024 v2 44,6%, roxo-branco ST05 45,9%, branco ST04 46,8% |
| 5 | PC local (`wave-local/GD01-r5`) | 200/par, 3,6 mi, campeão r4, portão 8/par; self-play 13,5 min (15 proc.) | 15 ép., nativo, 10 min, val 0,587* | **66,5%** (64,8–68,2) | meta geral batida; **azul-verde GD01-024 v2 caiu pra 37,6%**, roxo-branco ST05 46,5%, branco ST04 50,5% |
| 6 | PC local (`wave-local/GD01-r6`) | 200/par, campeão r5, portão 8/par; self-play 14 min | 15 ép., 10 min, val 0,560* | **64,3%** (62,6–66,1) | 27/27 decks com ganho significativo (GD01-024 v2: rede 46% × heurística 26%), mas geral 0,7 abaixo da meta; 1ª rodada sem subir |
| 7 | PC local (`wave-local/GD01-r7`) | 200/par, campeão r6, portão 8/par; self-play 13,6 min | 15 ép., 10 min, val 0,556* | **64,4%** (62,7–66,2) | 27/27 com ganho; **platô** (2ª rodada seguida < +1 ponto) — parar rodadas iguais e mudar estrutura |

### Depois do platô (05/12): margem, busca de 2 jogadas e o adversário de verdade

Rede da rodada 7, mesmas seeds do portão (8/par, ~3000 partidas):

| Variante | × heurística normal pura | × **Normal do app** (`--opp=normal`) |
|---|---|---|
| 1 passo, margem 0,15 (como nas rodadas) | 64,4% | — |
| 1 passo, margem 0,25 | 59,3% | — |
| 1 passo, margem 0,08 | 66,6% (meta batida) | **35,5%** |
| + busca de 2 jogadas só na Main (`--plan=4`) | 81,4% | **54,3%** (6/27 decks com ganho) |
| + busca em toda decisão (`--plan=4 --plan-all`) | 84,4% | **58,2%** (18/27) |

- **Achado principal**: o portão das rodadas 1–7 media contra a heurística normal *pura*; o nível Normal do app é
  heurística + lookahead de efeitos + planejador de turno. Contra ele, a rede de 1 passo perde (35,5%). Daqui em
  diante o portão deve usar `--opp=normal`.
- Busca de 2 jogadas (`valuePolicy` `plan`): as K melhores do 1 passo + a âncora são jogadas até o fim do turno
  seguinte (heurística dos dois lados) e a posição final é avaliada pela rede. Com `--plan-all` vale também no
  bloqueio, dano, Burst e Action Step do turno do oponente (ex.: segurar Unforeseen Incident pro ataque dele).
- Contra a heurística pura parte do ganho da busca é viés (a continuação simula exatamente o adversário); contra o
  Normal do app o viés some e o ganho continua: 35,5% → 58,2%.

| Rodada | Execução | Self-play | Fit | × Normal do app | Observação |
|---|---|---|---|---|---|
| 8 | PC local (`wave-local/GD01-r8`) | 200/par com busca em toda decisão (`--plan=4 --plan-all`, margem 0,08), campeão r7 | 15 ép., 12,6 min, val 0,558 | **56,4%** (54,7–58,2) | 13/27 com ganho; **não melhorou** sobre a rede r7 com a mesma busca (58,2%, 18/27). O portão caiu 1× por falta de RAM do PC e foi retomado com `--from=gate` |

Sonda de linhas (`scripts/train/probe.mjs`, rede r8 + busca × Normal do app, 756 partidas, `wave-local/probe-r8`):

- **Unforeseen Incident**: a rede usa no turno do oponente em 7% dos usos; o Normal, em 49%. A rede gasta no
  próprio turno e quase nunca segura pro ataque dele — o contrário da linha do catálogo.
- **Pareamentos-chave** feitos quando possíveis: rede 76–91%, Normal 91–100% (Char → Char's Zaku é o pior: 76%).
- **Bases substituindo outra no próprio turno**: rede 29%, Normal 52% (Corsica 37% × 64%). A rede troca menos base
  pra pegar escudo/tokens.
- **Jogou Unit/Command antes de atacar**: rede 39%, Normal 53%.
- A favor da rede: bloqueador sobrevive em 34% dos bloqueios (Normal 26%); Wing Zero e anthem iguais ao Normal.
- Leitura: a busca melhora o resultado, mas a rede aprendeu valores que desfavorecem segurar recurso e trocar base;
  rodadas iguais não corrigem isso. Próximo: rede maior com dados das rodadas 5–8 e rótulos de partidas contra o
  Normal do app (não só self-play).

| Rodada | Execução | Self-play | Fit | × Normal do app | Observação |
|---|---|---|---|---|---|
| 9 | PC local (`wave-local/GD01-r9`) | 120/par, rede r7 + busca × **Normal do app** (`--mix-opp=normal`), 3 h | **rede 256×128 do zero** (`--scratch`), dados r5–r9 (16,7 mi), lote 1024, lr 0,002, 10 ép., 28 min, val 0,585 | **58,2%** (56,5–60,0) | 19/27 com ganho; igual à rede r7 com a mesma busca. Rede maior e dados contra o Normal não mudaram o patamar |

- O fit caiu 1× por memória (lia todos os shards e copiava para o buffer final, pico ≈ 2× os dados); agora lê cada
  `.bin` direto no buffer (16,7 mi amostras ≈ 5,9 GB no processo).
- Sonda r9: mesmo padrão da r8 — Unforeseen Incident no turno do oponente 8% × 47% do Normal; bases substituindo
  outra 31% × 48%; jogou antes de atacar 39% × 53%. Pareamentos melhoraram um pouco (Kira→Aile 93% = Normal).
- **Causa provável**: a âncora da `valuePolicy` é a heurística *pura* (`heuristicChoose(..., "normal")`), não o nível
  Normal do app. A rede só desvia da âncora com margem, então herda o que a heurística pura não faz (segurar Action
  pro ataque do oponente é obra do lookahead do Normal). Próximo: âncora = `policyForLevel("normal")`.

**Âncora = Normal do app** (`valuePolicy` `anchorPolicy`, `--anchor=normal`; rede r9 sem treino novo, mesmas seeds do
portão r9): **63,0%** (61,3–64,8), ganho em **25/27** decks (faltam verde-vermelho ST03-001 v1 e v2, ganho +12,6/+13,1
com IC raspando 0). Portão 26 min (o dobro: o Normal roda a cada decisão pra dar a âncora). Sonda:

- Unforeseen Incident no turno do oponente: 8% → **27%** (Normal 46%); ST02-014: 8% → 30%.
- Bloqueador sobrevive em **43%** dos bloqueios (Normal 21%); jogou antes de atacar 39% → 47% (Normal 52%).
- Ainda abaixo do Normal: pareamentos Char→Zaku 72% × 90% e Kira→Aile 78% × 92%; bases substituindo outra 28% × 42%.
  Nesses a rede desvia da âncora pra pior — a margem/busca deixa trocar por jogada que a rede superestima.

Margem da busca (`--plan-margin`), mesma rede/âncora/seeds: 0,05 → 63,0% (25/27); **0,10 → 63,8%** (62,0–65,5; 25/27,
faltam vermelho-branco GD01-066 v2 e verde GD01-023 com IC raspando 0); 0,15 → 62,1% (27/27). Diferenças dentro do
ruído: a margem não é a alavanca. Fica 0,10. Próximo: rodada de treino com a âncora do Normal também no self-play.

### Régua de situações (06/12) — em vez de mais rodadas

Decisão: parar as rodadas de treino iguais (a rede aprende com partidas de bots com falhas e pode aprender errado) e
medir "jogou certo em situação conhecida". 9 linhas do catálogo viraram situações com cartas reais
(`puzzles/linhasGD01.ts`); `scripts/train/puzzles-net.mjs` roda o banco (36) em 5 seeds pra heurística, Normal e rede.

- Primeira leitura: heurística 64%, Normal 94%, rede 89%. A régua achou **2 bugs do motor**: ataque com 0 AP quebrava
  escudo (regra 8-5-2-3-1 + FAQ: 0 AP não causa dano) e o token do Char's Zaku II (GD01-026) saía 1/1 em vez de 3/1.
  Corrigidos (golden regravado). Duas situações estavam mal montadas (havia 2 jogadas equivalentes) e foram ajustadas.
- Depois: **Normal 100%**, rede 97% (erra só o chump-block, em que a avaliação à mão concorda com ela — revista
  abaixo).
- A rede preferia perder a Base a bloquear. **Veto** da avaliação à mão sobre a troca da âncora (rede r9, motor
  corrigido, × Normal do app):

| Veto | × Normal do app | Decks com ganho |
|---|---|---|
| em toda decisão | 55,7% (53,9–57,4) | 11/27 |
| nenhum | 64,0% (62,3–65,7) | 27/27 |
| **só no bloqueio** (`--plan-veto=block`) | **63,4%** (61,7–65,1) | **27/27** |

  Veto geral destrói o ganho da rede (a avaliação à mão é mais fraca); só no bloqueio corrige o erro sem custo
  mensurável. Fica `block`. Pela 1ª vez a rede tem ganho significativo em todos os 27 decks; falta o geral ≥ 65%.
- Os dados de treino das rodadas 1–9 foram gerados com a regra errada do 0 AP.
- Chump-block: leitura do dono do projeto — isolado, deixa a troca (a Unit atacada leva o atacante) e mantém o 1/1.
  A heurística/Normal bloqueava; `scoreBlock` passou a comparar os dois desfechos. Situação nova
  (`bloqueio-troca-em-vez-de-chump`) e a de chump-block com atacante 3/6. Normal e rede r9: **100% em 37**.

### Rodada 10 (06/12) — uma rodada com a regra certa

Rede r9 ajustada (sem scratch) com self-play já no motor corrigido, contra o Normal do app, na config do candidato
(âncora Normal, plan 4 + plan-all, plan-margin 0,10, margem 0,08, veto no bloqueio); fit com dados r10 + r9
(6,0 M amostras, val 0,6048 → 0,6007). Self-play: 8h10 (`--games=200` é por par: 75 mil partidas). Portão pareado
(mesma seed) contra o Normal novo, com a correção do bloqueio:

| Rede | × Normal (novo) | Decks com ganho | Régua (37) |
|---|---|---|---|
| r9 | 62,5% (60,8–64,3) | 25/27 | 100% |
| r10 | 62,4% (60,6–64,1) | 24/27 | 97% (passa o turno em vez de jogar o ST04-012 do token) |

Empate no portão e regressão na régua: **fica a r9**. Volta o foco para a régua de situações:

- Exceção do chump-block com 【Action】 de dano (`gd01-bloqueio-e-battle-of-aces`): Normal errava (deixava a troca),
  rede r9 acertava; `scoreBlock` passou a contar o dano de 【Action】 pagável da mão. Normal e r9: 100% em 38.
- Checklist "10 Rulings" do catálogo virou `engine/rulings10.test.ts`: 3 regras conferem; a 4ª achou **bug do
  motor** — atacante ou alvo saindo no Attack/Block/Action Step não encerrava a batalha (8-2-4/8-3-5/8-4-2). Golden:
  1 par mudou (ST03×ST04 seed 9: Unit devolvida à mão no Action Step ainda levava dano e era "destruída" na mão).
- 07/12, as 2 regras que faltavam do checklist, mais 2 bugs do motor:
  - Action Step (9-3/9-4): depois de uma 【Action】/【Activate·Action】 a vez ficava com quem jogou e o passe anterior
    do oponente continuava valendo — o step fechava sem resposta. Golden: 27 de 36 pares mudaram, todos no ponto da
    regra (num GD01×GD01 o oponente passa a responder com um 【Activate·Action】).
  - Gatilhos simultâneos (10-1-6-5): escolhas da fila feitas todas antes do 1º efeito, e automáticos sempre primeiro.
    Agora a escolha reabre quando as opções mudam, e os automáticos de outra carta entram na fila. Golden: 6 pares.
  - Régua depois das duas: Normal 100%, r9 100%, heurística 63% (38 situações). O portão da r9 foi medido no motor
    antigo; uma medição nova só vale com a próxima rodada.
- Situação nova `gd01-rx78-anthem-antes-de-atacar` (Piloto no RX-78 antes de atacar; a linha conferida no motor):
  Normal e r9 acertam, heurística não. Régua: 39 situações.
- Situação nova `escudo-sem-proposito-entrega-unit` (princípio 2: atacar o escudo deixa a 3/3 descansada para a
  4/5 do oponente): a r9 acerta 5/5; o Normal e a heurística, 0/5. Régua com 40 situações: heurística 60%,
  Normal 98%, r9 100%. Primeira situação em que a r9 supera o Normal.
- Mais 4 situações da família "não se expor": `danificada-nao-se-expoe` (Normal erra, r9 acerta),
  `blocker-segura-letal` (heurística erra), `escudo-so-com-quem-aguenta` e `mata-descansada-que-ameaca` (todos
  acertam; ficam de regressão). Uma candidata saiu por não ter resposta única (trocar a 3/3 por uma 1/1 contra
  2 escudos).
- Bug da régua: o cache do vocabulário de cartas (`makeCardVocab`) era só pelo código, e Units montadas com o
  mesmo código e status diferentes (PZ-WALL 6/6 numa situação, 2/7 noutra) herdavam o vetor da primeira; a mesma
  situação dava 5/5 sozinha e 0/5 na régua inteira. Agora a chave leva os campos que o vetor lê. Partida real não
  muda (cada código tem uma definição). Régua com 44 situações: heurística 59%, Normal 95%, r9 100%.

### Critério novo e r9 no motor atual (07/12)

- **Meta da onda revista** (dono do projeto): nem todo deck é eficiente contra o leque — decks fracos só ganham por
  RNG —, então em vez de "ganho significativo nos 27 decks" vale **nenhum deck com perda significativa** (IC95
  superior do ganho < 0). Geral continua ≥ 65% com IC inferior > 62%. `wave.mjs report` calcula `decksComPerda`.
- Portão da r9 no motor de hoje (mesmas seeds e config do reteste da r10, `wave-local/GD01-r9-motor0712`):
  **62,4%** (60,6–64,1), ganho em 26/27, perda em 0. Igual ao motor antigo (62,5%): os 3 consertos de regra não
  mexeram no patamar. Falta ~2,6 pontos.
- Próximo: minerar erros reais (`wave.mjs mine`) — nas partidas que a r9 perdeu e o Normal, no mesmo assento e seed,
  ganhou, comparar as decisões divergentes por continuações Normal × Normal; as de diferença grande viram candidatas
  a situação.
- **Minerador** em 150 partidas perdidas: o Normal no mesmo assento/seed ganhou 34 (todas reproduziram), 264
  divergências, 43 candidatas (diferença ≥ 0,5 em 4 continuações por escolha). Padrões: **mulligan** (13 — a r9
  devolve a mão onde o Normal fica; a rede avalia uma única mão nova sorteada) e **passar o turno** sem baixar/atacar
  (~8). Portões (r9, mesmas seeds, × Normal):

| Variante | × Normal | Decks com ganho | Pareado × base (venceu/perdeu, z) |
|---|---|---|---|
| base (hoje) | 62,4% (60,6–64,1) | 26/27 | — |
| mulligan pela âncora (`--mulligan-anchor`) | **63,2%** (61,5–64,9) | **27/27** | 372/346, z 0,97 |
| + veto ao passar o turno (`--plan-veto=block-pass`) | 61,8% (60,0–63,5) | 25/27 | 369/386, z −0,62 |

  Fica o mulligan pela âncora (sem custo, motivo claro; ganho dentro do ruído). O veto ao passar sai: a avaliação à
  mão erra mais que a rede nessa decisão. ~720 partidas trocam de resultado entre variantes com as mesmas seeds: o
  portão de 3000 partidas só enxerga diferenças acima de ~1,5 ponto.

### Mulligan pela progressão de turnos (07/12)

- Leitura do dono do projeto: mulligan é pra renovar mão sem condição de jogo; a mão boa dá sequência de jogadas
  nos primeiros turnos (Units de nível 2–3, algum Command); uma Unit só no early (mesmo <Blocker>) com o resto de
  mid/late é mão ruim; ir em 2º dá o EX, que adianta a curva — sem gastá-lo cedo à toa.
- Regra antiga do Normal: "tem Unit de nível ≤ 2" → mantinha só **54%** das mãos (mulligan demais).
- `bot/mulligan.ts`: planeja os turnos 1–4 só com a mão (busca completa: turno de cada carta e do EX; nível conta o
  EX enquanto ele está na área; Piloto precisa de Unit sem par), nota com peso maior nos turnos 2–3. Limite 2,4
  (mantém 78% em 10.800 mãos dos 27 decks). Vale para o Normal e o Zero System (e para a r9, que segue a âncora).
- Normal com a regra nova × Normal com a antiga, 2.915 partidas pareadas (assento desacoplado de quem começa):
  48,8% (2,4), 49,7% (2,6), controle 49,9% — **neutro em força**; fica pela leitura de jogo. Um 1º teste deu 38% por
  erro do script (o lado novo sempre ia em 2º).
- **Achado**: Normal × Normal, quem começa vence **61,4%**. As regras do 1º turno no motor conferem com o manual
  (os dois compram no turno 1; EX Resource pro 2º). A vantagem pode ser real ou o bot aproveitar mal o EX/a carta a
  mais de quem vai em 2º — medir à parte.
- Bug do motor achado ao conferir as regras do 1º turno (manual 7-3-1-1/11-2-1-2): a derrota por deck vazio só vinha ao tentar
  comprar com o deck já vazio (1 turno depois) e não contava efeito que esvazia o deck. Agora é verificação de regra no
  fim de cada ação; os dois sem deck = sem vencedor. Golden inalterado (nenhum par chega ao fim do deck).

### EX Resource de quem vai em 2º (08/12)

- Normal × Normal, 2.916 partidas (27 decks × 27 × 4): quem vai em 2º vence **38,0%**. O bot não enxergava o EX:
  gastava no 1º turno próprio em 39% das partidas (o motor já paga com recurso comum primeiro, mas qualquer jogada
  acima disso levava o EX — e com ele o nível extra).
- Travas fixas no 2º jogador (pareado, mesmas seeds), turno próprio a partir do qual pode gastar: 2º → +3,6; 3º →
  **+4,9 ±1,6**; 4º → +3,3; 5º → +1,6; nunca gastar → −6,0. Com a política real do app, trava até o 3º: +4,6 ±1,5;
  no 1º jogador não muda nada.
- Leitura do dono do projeto: não é regra fixa — guardar dá nível, gastar pode garantir uma Unit importante; decisão
  de várias jogadas à frente; Academy (GD04/GD05) cria EX e gira em torno de ter/usar EX. Por isso a trava saiu e o
  EX virou **valor na avaliação** (`EVAL_WEIGHTS.exResource`): o planejador compara o que a jogada rende com perder
  o EX, e os efeitos que pagam com EX ou criam EX entram na mesma conta.
- Peso (2º jogador com o peso, pareado): 1 → +1,0; 2 → +2,9; **3 → +3,5**; 4 → +3,3; 6 → −5,0 (guarda demais). Peso
  maior no começo e menor depois (4→1 no turno 6 ou 8, 5→1 no 6): +3,3/+3,3/+2,7, sem ganho. Peso 3 × trava: −1,1
  ±1,6 (empate). Ficou o 3.
- Defeito achado pelos testes do servidor: com 1 recurso + EX e uma Unit de custo 1, o bot passava. A continuação
  do planejador (heurística, que não pesa o EX) baixava a carta seguinte pagando com o EX, e a linha "baixar a de
  custo 1" parecia pior que passar. Agora a continuação não paga com o EX (`spendsExResource`); gastar o EX é
  avaliado só na jogada em questão. Dois testes antigos exigiam baixar carta no turno 2 e foram ajustados.
- Final (peso 3 no padrão, nos dois lados): o 2º vence **41,8%** (+3,8 ±1,8 sobre o Normal antigo).
- Decks que vivem de EX (Academy GD04/GD05, Nu Gundam GD05), peso 3 × 0 contra o pool do formato, pareado: GD05
  +0,7 ±2,0 (Nu +2,9; Academy −1,8/−0,4/+2,2), GD04 −0,6 ±2,9 (Blue/White Academy −5,0 ±5,0, no limite do ruído).
  Sem perda: os efeitos que pagam com EX ou criam EX entram na conta do planejador.
- O 1º jogador ainda vence ~58%. Pode ser vantagem real do GD01 (atacar primeiro) — não há mais o que medir aqui.
- r9 contra o Normal com o EX: **63,1% (61,4–64,8)**, nenhum deck com perda, 23/27 com ganho (antes 62,4%).
- Minerador nas 600 derrotas da r9 (8 continuações por escolha, `wave-local/GD01-r9-ex0812/mine`): o Normal vira
  108; 840 divergências, 121 candidatas. Sem padrão sistemático: 28 "baixa X em vez de Y", 16 "ataca antes de
  baixar" (heterogêneas), 13 escolha de atacante/alvo, 13 "encerra o turno" (3 guardando o EX onde o Normal pareava
  Piloto de custo 1), 7 bloqueios (4 chump com Zowort onde o Normal deixava passar). EX equilibrado: a jogada do
  Normal gasta o EX e a da r9 não em 9; o contrário em 6. As continuações são quase determinísticas (0/8 × 8/8
  é comum): a candidata diz que a troca virou *aquela* partida, não que a regra vale em geral.

### Rodada 11 (08–09/12) — motor de hoje (mulligan novo, EX na avaliação)

Rede r9 ajustada com self-play no motor atual, mesma config da r10 mais `--mulligan-anchor`, seed 7945; fit com
dados r11 + r10 (7,5 M amostras, val 0,6006 → 0,5988). Self-play 8h36. **Atenção:** o fit precisa de
`$env:SIM_TRAINER_TF_DIR="$HOME\tfn"; $env:SIM_TRAINER_TF_BACKEND="node"`; sem elas cai no puro-JS (~45 min por
época) — retomado com `--from=fit`.

| Rede | × Normal (com EX) | Decks com ganho | Régua (44) |
|---|---|---|---|
| r9 | 63,1% (61,4–64,8) | 23/27 | 100% |
| r11 | 63,8% (62,1–65,5) | 25/27 | 95% (erra `escudo-sem-proposito-entrega-unit` e `token-em-campo`) |

Pareado (mesmas 3024 partidas): r11 − r9 = +0,8 ±1,5 (282 viradas a favor, 259 contra) — empate. Com a regressão
na régua, **fica a r9**. Segunda rodada seguida de self-play sem ganho: o self-play a partir da r9 está no platô.

Média dos pesos r9/r11 (0,5/0,5; "model soup" — a r11 parte da r9, mesma arquitetura), `wave-local/GD01-soup50`:
**63,7% (62,0–65,4)**, 25/27 decks com ganho, 0 com perda, **régua 100%**. Pareado: soup − r9 = +0,7 ±1,35;
soup − r11 = −0,1 ±1,4. Mesmo ganho (dentro do ruído) da r11 sem a regressão na régua: **campeã atual**
(decisão do dono do projeto, 09/12; pesos só locais).

Conferência com a meta da onda (`wave-report.json` da soup): taxa 63,72% < 65% ✗; IC inferior 62,01% > 62% ✓
(no limite); decks com perda 0 ✓ → **meta não batida**, falta ~1,3 ponto no geral. r10 e r11 subiram < 1 ponto
cada: a regra de **parada por platô** vale — próxima melhora por estrutura (features, busca), não por mais rodadas
iguais.

### Campeã no app (09/12) — nível Zero System, só no formato GD01

- × **Difícil** (MCTS sem teto de tempo, mais forte que o do app), 2 partidas/par, seed 7945
  (`wave-local/GD01-soup50-vsDificil`): **60,1% (56,6–63,6)**, 755 decididas, 11/27 decks com ganho, 0 com perda.
- Tempo por decisão (12 partidas × Difícil do app, 1013 decisões da rede): p50 ~0, p90 98 ms, p99 233 ms, máx.
  462 ms; turno inteiro p50 0,2 s, máx. 1,7 s. O Difícil do app: p90 758 ms, máx. 1,5 s. O bot roda no processo
  do servidor (`server/index.ts`), então a rede também alivia o event loop.
- Integração: pesos em `services/sim-bot/models/zero-net.json` (média r9/r11; era `zero-gd01.json`);
  `driveBotTurn` carrega 1× por processo e só liga a rede quando todas as cartas da partida (dos dois lados;
  Resource e token não contam) são dos sets em `ZERO_NET_SETS` (`zeroNet.ts`, `matchFitsSets`). Fora disso o Zero
  System joga como o Difícil. `SIM_ZERO_NET=off` no PM2 volta ao MCTS sem deploy.
- O nível Zero System não aparecia na tela de treino (só Fácil/Normal/Difícil); entrou como 4º nível. A tela sempre
  manda o deck do bot, então o counter (matriz só do GD06) não entra por ela.

### Onda GD02, rodada 1 (09–10/12) — descartada; a campeã do GD01 vale também no GD02

- Pool `--formats=GD01,GD02`: 48 decks (27 GD01 + 21 GD02), 70 partidas/par, self-play 9,4 h (6,3 s/partida),
  fit 10 épocas a partir da campeã (TF nativo, val_loss 0,603), `--extra-data` da r11.
- Portão × Normal: **63,4% (62,4–64,3)**, 47/48 com ganho, 0 com perda. Pareado com a campeã do GD01 nas mesmas
  partidas (`wave-local/GD02-r1-soupbase`): r1 **−1,1 ±0,8** no geral (GD01 −0,7 ±1,0; GD02 −1,6 ±1,3) → descartada.
- Campeã do GD01 sem treino de GD02, mesmo portão: **64,4% (63,4–65,4)**, 0 decks com perda (GD01 65,0%, GD02 63,4%).
  × Difícil só nos 21 decks do GD02, 1 partida/par (`wave-local/GD02-soup50-vsDificil`): **62,8% (56,5–69,0)**,
  231 decididas, 0 com perda.
- Decisão (10/12): a mesma rede entra no Zero System para GD02/ST06 (`ZERO_NET_SETS`). Self-play piorou a rede pela
  primeira vez: próxima melhora pela busca na hora de jogar (mais candidatos/profundidade), depois features.

### Busca na hora de jogar (10/12) — crença sobre as cartas escondidas; meta da onda batida

Mesma rede, sem treino. O que mudou foi a busca: antes, as cartas escondidas viravam genéricas (`determinize`); agora
cada candidata é jogada em 4 estados sorteados (`beliefs.ts`). Do lado do bot, deck e shields saem da lista dele; do
lado do oponente, uma lista do meta é sorteada com peso pelas cartas que ele já mostrou, e a mão, o deck e os shields
dele saem do resto dela. No portão (`--plan-belief --plan-samples=4`), as listas do oponente são as do mesmo formato
no pool, menos a dele de verdade.

Medição pareada contra a rede com a busca de antes (mesmas sementes):

| Pool / adversário | Antes | Com a crença | Δ pareado |
|---|---|---|---|
| GD06 (42 decks) × Normal, 4/par | 65,9% (64,4–67,5) | **68,8% (67,3–70,3)** | **+2,8 ±1,5** |
| GD06 × Difícil, 2/par | 59,9% (57,6–62,1) | **64,3% (62,1–66,5)** | **+4,5 ±2,3** |
| GD01+GD02 (48 decks) × Normal, 8/par | 64,4% (63,4–65,4) | **66,8% (65,8–67,7)** | **+2,4 ±1,0** |

- Nenhum deck com perda significativa. Ganho por formato × Normal: GD01 +3,0 ±1,3; GD02 +1,6 ±1,5.
- A rede do GD01 funciona no GD06 sem treino: o vocabulário é por família de efeito. Das 51 famílias, só 3 nunca
  apareceram no treino (`exilaDoTrash`, `moerTrash`, `ativaCommand`).
- Descartados:
  - a rede escolhendo as jogadas dentro da simulação, no lugar da heurística (só do oponente ou dos dois lados):
    −0,6 ±1,5, 3 decks com perda e ~6× o tempo;
  - horizonte até o fim do meu próximo turno: −5,3 ±1,0;
  - 8 candidatas em vez de 4: +0,0.
- Custo: ~2× o tempo de decisão. No caminho do produto (20 partidas GD06 × Normal, uma máquina): média de 60 ms por
  decisão, p99 de 414 ms e máximo de 1,2 s, contra o teto de 1,5 s do Difícil.
- No produto (`zeroBelief.ts`), as listas do meta são uma por variante dos núcleos de torneio (`metaCores.ts`, a
  mesma regra do pool do portão). O formato é o mais antigo que cobre os sets das cartas que o bot conhece: o deck
  dele e as cartas do oponente à vista. `SIM_ZERO_BELIEF=off` desliga a crença sem deploy.
- `ZERO_NET_SETS` passa a ter todos os sets dos pools medidos (GD01–GD06, EB01, ST01–ST09, ST11–ST14). Fica de fora
  o ST10, que não estava em nenhum pool medido.

Mais uma rodada de self-play não trouxe ganho mesmo com a regra certa. O Normal ficou mais forte com o bloqueio
(r9: 63,4% → 62,5% contra ele).

\* val_loss não é comparável entre rodadas com e sem campeão no self-play (os resultados ficam mais difíceis de prever).

O campeão de cada rodada é o artefato `zero-net` do run (`value-net.json`, 90 dias).

## Teste de staple

- Run [47477514527](https://github.com/WillenWorks/portal-gundam-tcg-br/actions/runs/47477514527): pool GD06 (39
  decks), 265 cartas Rare/LR, 3 cópias no lugar dos slots de tech, 4 partidas por (deck, oponente), heurística dos
  dois lados. Resultado no resumo do run e no artefato `staple-report` (`staples.json`, `staples.md`).
- Amostra local: Darkness Finger +2,05 pp (IC −3,6…+7,7), já usada por 8 decks do GD06.
- **Resultado** (veredito refeito localmente: o job `report` quebrou porque os shards eram gravados em `data/`, pasta
  do repo com outros JSONs; corrigido para `staple-out/` e leitura só de `shard-*.json`):
  - 9 staples (IC95 > 0): Gundam Exia Repair GD05-050 +5,2; Freedom GD03-070 +5,2; Look of Determination GD03-114 +4,9;
    Improved Technique GD03-109 +4,9; Battle of Aces GD01-111 +4,5; Axis GD05-129 +4,2; Gundam Lfrith Thorn GD04-021
    +3,1; Gwadan GD02-125 +2,9; A Healthy Curiosity GD03-101 +2,9. Darkness Finger +3,3 (IC −0,3…+7,0, quase).
  - 140 neutras, 116 pioram (mediana −1,9 pp). Units e Pilots costumam piorar (−2,0 / −3,0 em média): dependem do
    plano do deck; Commands e Bases são quase neutros em média — os staples genéricos são majoritariamente Command/Base.
  - Piores: Sazabi GD05-052 −10,9; Aerial Rebuild, Zeta, Psycho Haro (EX), pilotos brancos (Beside Pain, Cagalli) ≈ −6.
  - **Limitações**: o GD06 ficou de fora (inclusive Altron EW) porque `data/apitcg-gundam.json` não tem raridade do
    GD06 — usar `--codes=` ou atualizar o arquivo. A heurística pilota igual pros dois lados, então carta que pede
    linha específica (Barbatos, Wing Zero) pode ser subestimada; refazer com a policy de valor quando a onda fechar.

## Divisão de máquinas

- **PC local** (Ryzen 7 7700X, 16 threads, 32 GB, RTX 4070 Ti Super; Windows 11): assume as rodadas de treino a
  partir da 5ª. Uma rodada de 200/par ≈ 25–30 min. GPU não é usada (tfjs-node-gpu só em Linux/WSL2, e a rede é
  pequena).
- **Actions**: tarefas grandes e paralelas (teste de staple, matrizes). Não rodar duas linhagens de treino ao mesmo
  tempo (Actions e PC) — os campeões divergem.

### Setup do PC local (Windows, PowerShell) — feito em 05/12/2026

```powershell
git fetch origin; git switch claude/wizardly-johnson-cdesao; git pull --ff-only
corepack pnpm install --frozen-lockfile
# TensorFlow nativo fora do projeto (o npm bloqueia o script de instalação; passos manuais):
mkdir $HOME\tfn; cd $HOME\tfn
Set-Content -Path package.json -Value '{"private":true}' -Encoding ascii
npm i @tensorflow/tfjs-node@4.22.0
cd node_modules\@tensorflow\tfjs-node; node scripts/install.js   # baixa a libtensorflow (erro do node-pre-gyp no fim é esperado)
Copy-Item deps\lib\tensorflow.dll lib\napi-v8\
node -e "const tf=require('@tensorflow/tfjs-node'); console.log('ok', tf.getBackend())"   # → ok tensorflow
```

### Rodar uma rodada no PC local

```powershell
gh run download <run-do-campeão> -n zero-net -D wave-local/champion-rN
$env:SIM_TRAINER_TF_DIR="$HOME\tfn"; $env:SIM_TRAINER_TF_BACKEND="node"
node scripts/train/wave-local.mjs --formats=GD01 --games=200 --epochs=15 --gate-games=8 --champion=wave-local/champion-rN/value-net.json
```

Saída em `wave-local/` (ignorada pelo git). A rede da rodada fica em `<dir>/net/value-net.json` — é o
`--champion` da próxima. Registre a rodada no diário acima e faça commit **só deste arquivo** (não dos pesos).

## Próximos passos

1. Fechar a onda GD01 contra o **Normal do app** (`--opp=normal`) com a busca em toda decisão; próximo: self-play
   com a busca ligada já feito (r8, sem ganho); próximo: rede maior com os dados das rodadas 5–8 e partidas contra
   o Normal do app no conjunto de treino.
2. ~~Onda GD02 com `--formats=GD01,GD02`, partindo do campeão final do GD01.~~ Feita (r1 descartada; a campeã do
   GD01 cobre o GD02). ~~Busca na hora de jogar.~~ Feita (crença, 10/12). Treinar de novo só quando uma coleção
   trouxer mecânica fora do vocabulário: dados misturados, com mais peso no meta atual, sem uma rede por coleção.
3. Versionar o campeão aprovado de cada onda em `public/` e ligar a policy de valor ao nível Normal do app.
4. Transformar as linhas de `LINHAS-DE-JOGO.md` em puzzles e usá-los como checagem extra no portão.
5. Conferir as 6 regras do vídeo de rulings ainda não checadas no motor.
