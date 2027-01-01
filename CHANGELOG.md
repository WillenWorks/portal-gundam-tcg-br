# Changelog

Novidades, correções e o que vem por aí no **Portal Gundam TCG BR** — pra você
acompanhar sem precisar ler código. Atualizado a cada versão relevante.

Versionamento [semver](https://semver.org/lang/pt-BR/) (`MAJOR.MINOR.PATCH`).
Enquanto estivermos na faixa `0.x`, o projeto ainda está fechando o escopo do
primeiro grande lançamento (`v1.0.0`) — esperem ajustes e coisa nova toda semana.

---

## [Não lançado]

_Nada ainda._

---

## [2.5.3] — 2027-01-01

**Simulador testado de ponta a ponta:** dois pilotos, dez decks campeões de torneio e mais de 100 partidas, casuais e ranqueadas.

### Simulador
- **Recarregar a página no meio da partida** não trava mais as suas jogadas. Antes, os primeiros cliques depois de recarregar eram ignorados sem aviso.
- **Ranqueada interrompida por uma atualização do site** continua ranqueada e conta no rating. Antes, ela voltava como casual.
- **Zero Coach** aberto não cobre mais o botão "Passar turno" em telas de notebook.
- **Partida online gasta bem menos dados:** cerca de 90% a menos, o que ajuda quem joga pelo celular.

### Veda e Stats
- **Um nome só por deck.** O mesmo deck aparecia com dois nomes porque cada site de torneio usa o seu, e os resultados ficavam divididos. Agora "Red / White MF" conta como Shining Gundam, "Strike Freedom Blockers" como Strike Freedom Gundam e "Purple / White Destiny" como Destiny Gundam. A página do deck mostra os outros nomes, e os endereços antigos levam para a página certa.
- **Stats:** decks de cores diferentes com o mesmo nome não são mais somados. O Strike Freedom azul e branco, por exemplo, fica separado do azul e vermelho.

### Estatísticas do simulador
- **"Vitória de quem começa"** agora conta quem começou de verdade. Antes, contava quem entrou primeiro na fila.
- **Decks pelo arquétipo** dos torneios (Strike Freedom, Shining, Nu…). O nome que você dá ao seu deck não aparece mais nas estatísticas públicas.
- **Cartas pelo código**, com Pilotos e Commands. As partidas antigas não têm essa informação, então a lista recomeça a partir desta versão.

---

## [2.5.2] — 2027-01-01

### Portal
- **Vídeo do YouTube nos artigos** volta a abrir: a política de segurança do site bloqueava o player. Ele agora usa o modo do YouTube que não grava cookies antes do play.

---

## [2.5.1] — 2026-12-31

**Filtros do catálogo** trazendo todas as cartas.

### Portal
- **Uma opção por série.** "SEED DESTINY" e "SEED Destiny", "∀ Gundam" e "Turn A Gundam" e outras apareciam duas vezes, cada uma com parte das cartas.
- **Keywords certas no filtro.** "Breach" agora traz também as cartas de GD07; "Deploy", "Attack" e os outros gatilhos trazem todas as coleções, não só GD07. Nome de Piloto e trait saíram da lista.
- "Ver cartas" da Zeta Gundam abria uma lista vazia. As páginas de série repetidas viraram uma só, e o endereço antigo leva para a atual.
- Os links "Ver cartas com esta keyword", nas Regras, levam à keyword certa.
- A página Novidades não mostra mais um bloco vazio no topo.

---

## [2.5.0] — 2026-12-31

**GD07: mais 22 cartas jogáveis.** Todas as cartas da Blazing Fist reveladas por completo até 31/12 já estão no simulador (74).

### Simulador
- **Cartas novas**: Gundam Ground Type, Ahead, GN-X III (A-Laws), Apsaras II, AGE-3 Fortress, AGE-FX, AGE-3 Orbital, Seravee, 00 Gundam, Seraphim, Cherudim, Ghirarga, Gundam Rose, AGE-2 Dark Hound, Burning Gundam (GD07-081), Jesta, Aina Sakhalin, Setsuna F. Seiei, Lockon Stratos (Lyle), Captain Ash, Nigel Garrett e Ptolemaios 2.
- **<Breach> não é dano de batalha.** Cartas que dizem "destroys an enemy shield area card with battle damage" (ST10-001, Strike Freedom, GD05-006, GD05-034, GD03-049, GD06-002, GD06-073 e GD06-089) não ativam mais quando quem destruiu o escudo foi o <Breach>. As que dizem só "with damage" seguem ativando.
- Ao olhar o topo do deck, a tela dizia "revele 1 Unidade (Zeon)/(Neo Zeon)" para qualquer carta. Agora a instrução vale para a carta em jogo, e dá para escolher duas quando o texto permite.

---

## [2.4.7] — 2026-12-31

**Revisão geral**: partida que travava, cartas da GD07 conferidas uma a uma e segurança em dia.

### Simulador
- **A partida não trava mais no fim do turno.** Quando um efeito de "no fim do seu turno" gerava outro efeito com escolha (parear um Piloto que tem 【When Linked】, por exemplo), o jogo parava e ninguém conseguia agir.
- **GD07 conferida com as cartas oficiais**: oito cartas vermelhas e duas brancas estavam como roxas; Apsaras I agora faz Link com a Aina Sakhalin; Mandala-Enjin Gokurakuojo e Marie's Memories podem ser jogadas como Piloto.
- **Kio Asuno (GD07-096)** funciona: AP+1 a cada 4 do seu Lv.
- **Moebius (GD02-011)**: o alvo é a carta que a Unit está batalhando (a Base ou o primeiro escudo), não qualquer escudo.

### Portal
- **Cartas de spoiler aparecem inteiras** na home, no catálogo e na página da carta. Antes saía o banner de divulgação cortado.
- Cor, bônus de Piloto e textos das cartas reveladas de GD07 corrigidos, e os artigos delas acompanham.
- Páginas de coleção: a mais nova vem primeiro, com tipo e descrição de verdade.
- Cor da carta em português, e a página do Comando mostra o Piloto que ele também é.
- Zero Terminal: a resposta da IA voltou a aparecer.
- Contato do site: anaheimhub.lab@gmail.com.

### Interno
- Dependências sem vulnerabilidade conhecida. Era o que deixava o CI vermelho, inclusive no PR automático do meta.
- A captura de dados troca de máquina também quando a etapa que lê o site não consegue conectar.
- Erros internos não vão mais para o visitante e passam a chegar ao Sentry.
- Análise do Zero System só para quem está na partida; limite de perguntas por minuto no chat.
- Spoilers: a cor é lida da moldura da carta, não pela IA.
- Teste do motor com decks aleatórios de todas as coleções no CI e uma rodada longa por semana.

---

## [2.4.6] — 2026-12-23

### Interno
- Um único admin, com e-mail recuperável. A mudança de e-mail prevista na 2.4.5 não teve efeito, porque havia duas contas de admin.
- Tarefa de manutenção `admin-conferir`, só leitura.

---

## [2.4.5] — 2026-12-23

### Portal
- **GD07 com nome e data**: Blazing Fist, lançamento em 29/01/2027.

### Interno
- E-mail da conta de admin apontado para anaheimhub.lab@gmail.com, para a recuperação de senha chegar nessa caixa.

---

## [2.4.4] — 2026-12-23

**Spoilers incompletos** fora da galeria e do simulador.

### Portal
- **Spoiler incompleto fica só no artigo**: carta revelada sem números ou efeito não entra mais na galeria, no deckbuilder nem no simulador; entra quando a carta completa sair.

### Interno
- Quando uma máquina do GitHub não alcança a VPS, o workflow é repetido sozinho em outra máquina.
- Correção de segurança em uma dependência (`hono`).

---

## [2.4.3] — 2026-12-22

**Calendário de 2027** e correção na data das coleções.

### Portal
- **Calendário de lançamentos** com as datas oficiais de Blazing Fist (GD07), Cosmic Crisis (EB02), Unicorn Awakening (ST15) e Astral Brightness (GD08).
- **Data das coleções** aparecia um dia antes para quem está no Brasil; agora mostra o dia certo.

### Interno
- A política de segurança do site deixa passar a medição do Google Analytics que estava sendo bloqueada.
- Zero System com os decks de torneio do GD06 coletados até 22/12.
- Correção de segurança em uma dependência dos gráficos (`es-toolkit`).

---

## [2.4.2] — 2026-12-22

**Rating na tela de resultado** e correções da ranqueada em beta.

### Arena
- **Rating no fim da ranqueada**: a tela de resultado mostra quanto você ganhou ou perdeu e o rating novo.
- **Falha do motor não mexe no rating**: partida encerrada por segurança, sem vencedor, contava como empate; agora não conta.
- **Partida sem vencedor** aparece como "Empate" (antes dizia "Você perdeu").

### Portal
- **Regras e FAQs por carta**: a regra cadastrada no painel ou importada passa a valer para a carta, em qualquer impressão, e aparece na página dela.

### Interno
- Sequência de abertura da partida em hooks próprios.
- Workflows esperam a VPS responder e repetem o envio de arquivos quando a rede falha.

---

## [2.4.1] — 2026-12-21

**Anúncio da ranqueada**: popup de novidade e selo de beta.

### Portal
- **Popup de novidade**: uma janela que cada navegador vê uma vez só, editável no Painel do admin. A primeira anuncia a ranqueada em beta.
- **Ranqueada marcada como beta** no lobby da Arena e no ranking, com link para o artigo "como funciona".
- **Versão no rodapé** agora acompanha a versão do site (estava parada em 2.2.0).

### Interno
- **Post avulso da ranqueada** (tarefa `post-avulso-ranqueada` da Manutenção da VPS): artigo no site, carrossel com 2 stories e Reel no Instagram.

---

## [2.4.0] — 2026-12-21

**Ranqueada e formato por temporada**: o simulador ganha fila ranqueada com ranking, e o site passa
a ter formato por temporada, com as coleções legais escolhidas pela equipe.

### Simulador
- **Ranqueada**: fila própria na Arena, só para quem tem conta, com rating Elo que começa em 1000 e muda mais rápido nas 10 primeiras partidas. A cada temporada nova, todo mundo é puxado para perto de 1000 e o ranking anterior fica arquivado. Ranking público em `/ranking`.
- **Fila casual e ranqueada separadas**: quem está numa fila só encontra quem está na mesma.
- **Status das cartas mais honesto**: carta com uma parte ainda não implementada ou aproximada aparece como **"Apta\*"**, e a página da carta mostra o que muda no simulador.

### Formato por temporada
- Cada temporada pode ter a sua lista de **coleções legais**. Sem lista, tudo continua legal; por enquanto nada mudou.
- O deckbuilder avisa quando o deck tem carta fora do formato. A ranqueada recusa esse deck, e o organizador de evento pode exigir o formato atual no check-in.

### Estatísticas
- **Fonte dos dados** no Stats: torneios reportados, eventos rodados no site, ou os dois.
- **Vitória contra cada arquétipo** na página da carta, a partir dos eventos rodados no site.

### Admin
- **Lixeira de cartas**: carta ou impressão ocultada pode ser restaurada.

### Interno
- CI mais rápido: as verificações rodam em paralelo, e o fuzz do motor só roda em PR que mexe no motor ou nas cartas (em push para `dev`/`main` roda sempre).

---

## [2.3.0] — 2026-12-21

**Blazing Fist à vista, Zero System e a comunidade em volta** — o simulador fecha todos os sets
lançados e já recebe o GD07 em prévia; o bot ganha o Zero System com rede treinada; o portal
ganha spoilers automáticos, artigos, guias, apoio da comunidade e o Discord.

### Simulador
- **GD07 em prévia**: as 52 cartas de Blazing Fist reveladas até 20/12 já funcionam no motor, para testar os spoilers antes do lançamento (29/01/2027). Cinco ainda têm uma parte "em revisão" no card (veja a página da carta). As demais entram conforme forem reveladas.
- **Todas as cartas no motor**: ST11–ST14 e GD06 (Stardust Trails, 130 cartas) entraram no simulador. Nenhum set lançado fica de fora.
- **Zero System**: o nível mais forte do bot joga com uma rede de valor treinada (GD01 e GD02), deduz as cartas escondidas pelas listas do meta e escolhe um deck que é counter do seu.
- **Mão de teste livre** e **partida livre contra o bot**.
- **Ritmo de mesa**: abertura com moeda e mulligan visível, começo de turno fase a fase, combate passo a passo e cada efeito no seu tempo.
- **Tela guiada pelo motor**: mão, pareamento, Commands, ataques e bloqueios vêm do menu de jogadas legais calculado pelo motor.
- **Pacote de sons Gundam** amarrado ao tempo das cenas.
- **FAQ do GD06**: todos os 60 Q&As oficiais têm teste, com ajustes de regra em transferência de dano, alvos obrigatórios e ativação de Command pareada.
- **Ajuste de regra**: num Piloto, "2 ou mais outras Units" não conta a Unit pareada com ele (McGillis Fareed, Shiro Amada).

### Deckbuilder
- **Arrastar e soltar**, **maybeboard** e **categorias personalizadas**, além das correções vindas do feedback dos testers.
- **Rating e curva** do deck na análise do Zero e no chat.

### Portal
- **Temporada GD06** aberta, com as telas de análise ainda em GD05 até haver listas suficientes.
- **Spoilers automáticos**: cada spoiler oficial que chega pelo Discord vira uma proposta — carta em prévia no catálogo, artigo com sinergias, arquétipos e cartas parecidas, e carrossel com stories no Instagram — publicada com um clique de aprovação. Carta revelada em japonês sai traduzida para inglês e português, e a versão em inglês, quando chega, substitui ou atualiza a japonesa.
- **Artigos**: hashtags, filtros, destaque na home, Boletim do Meta e Últimas notícias em seções.
- **Guias** fixos com artes prontas para o site e o Instagram.
- **Assistente de regras** em pt-BR, com as fontes de cada resposta.
- **Instagram**: carta da semana, torneios do Brasil, deck do mês e posts de artigos.
- **Apoie o Anaheim Hub**: patentes de apoiador, tags de usuário e mural em `/apoiadores`, em evidência na home e nos artigos.
- **Discord**: spoilers e anúncios automáticos, comando `/carta` e cargos de apoiador.
- **Vitrine de séries**: Gundam 0083 e Gundam ZZ.
- **Página "Sobre"** e o conteúdo de cada página já no HTML entregue pelo servidor.
- **Privacidade**: jogador pode pedir para ocultar o nome nos resultados; aviso de cookies para o Google Analytics.

### Desempenho, segurança e SEO
- Lista de torneios mais leve; o deck compartilhado busca listas parecidas no servidor.
- Site mais leve: monitoramento de erros menor e partes pesadas carregadas só quando usadas.
- Conferência de sessão mais rígida, validação de uploads e limites de uso no simulador online.
- Endereço de carta pelo código (`/cards/gd01-001`), canônico único por carta e deck, e páginas finas (perfis de jogador e torneios sem análise própria) fora do Google.

---

## [2.2.0] — 2026-10-12

**Operação Conexão & Apoio Comunitário** — Grande atualização com foco em resiliência do simulador, fluxo de segurança de contas (Google One Tap, reCAPTCHA Enterprise, e-mails transacionais e senhas fortes), novo módulo de Apoio Comunitário via Pix Nubank com insígnia de Apoiador e padronização visual completa dos rodapés da plataforma.

### 💖 Apoio Comunitário via Pix & Insígnia de Apoiador
- **Doações via Pix Nubank**: Modal interativa (`CommunitySupportModal`) com geração local do payload BR Code / EMV oficial, QR Code escaneável, chave Pix direta e chave copia-e-cola completa.
- **Insígnia de Apoiador (`<SupporterBadge />`)**:
  - Visitantes deslogados podem doar de forma ágil e anônima.
  - Pilotos autenticados podem confirmar sua doação com 1 clique, ativando instantaneamente o selo de Apoiador no seu perfil privado (`/profile`) e público (`/u/:username`).
  - Campo opcional de recado personalizado registrado junto à doação.
- **Mural Dinâmico de Apoiadores**: Integração com a base de dados (`/api/support/supporters`), honrando os apoiadores comunitários em tempo real.
- **Gestão Administrativa**: Moderação e concessão de insígnia de apoiador diretamente pelo painel administrativo (`/admin/users`).

### 📐 Rodapé Padronizado & Acesso Rápido
- **Componente Unificado (`AppFooter`)**: Padronização da identidade visual no rodapé de todas as telas, unificando o site público (`PublicShell`, `Home`) e o painel privado (`PortalShell`).
- **Botão de Acesso Rápido**: Atalho permanente "Apoie o Anaheim Hub" integrado no rodapé, permitindo abrir o modal de doação de qualquer ponto do sistema.
- **Links Institucionais**: Acesso direto a Regras pt-BR, Sistema VEDA, Termos de Uso, Política de Privacidade e contato oficial.

### ⚔️ Simulador — Resiliência de Carregamento & Anti-Travamento
- **Origem WebSocket Dinâmica**: Blindagem da função `socketOrigin()` para impedir vazamentos de `localhost` em produção, direcionando conexões WebSocket corretamente para a URL do servidor em qualquer ambiente.
- **Hidratação Híbrida (REST + Polling Fallback)**: Ao entrar numa partida contra bot ou jogador, o estado é imediatamente buscado via REST (`api.getSimulatorMatch`), permitindo carregar o duelo mesmo que a conexão WebSocket demore a apertar as mãos (*handshake*).
- **Tela Tática de Recuperação & Timeout**: Eliminação da tela de carregamento infinita — após 12 segundos sem resposta do transporte, uma interface de recuperação orienta o piloto a recarregar o estado, reconectar ou retornar em segurança ao hangar.

### 🛡️ Autenticação, Segurança & Recuperação de Contas
- **Google Identity Services**: Login e cadastro com 1 clique usando conta Google (`GIS`), associando perfil, avatar e e-mail sem expor credenciais.
- **reCAPTCHA Enterprise**: Proteção proativa contra bots nos formulários de acesso e criação de conta.
- **E-mails Transacionais com Resend**:
  - Confirmação de e-mail com token temporário seguro de 48 horas e tela amigável para reenvio caso expire.
  - Recuperação e troca de senha via link seguro por e-mail com URLs públicas calibradas para o domínio de produção.
- **Validador de Senha Forte**: Medidor visual em tempo real de entropia e segurança (mínimo de 8 caracteres, maiúsculas, minúsculas, números e caracteres especiais) implementado no cadastro e na redefinição de credenciais.
- **Páginas Legais**: Publicação das políticas oficiais de privacidade (`/privacidade`) e termos de serviço (`/termos`) em conformidade com as diretrizes do Google Cloud e LGPD.

---

## [2.1.0] — 2026-09-18

**Fase 3 "Ciclo v2.1"** — Terceira leva de expansão pós-Anaheim Hub: nova wave de cartas, contra-decks dinâmicos de IA, mais lore do universo Gundam, arena com 4 jogadores reais e inteligência preditiva de metagame. Fechado com uma rodada de saneamento técnico (Sprint 0/1, docs/debates 2026-09-18) antes de abrir a próxima wave.

### ⚔️ Simulador — Wave ST06, ST07 & ST08 (completos) + GD02/GD03 (parcial)
- **ST06, ST07 e ST08**: 100% cobertos no motor (todas as cartas com `EffectSpec` ou vanilla), incluindo suporte a mecânicas avançadas de **Tokens** e **Custos Alternativos de Deploy**. Gate de CI (`catalog:coverage:gate`) fechado para os 3 sets, mais ST01-05 e GD01.
- **GD02 e GD03**: autoria em andamento — governança de vocabulário de primitivas fechada (`content/primitives-claims.json`), mas cobertura carta-a-carta ainda incompleta (69 e 76 cartas sem `EffectSpec`/deferimento, respectivamente — ver `docs/_generated/coverage.md`). Não expostos a jogadores (sem deck fixo no seletor; `server/deckCoverageGate.ts` bloqueia em runtime qualquer deck de usuário que tente usá-las).
- Fuzz de regressão (`gundam:fuzz`) validado com 9.000 partidas focadas em Tokens/Custos Alternativos de Deploy (ST07/ST08, self e cross-pair) — 0 achados, motor estável.

### 🤖 Zero Pilot N4 — Counter-Decks Dinâmicos
- As 4 Personas táticas (Heero, Char, Amuro, Treize) agora montam dinamicamente arquétipos específicos para punir as fraquezas do deck do jogador em partidas de treino solo.

### 🌌 Universe Hub — Wave 2
- Expansão de lore para *Mobile Suit Gundam 00* (Anno Domini) e *Mobile Suit Gundam: The Witch from Mercury* (Ad Stella), com fichas técnicas e carrossel de cartas reais do catálogo.

### 🎮 Arena Multiplayer 4P
- Transição da tela de mock para engine real via Socket.io, com 4 assentos para **2v2 Tag Team** e **Battle Royale (Free-for-All)**.
- **Resiliência de reconexão**: timer de 45s por assento — socket caído além disso resolve sozinho (auto-pass) a decisão pendente da lane (bloqueio/alvo/etc.), fechando a janela de conluio em 2v2. Transporte de duelo agora é Socket.io exclusivo (fallback SSE removido do servidor e do cliente).
- QA manual com 4 sessões reais validou lobby, sincronização e entrada no duelo 1v1 embutido.
- **Em validação:** resolução completa de partida até o fim de uma lane (avanço de bracket, desempate, final), modo Battle Royale em uso real, chat/emotes ainda não passaram por QA dedicado.

### 🔮 Zero Foresight & Metagame Regional
- Simulação Monte Carlo (10.000 iterações) para projeção preditiva de Tier Shift por arquétipo, agora isolada num **Worker Thread dedicado** (timeout de corte de 2s, com fallback automático in-process se o worker não responder) — nunca bloqueia o event loop principal do Express.
- Painel geográfico de metagame (País → Estado → Cidade → Loja Parceira), com radar de cores, staple cards locais e alertas de anomalia regional — agora com **piso estatístico de amostra mínima (N≥30)** antes de emitir qualquer alerta, evitando falso positivo em praças com poucos dados.
- Validado com smoke test de integração contra Postgres real (`pnpm run test:smoke:regional-meta`, opt-in via `RUN_DB_SMOKE_TESTS=true`) — 4/4 testes verdes, cobrindo o agrupamento geográfico e o piso de amostra ponta a ponta.

---

## [2.0.0] — 2026-09-17

**Anaheim Hub v2.0 & Operação Zero System** — A maior atualização da história do Portal Gundam TCG BR! Uma virada de chave competitiva, estética e arquitetural: catálogo massivo expandido para 245 cartas autoritativas, formato Bo3 oficial com Sideboard, Motor Suíço para Lojas Físicas e a suíte completa de Inteligência Tática do **Zero System**.

### 🤖 Operação Zero System — Inteligência Tática & Copilot
- **Terminal Zero Central** (`/#/zero`): Console central de IA militar com telemetria tática, estatísticas globais e acesso ao RAG e análises.
- **Zero Coach In-Game HUD** (`ZeroCoachHud.tsx`): HUD colapsável em tempo real dentro do simulador exibindo:
  - *Threat Matrix*: cálculo exato de probabilidade (%) do próximo escudo do oponente conter um efeito Burst ativo.
  - *Sequencing Advisor*: recomendações de ordem tática de ativação de comandos antes de declarar ataque.
  - *Alerta Letal*: detecção matemática garantida de letal ofensivo e defensivo no turno corrente.
- **Zero Copilot no Deckbuilder** (`ZeroCopilotDrawer.tsx`):
  - *Análise Hipergeométrica*: cálculo de consistência de turnos 1 a 3 (probabilidade de abrir Unit Lv.1-2 e Piloto compatível), score tático 0-100 e curva de energia ideal.
- **RAG de Regras & 4 Personas Táticas**:
  - Consulta instantânea de regras oficiais com respostas orientadas por IA adaptadas ao estilo de 4 lendas: **Heero Yuy** (Frio/Objetivo), **Char Aznable** (Agressivo/Audacioso), **Amuro Ray** (Analítico/Sinergia) e **Treize Khushrenada** (Honra/Cavalheirismo).

### ⚔️ Simulador — Wave GD02, ST05, ST06 & Formato Bo3 com Sideboard
- **Ingestão Completa de Metadados**: 245 especificações autoritativas de efeitos indexadas no motor (`src/modules/simulator/content/_index/specs-signatures.json`), cobrindo GD01, ST01-ST04 e agora GD02, ST05 e ST06.
- **Formato Oficial Melhor de 3 (Bo3)**:
  - Suporte completo a partidas Bo3 competitivas no simulador.
  - **Interface Tática de Sideboard** (`SideboardModal.tsx`): Transição automática entre jogos com timer regressivo de 180 segundos, suporte a até 10 cartas no Sideboard e validação estrita de legalidade (50 cartas principais, máx. 2 cores, máx. 4 cópias).

### 🏆 Módulo de Torneios Avançado & Suíço LGS
- **Motor de Pareamento Suíço Automático** (`server/services/swissEngine.ts`):
  - Emparelhamento determinístico baseado em vitórias (3/1/0 pts).
  - Prevenção rigorosa de rematches e resolução inteligente de BYE para número ímpar.
  - Cálculo oficial de Tie-Breakers: **OMW%** (Opponent Match Win %) e **OGW%** (Opponent Game Win %).
  - Suporte a corte para Top Cut (Top 4 / Top 8 / Top 16).
- **LGS TV Display** (`LgsTvDisplayPage.tsx` na rota `/#/admin/lgs-tv/:tournamentId`):
  - Modo fullscreen de alto contraste projetado para TVs e telões em lojas físicas e eventos.
  - Exibição de mesas, confrontos, classificação e cronômetro de rodada oficial de 50 minutos.

### 🌌 Universe Hub & Módulo Editorial
- **Universe Hub** (`/#/series`): Imersão profunda no lore de Gundam com fichas técnicas, cronologia e cards relacionados da Wave 1 (*Mobile Suit Zeta Gundam* e *Mobile Suit Gundam SEED*).
- **Content Hub & CMS Editorial** (`/#/artigos` e `/#/admin/artigos`):
  - Sistema de publicação de artigos com suporte a cards interativos (`[[GD01-001]]`) e decks embutidos.
  - Gerador de capas com IA (estética Nano Banana / Blueprint Militar).
- **Pastas de Coleção (3D Binders)** (`/#/fichario/:id`): Exibição e compartilhamento visual de binders com tags de troca e desejo.
- **Apoio Comunitário via Pix** (`DonateModal.tsx`): Suporte direto da comunidade para sustentabilidade dos servidores, com chave Pix de cópia rápida e mural de patronos.

---

---

## [1.3.0] — 2026-09-14

Wave **GD01 "Mobile Suit Gundam Unicorn"** chega jogável em todas as modalidades do simulador, com suporte ao deck do próprio jogador em qualquer uma delas — e 2 bugs reais de motor corrigidos na wave.

### 🎮 Simulador — GD01 liberado + deck próprio em toda modalidade
- **ST01, ST02, ST03, ST04 e os 4 decks de teste de GD01** (Federation Vanguard,
  Zeon Legion, Newtype Corps, Sleeves Uprising) agora aparecem no seletor de
  deck da Fila Online, Convite Direto, Treino Solo e Arena Multiplayer.
- **Deck do seu próprio Hangar** pode ser usado em qualquer modalidade — a
  linha do deck aparece verde (jogável) ou vermelha (tem carta sem cobertura
  no motor) na lista; se você insistir num deck vermelho, a tela mostra a
  mensagem com o motivo exato (quais cartas faltam) em vez de deixar a
  partida travar.
- Removido o kill-switch que mantinha GD01 restrito ao Treino Solo — o gate
  de cobertura (`validateDeckPayload`) continua sendo a única defesa real
  contra carta sem regra implementada, tanto pra deck fixo quanto pra deck
  próprio.

### 🐛 Correções — Burst de 8 cartas de GD01 (incluindo Banagher Links)
- `hasBurst: true` sozinho não bastava: sem um `EffectSpec` de gatilho
  "Burst" cadastrado pra carta, ela nunca virava elegível pra decisão de
  Burst — quebrava como Shield e ficava presa no trash pra sempre, mesmo
  tendo Burst impresso. Corrigido em **Banagher Links, Marida Cruz, Dearka
  Elthman, Guel Jeturk, Elan Ceres, Citizens Take a Stand!, Midair
  Modifications e Kusanagi**.

### 🧹 Organização interna
- Documentação de desenvolvimento consolidada num manual único
  (`docs/MANUAL_DESENVOLVIMENTO.md`) — histórico completo do projeto,
  arquitetura do motor, processos e pendências conhecidas num só lugar.
- Arquivos de processo/sessão (transcrições de debate entre IAs, planos de
  sessão avulsos) saíram do controle de versão — continuam no ambiente local
  de quem os gerou, sem poluir o repositório.

---

## [1.2.0] — 2026-09-09

Grande reformulação da identidade temática e experiência do portal: **Anaheim Hub** (Laboratório Tático & Engenharia de Combate · Gundam Card Game BR).

### 🛰️ Anaheim Hub — Identidade Temática & Visual
- **Novo Posicionamento**: O portal agora adota a identidade temática do **Anaheim Hub**, o centro de excelência em engenharia e tática Mobile Suit.
- **Hangar da OZ (Deckbuilder)**: Linha de montagem e calibração de decks com telemetria tática, curvas de recursos, análise de sinergias e verificação de conformidade em tempo real.
- **Arsenal Aberto da OZ (Decks da Comunidade)**: Projetos de combate compartilhados pelos pilotos da comunidade para estudo, benchmarking e calibração de metagame.
- **Sistema VEDA (Estatísticas & Metagame)**: Terminal quântico de inteligência tática que processa a telemetria das cores, expansões e resultados consolidados de campeonatos oficiais.
- **Arena Asticassia (Simulador de Combate)**: Centro de duelos com **Duelo Oficial Asticassia** (matchmaking online), **Duelo com Amigo** (convite direto) e **Simulação de Treinamento Asticassia** (solo contra IA com heurística completa e MCTS).
- **Arquivo Central Anaheim (Catálogo)**: Registro técnico de blueprints, especificações de Mobile Suits, Pilotos, Comandos e Bases com filtros avançados.
- **Navegação & UI**: Menu superior e lateral modernizados, acesso a Novidades via ícone tático e rodapé institucional padronizado.

---

## [1.1.0] — 2026-09-08

Grande atualização trazendo o **Modo Solo (Treino contra o Bot)**, telemetria completa de partidas e infraestrutura otimizada no **Render**.

### 🤖 Modo Solo — Treino contra o Bot
- **Treino Individual no Simulador** (`/#/simulador/treino` ou pelo menu lateral "Treino Solo") — agora você pode praticar suas estratégias a qualquer hora sem depender de outro jogador online.
- Escolha entre os Starters **ST01 a ST04** e encare o bot com tempos de resposta naturais e interface imersiva.
- **Múltiplos Níveis de Dificuldade**:
  - **Fácil**: Ideal para aprender as regras básicas do jogo.
  - **Normal**: Executa a política heurística determinística completa com avaliação tática de campo.
  - **Difícil**: Executa busca em árvore de Monte Carlo (MCTS) antecipando turnos e respostas de combate.

### 📊 Telemetria de Partidas e Histórico
- **Auditoria de Partidas (`SimulatorMatchLog`)**: Cada turno, ação, tempo de jogada, deck e resultado (amistoso, rankeado ou treino) agora é registrado com segurança no banco de dados.
- Base essencial para geração de estatísticas reais de metagame e análise de balanceamento de cartas.

### 🧠 Pipeline de Machine Learning (em Dev)
- **Extração Automatizada de Datasets** (`pnpm train:dataset-from-logs`): Script para anonimizar e formatar as partidas disputadas em tensores de treinamento.
- **Proteção e Estabilidade em Produção**: O modo de treino em produção utiliza exclusivamente a política heurística segura. A inferência de rede neural fica restrita ao ambiente de desenvolvimento (`dev`) para treinos e baterias de testes práticos antes de qualquer promoção.

### ☁️ Infraestrutura & Conformidade com o Render
- Otimização do backend da API no **Render** (`render.yaml`), integrando um runner assíncrono nativo para o bot de modo solo sem exigir workers adicionais.


### 🛠️ Ajustes
- **Preview de layout do simulador** (`/#/simulador/preview-layout`) agora abre
  também em produção. É uma ferramenta interna de visualização — só dados de
  exemplo, sem login — usada pra iterar o visual do tabuleiro e ilustrar os
  tutoriais de Regras. Fica liberada no navegador ao abrir o link uma vez com
  `?preview=1` no fim.
- **Simulador no mobile** — o tabuleiro não corta mais as laterais em telas de
  celular (retrato e paisagem): a escala deixa de forçar um tamanho "confortável"
  que estourava a tela e passa a caber por inteiro, e a proporção fixa 16:9 do
  canvas é solta abaixo de 1024px pra usar toda a altura disponível.
- **Animações de setup** (embaralhar / comprar mão / mulligan / montar escudos)
  passam a usar o tamanho real das cartas do tabuleiro, em vez de um tamanho fixo
  pequeno que quase não aparecia.

---

## [1.0.0] — 2026-09-06

Primeiro lançamento numerado como **1.0**. Catálogo, deckbuilder, rulings e
simulador (ST01–ST04) fechados; rede em tempo real e overhaul visual do
simulador entregues.

### 🎴 Deckbuilder
- **Curva de nível das Units** — gráfico novo na aba Estatísticas (Lv.1–5 e "6+"),
  clicável pra ver as cartas de cada nível.
- **Mão inicial** ganhou a chance de abrir com pelo menos 1 Unit de nível baixo
  (Lv.1–3) — cálculo hipergeométrico, junto com a de custo baixo.
- Seleção de **capa/estilo visual do deck** subiu pra logo abaixo do nome/Salvar.

### 🌐 Cartas em português
- **Texto de efeito das cartas dos Starters ST01–ST04 traduzido pra pt-BR** —
  keywords (`[Deploy]`, `[Burst]`, `<Blocker>`…) e nomes/atributos ficam em
  inglês, só a explicação é traduzida. Aparece no catálogo e no inspetor do
  simulador (com alternância PT/EN quando os dois textos existem).

### 🎮 Simulador — Waves ST03 e ST04 jogáveis
- **ST03 "Zeon's Fangs"** (Sinanju / Unicorn / Full Frontal) e **ST04
  "Aile of Justice"** (Strike Gundam / SEED / Kira & Athrun) — as 32 cartas
  únicas jogáveis no motor, com efeitos, tokens e habilidades.
- Novos padrões de efeito cobertos: revelar cartas do topo do deck, deploy
  gratuito de Unidade da mão, gatilho **【Destroyed】** (dentro e fora de combate),
  concessão temporária de alvo, proibição de ataque no turno, prevenção de dano
  condicional.

### ✨ Simulador — visual e ergonomia (Feedback da comunidade)
- Tabuleiro **sem barra de rolagem** em qualquer resolução (Full HD, ultrawide,
  notebook, mobile landscape), câmera mais inclinada estilo Master Duel, cartas
  e números maiores.
- **Fim do botão de "olho"** — clicar no corpo da carta abre o inspetor.
- Dano da Base no canto, **recursos idênticos empilhados** (`x3`, `x5`) sem
  scroll horizontal, seta de ataque mirando a Base/Escudos no lado certo,
  banner de fase/ação sem cortar texto.
- Bandejas de Exílio/Descarte com largura controlada, fecham clicando fora.
- **Microinterações**: compra de carta, embaralhamento, mulligan, revelação de
  escudo, deploy (leve/pesado por custo), avanço de ataque.

### 🔌 Simulador — rede em tempo real
- Servidor **Socket.io** rodando ao lado do SSE, com salas por partida,
  reconexão com backoff e telemetria de ping.
- **Convite direto por link** ("Jogar com um amigo" → código `GC-####`).
- Cliente do simulador migrado pro Socket.io com fallback automático pro SSE.

### 🛠️ Bastidores
- Pipeline de tradução automatizada com validação de tokens
  (`scripts/translate-card-effects.mjs`).
- Ferramentas de desenvolvimento: enumerador de ações legais, self-play,
  fuzzing de regressão, servidor MCP do motor, CI.

### ⚠️ Limitações conhecidas (próxima etapa)
- O transporte **Socket.io** ainda não foi promovido a produção — o SSE segue
  como caminho padrão até a validação de rede com 2 jogadores reais em
  máquinas/redes diferentes.
- Matchmaking **ranqueado** aceito no protocolo, sem fila própria ainda.
- 【Destroyed】 direcionado que pausa e efeitos de dano a múltiplos alvos
  (coleções GD/EB) — no backlog.

---

## [0.9.0] — 2026-09-04

Primeira versão numerada do projeto. A partir daqui, toda atualização relevante
entra aqui. Esta entrada também documenta, de uma vez, tudo que já estava de pé.

### 🎮 Simulador — agora dá pra jogar uma partida completa
- **Mulligan interativo**: cada jogador compra 5, decide manter ou trocar a mão
  (uma vez, na ordem oficial), com revelação de quem joga primeiro.
- **Jogo remoto entre 2 jogadores**: fila de pareamento, motor 100% server-side,
  timer de turno, W.O. por abandono, reconexão automática com aviso na tela e
  **persistência real** — a partida sobrevive a queda de conexão, restart do
  servidor ou deploy no meio do jogo.
- **Motor de regras** cobrindo o ST01 e o ST02 ponta a ponta: as 5 fases de
  turno, as 5 etapas de combate, todas as 8 keywords oficiais (Blocker, First
  Strike, High-Maneuver, Breach, Suppression, Support, Repair, Once per Turn),
  pareamento de Piloto, Burst, efeitos 【Deploy】/【Attack】/【When Paired】/
  【During Pair】/【Activate】, dano em Base/Shield, deck-out.
- **Visual "Nível Arena"**: tabuleiro 3D com o campo do oponente espelhado,
  cartas com borda suave e identidade visual própria, ações de atacar/ativar/
  bloquear direto no canto da carta, inspetor de carta lateral, log de batalha.

### 📚 Catálogo de cartas
- Mais de 1.800 cartas cadastradas (1.000+ modelos únicos) em 22 coleções,
  com arte oficial, filtros por cor/custo/tipo/trait/keyword e busca.
- 90 rulings oficiais traduzidas pra pt-BR, organizadas por fase/keyword.

### 🛠️ Deckbuilder
- Montagem de deck com validação das regras oficiais em tempo real (50+10,
  limite de 2 cores, 4 cópias por carta).
- Estatísticas automáticas: curva de custo, distribuição de cor/tipo,
  histogramas de AP/HP das Unidades.
- Chance de abrir mão inicial boa (cálculo hipergeométrico), com prévia visual
  de mão simulada.
- Importar/exportar decklist em texto e gerar imagem da lista pra compartilhar.

### 📁 Coleção pessoal
- Pastas (binders) pra organizar sua coleção física/digital, com arrastar-soltar
  e preview em galeria.

### 🏆 Torneios e eventos
- Cadastro de torneios e eventos hospedados, com rodadas, confrontos e
  participantes.

### 🔐 Conta e administração
- Login por email/senha ou Google.
- Painel admin completo: cartas, coleções, rulings, traits, temporadas,
  eventos — tudo editável sem mexer em banco.

### Histórico anterior ao versionamento formal
Antes desta versão o projeto não tinha número oficial — essas são as marcas
registradas nos docs internos ao longo do caminho:
- **v0.4.1** — correção do seed do Prisma em ambiente ESM.
- **v0.4.0** — primeira API real (Prisma em runtime), autenticação com papéis,
  múltiplos decks por usuário.
- **v0.3.0** — persistência local alinhada ao Prisma, CRUD do admin pra
  cartas/rulings/eventos.
- Antes disso: protótipo navegável inicial do portal.

---

## Como ler este arquivo

- **🎮 Simulador** / **📚 Catálogo** / **🛠️ Deckbuilder** / **📁 Coleção** /
  **🏆 Torneios** / **🔐 Conta** — a área do produto que mudou.
- **Em validação** — já está no ar, mas ainda sendo testado antes de chamar de
  "pronto".
- **No radar** — ainda não começou, é a direção planejada.
