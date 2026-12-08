# Linhas de jogo e princípios — material para o bot

Extraído de transcrições de vídeos de jogadores e criadores de conteúdo do Gundam Card Game (dez/2026).
Cada item cita a fonte. É o material de onde saem puzzles (`engine/bot/puzzles/*`) e ajustes de avaliação.
Itens já cobertos por puzzle estão marcados com ✅.

## Fontes validadas

| Canal | Inscritos | Por que usar |
|---|---|---|
| [Red Zone Rogue](https://youtube.com/@RedZoneRogue) | 26,5K | deck techs com linhas, Top 10 por formato; caster de mundial |
| [TheEgman](https://youtube.com/@TheEgman) | 51,5K | tier lists e listas de torneio de todos os formatos (calibrar simulador) |
| [AVAULT](https://youtube.com/@AVAULT) | 45,4K | "Battle Vault" (partidas narradas, 40–100K views) e guias de combo |
| [Allonsyyy](https://youtube.com/@AllonsyyyTCG) | 6,6K | finalista de NTC; fundamentos e rankings |
| [Talking Cards With Garrett](https://youtube.com/@TalkinCardsWithGarrett) | 2,2K | aulas de fundamentos (sequenciamento, trocas, mulligan) |
| [Joe Curley Cards](https://youtube.com/@JoeCurleyCards) | 17,4K | coach profissional de TCG; dicas de base |
| [VortexTCG](https://youtube.com/@VortexTCG) | 3,6K | top 16 em finais; deck profiles do GD06 |
| [VinnyWinny_TCG](https://youtube.com/@vinnywinny_TCG) | 1,3K | guia de vencedor de NTC (MF) |
| [p0ndskumm](https://youtube.com/@p0ndskummtcg) | 764 | guia de 1h40 de Mobile Fighter (15K views) |
| [Grand Pilot TCG](https://youtube.com/@GrandPilotTCG) | 614 | campeão regional de Madri + 6 NTCs (SF Victory) |
| [Canal do Beo](https://youtube.com/@CanaldoBeo) | 1K | gameplay comentado em PT-BR; juiz nível 1 Bandai |

## Princípios gerais (avaliação do bot)

1. **Atacar antes de gastar recursos.** Jogar cartas antes de atacar dá informação: o oponente sabe que não há
   ping/ação vindo e bloqueia à vontade. Atacar primeiro, jogar depois (Allonsyyy, unAoVlVOPi4; Garrett, Vma5gKbT90I —
   "Show of Resolve por último").
2. **Só bater em escudo com propósito.** Cada escudo quebrado dá carta ao oponente (Burst / mão). Sem letal no turno
   ou no próximo, preferir manter a Unit ativa para trocar. Garrett (9jXuq4FI1rI), Allonsyyy (unAoVlVOPi4): "monte o
   board e vá pro letal de uma vez; não dê pilotos ao oponente". ✅ `escudo-sem-proposito-entrega-unit`, `danificada-nao-se-expoe`
   (07/12: Normal erra, r9 acerta), `escudo-so-com-quem-aguenta`, `blocker-segura-letal`, `mata-descansada-que-ameaca`.
3. **Ordem de ataque nos escudos: pequenos primeiro.** Se um Burst gera Base ou remoção, ela acerta a Unit pequena
   e as grandes ainda passam (Allonsyyy).
4. **Arte da troca.** Bloquear com Unit que sobrevive e trocar de novo no turno seguinte; nunca ficar atrás em board
   (Garrett).
5. **Trocar no próprio termo.** Deixar o inimigo com 1 HP para que ele só tenha trocas ruins (Garrett, Wing Bird
   mode a 1 HP).
6. **Forçar dilema de bloqueio.** Atacar com a Unit menor primeiro para que o bloqueador seja usado, depois remover o
   bloqueador com a Unit seguinte (Garrett, GM antes do Guncannon).
7. **Respeitar recursos abertos do oponente** (Actions: Unforeseen Incident, Naval Bombardment, Close Combat).
8. **Ler o trash do oponente.** Contar cópias restantes (quantos Amuro sobram) e não alimentar trash de quem escala
   com ele (Banshee, G-Fred) — Allonsyyy ganhou top 2 de NTC assim.
9. **Recurso EX:** guardar para subir de nível (Wing Bird mode: com EX guardado sobe 2 níveis); gastar quando a
   curva já chegou ao topo do deck ou quando está perdendo (Joe Curley, QvzKxuIfkfs; Allonsyyy).
10. **Link na hora certa.** Link dá ataque imediato; segurar o Link para o turno em que há troca boa. Piloto sem Link:
    parear no turno seguinte (esconde informação, mesma janela de ataque) (Joe Curley).
11. **Base do oponente:** atacar a Base EX sem pressionar escudos pode ser jogar a favor dele (ele repõe com Base
    melhor). Repor a própria Base cedo se isso desenvolve o board (Joe Curley).
12. **Se vai morrer no próximo turno, leve escudos** em vez de trocar Units (aggro vs controle) (Allonsyyy).
13. **Planejar a curva**: saber a condição de vitória e os turnos-chave (ex.: Amuro+Gundam no 4, Kira+Aile no 5).
14. **Bases são utilidade**, não só defesa (Archangel: atacar com bloqueadores e reativar).
15. **Mulligan:** checar jogada para turnos 1–3 considerando ir 1º ou 2º (Garrett). ✅ `bot/mulligan.ts` (07/12): renovar mão sem
    condição de jogo; buscar sequência de jogadas no early/mid (Units de nível 2–3, algum Command); uma Unit só no
    early (mesmo <Blocker>) com o resto de mid/late é mão ruim; deck agressivo pede mais jogadas cedo; ir em 2º dá o
    EX, que adianta a curva se não for gasto cedo à toa (dono do projeto).

## Linhas por deck

### Blue/White Victory Strike Freedom (Grand Pilot, campeão Madri; 2GEaRmkLRRA)
- Plano: early = bloqueadores; mid = Aile Strike / pacote Victory; late = Strike Freedom.
- Strike Freedom devolve a Unit de **menor nível**: manter tokens League Militaire (base que gera token) como
  "isca" protege suas Units do SF inimigo.
- Victory V-dash: resta Units inimigas sem gastar recurso todo turno — impede o oponente de montar board largo.
- Perfect Strike mata tokens Zaku/Corsica/League Militaire; Unforeseen Incident early contra rush.
- Indo 2º: não linkar Kira + Aile no turno 5 (não queimar EX); esperar o 6.
- White Kira = –2 na troca; Uso pode ir em token para fazer 3/2 e gerar outro token.

### Blue/Green Londo Bell (Red Zone Rogue, wt1GzbylQZw)
- Ordem do Nu Gundam: **Ra Cailum ativada primeiro** (–1 de dano na Unit Londo Bell pelo turno), depois Nu
  Gundam, depois Amuro (Link): luta (exila 3 Londo Bell do trash), cura 2 (green Amuro), Breach, ataca de novo. ✅ parcial
- Nu Gundam precisa de 3 cartas Londo Bell no **trash** → trocar Units cedo alimenta o combo.
- RX-78-2 (set 1): parear com 2+ outras Units = compra.

### Mobile Fighter / Shining (p0ndskumm r8p87TRqvTA; VinnyWinny 4Ud0CEQMErA; Red Zone upMrgUs7KZQ)
- Domon descarta Special Move para ativá-la de graça ✅; Cyclone volta pilotando MF ✅.
- **Descarte:** "quase sempre descarte a Shining Finger" (ela volta do trash); cuidado para não descartar Units
  demais — o deck tem poucas, e a Shining precisa de 2 MF no trash.
- **Ordem do combo:** baixar a Maxter (ou Rising) **antes** de parear Domon na Shining — senão a Cyclone Punch que
  volta do trash não tem MF para parear. Resultado: 2 Links por 5 recursos e 2 cartas da mão.
- **Ordem de gatilhos simultâneos:** resolver primeiro o efeito do Domon (dá –AP/dano) para que o efeito da
  Rising Gundam passe a ter alvo (Unit com ≤4 HP). (07/12: nenhum Special Move do GD05 reduz HP; a dependência
  real é rara. A ordem vale mais para efeito que pede Unit "danificada" depois de um efeito de dano.)
- Master Gundam + Master Asia: ao atacar, Master Asia dá 2 de dano; exilar 2 Special Moves do trash dá 5 no 1º
  card da área de escudos → 2 escudos (ou Base + escudo) num ataque.
- Darkness Finger: resposta imediata a uma Barbatos 1st Form despareada, antes que ela seja danificada e compre.
- Contra Blue/White: cuidado com Widespread Annihilation no turno de 6 recursos — não comprometer o board todo.
- Recursão de Command (pegar Special Move de volta do trash) é a única fonte real de vantagem de cartas do deck.

### Purple/Red Gjallarhorn/Tekkadan (VortexTCG, top 4 NTC; YsSNqjxOE5g)
- Ping de 1 em si mesmo + 1 no inimigo é o motor (Barbatos, Mikazuki ✅).
- Cartas com nome Gjallarhorn no **trash** ligam efeitos (Ryan car, Bael): 4+ no trash ampliam o alvo do ping.
- Indo 2º: usar o EX cedo para limpar uma Maxter antes do combo MF.

### Blue/Green Londo Bell — perfil (David Sustaita, R7o3Cgz4KF0)
- Perdeu partidas por **parear o Nu Gundam sem olhar o trash** (efeito exige 3 Londo Bell lá) — o bot precisa
  checar isso antes de jogar.
- Jogar agressivo e ganancioso; segurar o Link do Amuro se o Nu Gundam vem no turno seguinte.
- Contra MF: forçar a Darkness Finger cedo (é a resposta de custo 1).

### Blue/White Seed blockers (Garrett/Russ; 8J2sa3pGZj0)
- White Kira em bloqueador (Alfred) para atacar e matar um "weenie" sem levar dano.
- Overflowing Affection: jogar antes do turno 4 ou só depois do 7; não "pescar" cedo sem saber o matchup.

## Linhas por carta — GD01 (dono do projeto, 05/12/2026)

Linhas de referência das cartas mais usadas do pool GD01 (LR, R e staples). **Não são regras para o bot**: ele tem
de chegar nelas pela busca e pela rede, adaptando-se à partida. Servem para conferir, com a sonda
(`scripts/train/probe.mjs`), se ele chega.

**Princípio acima de todos**: decidir pela situação atual, não por roteiro. O bot não sabe o draw nem o que há nos
escudos, então tem de capitalizar os recursos de cada turno; ler o deck do oponente carta a carta (o que ele pode
fazer com os recursos que tem); calcular dano e recursos; e pensar na rota para a vitória vários passos à frente
(5 a 10, na prática de quem joga bem). No GD01 havia poucas Units com efeito: o meta girava em torno das cartas mais
usadas e de muitas **vanilla de custo baixo e AP alto** (daí o Zeon rush, que casa com o anthem do RX-78).

| Carta(s) | Linha | O que a sonda mede |
|---|---|---|
| Unforeseen Incident (ST01-014, 8 decks) e outros Commands de 【Action】 (Close Combat, Battle of Aces, Hawk, Witch and the Bride, Intercept Orders) | Se o oponente tem ataque que leva uma Unit importante ou bate no escudo, segurar o recurso em vez da jogada básica de baixar Unit, e usar no ataque dele: AP-3 salva a Unit; ataque com AP 0 não destrói o escudo | uso no turno do oponente e no atacante; fim de turno com a carta na mão e recurso aberto |
| Wing Gundam Zero (GD01-024) | Limpa campo (3 dano em todas as Units de Lv ≤ 5), mas **depois** de atacar com as Units fracas próprias, que o Deploy também mata | ataques antes do Deploy; Units inimigas × minhas destruídas |
| Deathscythe (GD01-025) + Duo (GD01-090) | Parear para ganhar recurso (+1 recurso rested) e First Strike | pareamento feito no turno em que era possível |
| Gundam RX-78 (ST01-001) + Amuro (ST01-010) | Anthem (+1 AP em todas as Units no meu turno) em decks agressivos de Units pequenas e ágeis (One Year War, misturado com Zeon) — parear **antes** de atacar ✅ | pareamento; ataques antes × depois dele; `gd01-rx78-anthem-antes-de-atacar` |
| Char's Zaku II (GD01-026 / ST03-006) + Char (ST03-011) | Linkado ganha High-Maneuver e ataca mesmo se for destruído: o ST03-006 destruído filtra o topo (vantagem de filtro) | ataques do Zaku linkado e quantos vão no jogador |
| Chump-block (leitura de 06/12) | Isolado, deixar a troca quando a Unit atacada leva o atacante (o bloqueador fica). Bloquear se: uma 【Action】 de dano termina o atacante depois do bloqueio ✅ (Battle of Aces); há ameaça maior do oponente; ou a leitura de vários turnos mostra que a Unit salva leva Base/Unit em seguida | `bloqueio-troca-em-vez-de-chump`, `bloqueio-salva-unit-valiosa`, `gd01-bloqueio-e-battle-of-aces` |
| Aile Strike (ST04-001) + Kira (ST04-010), Strike/Freedom com Amuro em verde/azul | Usar **blockers com cautela**; combinar as habilidades de Kira (AP-2 no ataque) e Amuro (rest) | pareamento; bloqueios em que o blocker sobrevive |
| Kshatriya (GD01-044) e Banshee (GD01-003), vermelho/azul agressivo | "Pingar" dano nas Units pequenas ou concentrar o dano de efeito numa Unit pesada para remover a ameaça | pareamento com Newtype |
| Corsica Base (ST02-016, limitada a 2 cópias) e Bases em geral | Substituir a Base **no próprio turno** para pegar um escudo para a mão gera vantagem; a Corsica ainda gera token Tallgeese (por isso foi limitada) | Bases jogadas no próprio turno, substituindo outra |
| Geral | Atacar antes de gastar recursos; não terminar o turno com recurso parado sem motivo (segurar para 【Action】 é motivo) | turnos em que jogou antes de atacar; recursos abertos no fim do turno |

## Regras do vídeo "10 Rulings" (EspiraTCG, oh85RpRKkCs) — conferir no motor
- [x] Burst é opcional (`legalActions` oferece `resolveBurstDecision activate:false`).
- [x] Limite de mão 10, descarte no fim do turno (`phases.ts`).
- [x] Unit e Piloto pareados se movem juntos (bounce leva os dois para a mão) — `engine/rulings10.test.ts`.
- [x] Não se troca Piloto de uma Unit já pareada — `engine/rulings10.test.ts`.
- [x] Substituir Unit com board cheio (6) manda ao trash **sem** contar como destruída (【Destroyed】 não dispara,
      Piloto vai junto) — `engine/rulings10.test.ts`.
- [x] Action step: o jogador em espera age primeiro; alternância sem pilha; fase final abre com action step antes
      do descarte de mão — `engine/rulings10.test.ts`. **Bug corrigido em 07/12:** depois de uma 【Action】 a vez
      ficava com quem jogou e o passe anterior do oponente continuava valendo, então o step fechava sem o oponente
      poder responder (regras 9-3/9-4: a vez passa e os passes precisam ser consecutivos).
- [x] Se atacante ou alvo sai durante o efeito de ataque/bloqueio, pula o action step (regras 8-2-4/8-3-5/8-4-2).
      **Bug corrigido em 06/12**: o motor seguia para Block/Action/Damage Step — o defensor podia bloquear com outro
      <Blocker> depois de o alvo morrer, e uma Unit devolvida à mão no Action Step ainda levava dano de batalha.
- [x] Gatilhos simultâneos: ativo ordena os seus, depois o em espera; Burst resolve primeiro; gatilho novo "fura a
      fila" — `engine/rulings10.test.ts`. **Corrigido em 07/12 (10-1-6-5):** os alvos de todos os efeitos da fila
      eram escolhidos de uma vez, sobre o estado anterior ao 1º; agora, se as opções de um efeito mudam depois que o
      anterior resolve, a escolha reabre. Os automáticos de outra carta entram na mesma fila (antes resolviam sempre
      primeiro) e o bot enumera as ordens (fila de 2–3).

## Calibração do simulador (tier lists Egman/Red Zone/Allonsyyy)
Tier lists do Egman são visuais (a transcrição não traz a posição de cada deck); usar os vídeos para conferir:
- GD03: Blue/Purple "best deck"; Blue/Red no topo.
- GD04: Red/White tier 1 consistente; Wing Zero presente desde o set 1.
- GD05: Victory Strike Freedom venceu ~5 regionais (Grand Pilot); Londo Bell e MF tier 1.
- GD06: Strike Freedom "tier 1, se não tier 0"; Blue Orb possivelmente o melhor; Justice tier 1; Nu Gundam tier 2.
