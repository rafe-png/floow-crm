# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project: floow CRM

Internal CRM for Floow Digital (B2B sales for confecções atacadistas). Team of 2: 1 SDR + 1 Closer.

## Stack

- Next.js 16 (App Router, Turbopack) + React 19 + TypeScript
- Supabase (Postgres + Realtime) for persistence
- Tailwind CSS v4 (dark theme, brand yellow `#f5c518`)
- `@dnd-kit` for kanban drag-and-drop
- `lucide-react` for icons (note: v1.x — `Instagram` icon doesn't exist, use `AtSign`)
- `date-fns` (ptBR locale) for date formatting

Env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local`.

## Commands

- `npm run dev` — dev server with Turbopack
- `npm run build` — production build (use to validate before reporting done)
- `npm run lint` — ESLint (React 19 strict rules enabled — no setState in effect bodies, no ref access during render)
- `npx tsc --noEmit` — typecheck only

## Architecture

**Single source of truth = Supabase Postgres.** UI is a projection of `leads.status`. Realtime subscriptions sync changes between SDR and Closer without polling.

### Data model

- `leads` — central table. Status enum drives the kanban column. Triggers in Postgres append to `lead_events` on every status change (cannot be bypassed by client).
- `lead_events` — append-only history. UI never inserts directly; it reads to render the timeline.
- `user_goals` — one row per owner (SDR / Closer). For SDR the `daily_goal`/`weekly_goal` mean appointments scheduled; for Closer they mean deals won.

### Phase 2.1 schema additions

`leads` has fields for B2B qualification:
- Decisor / empresa: `cargo`, `empresa`, `instagram`
- Qualificação (enums): `estoque`, `historico`, `estrutura`
- BANT (enums): `bant_budget`, `bant_authority`, `bant_need`, `bant_timing`
- Agendamento: `data_agendamento`, `google_event_id`, `google_calendar_id` (last two unused until Phase 2.4)

### Frontend layout

- `app/layout.tsx` wraps everything in `<AppShell>` which provides:
  - `LeadsProvider` — single `useLeads()` subscription shared via context (`useLeadsContext()`). Pages never call `useLeads()` directly to avoid duplicate realtime channels.
  - `<Sidebar />` — fixed left, hover-expand (16px → 224px). Mobile: `<MobileBottomNav />` instead.
- Routes:
  - `/` → Dashboard (KPIs, funil, próximas reuniões)
  - `/kanban` → Kanban board
  - `/agenda` → Placeholder (built in 2.3)
- `<TopBar>` is rendered per-page (not in layout) so each page sets its own title. It reads leads from context and shows SDR + Closer goal gauges.

### Conventions

- All UI text in pt-BR.
- Dark theme always. Background `#0a0a0a`. Brand accent `#f5c518` (hover `#ffd633`). Status badges use Tailwind hue/10 + hue/30 borders.
- Optimistic updates with rollback in `useLeads.updateLead`. Snapshot before patch, restore on Supabase error.
- Drag-and-drop: card is the drag handle (whole card). For nested interactive elements (WhatsApp link), stop both `onClick` AND `onPointerDown` to prevent drag activation.
- Brazilian phone → wa.me link via `whatsappLink(telefone)` helper in `lib/types.ts`. Defaults to country code 55 if not provided.

### React 19 gotchas this codebase respects

- Never `useRef(createClient()).current` — refs aren't allowed during render. Use a module-level singleton (`getSupabase()`).
- Never `setState` synchronously inside `useEffect` for prop syncing. Use `key={lead.id}` on the parent to force remount instead.
- LeadDetailsPanel is rendered only when `selectedLead` exists, with `key={selectedLead.id}` — guarantees fresh state per lead.

## Migrations

SQL migrations live in `supabase/migrations/`. They are applied manually via Supabase SQL Editor (no CLI workflow yet).

- `075` — **estrela de PRIORIDADE manual** (`leads.prioridade` boolean default false + índice parcial). Lead estrelado é ranqueado **sempre no TOPO da sua coluna/etapa** no kanban (CRM + extensão), inclusive dentro de cada faixa de temperatura da Entrada. Toggle no `LeadCard` (cabeçalho, card estrelado ganha borda/ring amarelo) e no `LeadDetailsPanel` (botão `Star`); ordenação star-first no `Board` (todas as colunas), `EntradaColumn` (por faixa) e na lista por etapa da extensão (`content.ts`, item ganha ⭐). Não altera status (não dispara evento); RLS de UPDATE de `leads` já cobre. Extensão **v0.8.6**.
- `074` — **integração API4COM (ligação por TELEFONE/PSTN) POR USUÁRIO** (Fase 5, EM CONSTRUÇÃO): tabela `team_api4com` (team_member_id → `access_token`, `extension`/ramal, `webhook_registered`). RLS **sem policy** (só service_role — mesmo padrão da `team_zapi`; token é segredo, não vaza pro client). Objetivo: SDR/Closer clica um botão no CRM **e** na extensão → origina ligação telefônica real (melhorar taxa de atendimento baixa do WhatsApp). Cliente server em `lib/api4com/client.ts` (`originateCall` `POST /calls/`, `registerWebhook` `PATCH /integrations` v1.8 eventos channel-answer/channel-hangup, `getSipConfig` gateway `sippulse` p/ webphone, `toE164`; auth = header `Authorization: <token>` SEM "Bearer"; base `https://api.api4com.com/api/v1`). É **click-to-call com ponte**: a API toca o ramal do vendedor (webphone) primeiro, ele atende automático, e só então disca pro lead — logo o webphone PRECISA estar online (senão HTTP 424). Decisão do Rafe: **webphone EMBUTIDO no nosso CRM+extensão** (via `libwebphone`/SIP, não a extensão da API4COM), botão nos 2 lugares. Config em **Configurações → Usuários** (expander "Telefone/API4COM" por membro SDR/Closer; `/api/team/api4com` GET mascarado / POST upsert + registra webhook; admin guard). Webhook de status (não assinado pela API4COM → proteger com `?token=API4COM_WEBHOOK_SECRET`, `/api/webhooks/*` já é público no middleware) grava na timeline `lead_events` tipo `'ligacao'` + reaproveita a infra de gravação (`recordUrl` → bucket `call-recordings` das migs 059/060). Pendente: rota de originar, handler do webhook, webphone embutido (CRM depois extensão), e conta/token real (trial grátis). Preço ~R$170–210/usuário/mês, minutos ilimitados.
- `069` — **status dos ANÚNCIOS**: tabela `meta_ads` (ad_id → adset_id, campaign_id, name, effective_status), via `fetchAdMeta` (endpoint `/ads`). Faz o filtro "Só ativas" do painel Campanhas **cascatear nos 3 níveis** (campanha ativa → conjuntos ativos → anúncios ativos). Maps `statusByAd` na página; `childPass` filtra filhos quando o filtro de status está ativo.
- `068` — **status + orçamento dos CONJUNTOS** (adsets): tabela `meta_adsets` (adset_id → campaign_id, name, effective_status, daily_budget/lifetime_budget em reais), via `fetchAdsetMeta` (endpoint `/adsets`). Em contas **ABO** o orçamento mora no conjunto, não na campanha — por isso a coluna Orçamento do painel aparece no nível conjunto.
- `067` — **status + orçamento das CAMPANHAS**: tabela `meta_campaigns` (campaign_id → name, effective_status, daily_budget/lifetime_budget), via `fetchCampaignMeta` (endpoint `/campaigns`). Alimenta o filtro de status (Ativas/Pausadas) e as bolinhas no painel Campanhas. Orçamento aqui só em CBO.
- `066` — colunas de **match do CAPI** na `leads`: `fbc`, `fbp`, `client_ip_address`, `client_user_agent`. O webhook já colava esses campos (da ponte de clique) no lead, mas sem as colunas o INSERT falhava silenciosamente (clique marcado como `used` e lead não criado). fbc/fbp = cookies do Pixel (match forte no CAPI).
- `065` — **gasto da Meta por CAMPANHA/CONJUNTO/ANÚNCIO**: tabela `meta_campaign_spend_daily` (day + ad_id → campaign/adset/ad id+name, spend/leads/impressions/clicks), preenchida por `/api/meta/sync` via `fetchDailyCampaignInsights` (insights `level=ad` com campos do pai). Base do painel **Campanhas** (`app/campanhas/page.tsx`, `buildCampaignReport`): cruza funil do CRM (por `campaign_id`/`utm_campaign`) × gasto Meta → CPL/CAC/ROAS por campanha. Convenção de código do anúncio: `[PREFIXO+num]` (ex. `[MT08]`), prefixo de 2 letras = canal (IG/WA/FB/MT em `canalForCode` no webhook + `CANAL_LABELS`). RLS leitura=autenticado/escrita=service_role + realtime.
- `064` — **tracking de ads estilo UTMIFY** (a LP `floowdigital.com.br/lp` divide leads entre 3 SDRs, quebrando a atribuição nativa da Meta). Adiciona a `leads`: `canal`, `utm_source/medium/campaign/content/term`, `campaign_id`, `adset_id`, `ad_id`, `fbclid`. Cria tabela `ad_clicks` (ponte de clique: `click_id` pk no formato `ck_...`, `cod`, `canal`, utm_*, ids de campanha/adset/ad, `fbc`/`fbp`/`fbclid`, ip, user agent, `used` bool). RLS **sem policy** (só service_role). Fluxo: LP gera `click_id`, POSTa os dados pra `/api/track/click` (público+CORS, em `PUBLIC_PATHS` do middleware) → grava em `ad_clicks`; a LP põe `[código]` + `#ck_...` na mensagem do WhatsApp. O webhook (`app/api/webhooks/whatsapp`) extrai o `ck_`, busca a linha em `ad_clicks`, **enriquece** o lead novo com os campos de tracking e marca `used=true` (degrada sem quebrar se a busca falhar — a entrada do lead continua sendo só a mensagem com `[código]`, inalterada). Página **Campanhas** (`app/campanhas/page.tsx`, admin-only, item na Sidebar) cruza isso: KPIs (investido/leads/qualif/vendas/ROAS/CAC) + tabelas Por canal (`buildCanalStats`), Por campanha (`buildCampaignStats`) e Por criativo (`buildCreativeReport`), com `PeriodPicker`. **CAPI (envio de qualificados/vendas de volta pra Meta) foi construído mas está DORMENTE** — migração 061 não rodada, env vars não setadas.

- `001_init.sql` — core schema, triggers, RLS, realtime
- `002_phase2_b2b.sql` — B2B fields, Closer goals
- `012` / `014` — funil status enum: adiciona `qualificado` e `em_agendamento` (ordem: qualificado → em_agendamento → reuniao_agendada → …)
- `015` — vincula `team_members.email` às contas de login (usado pra identificar o usuário logado)
- `017` — `leads.reuniao_realizada_em` (gatilho: sai de reuniao_agendada p/ ganho/perdido/follow_up) + `leads.criativo_codigo` (int, rastreio de anúncio). Estende `set_status_timestamps` e faz backfill via `lead_events`.
- `019` — `ad_investments.leads_ads` (leads/mensagens dos anúncios por período, entrada manual; base do custo por lead).
- `020` — garante realtime de `ad_investments` (publicação + replica identity full).
- `021` — `leads.origem` ('manual' | 'whatsapp') pra rastrear leads que entraram pela integração.
- `024` / `025` — etapa **`sem_resposta`** (pulmão de recontato, não-descarte) no enum (024, sozinha) + RLS liberando o SDR (025). Auto-move: Vercel Cron diário (`vercel.json` → `/api/cron/stale-leads`, 9h UTC) move leads parados em `qualificado` (Entrada) há > `STALE_LEAD_DAYS` (=7) dias pra `sem_resposta`. **Regra: nunca move quem TEM Instagram** (`hasInstagram` = campo preenchido, ≠ `-`) — leads com Instagram são pré-qualificados e não devem cair pra Sem resposta (aplicado nas 2 queries: Entrada e Pré qualificado). Rota protegida por `CRON_SECRET` (Authorization Bearer, ou `?token=`); usa service_role. Middleware libera `/api/cron`. SDR recupera arrastando de volta.
- `022` / `023` — etapa **`desqualificado`** no enum (022, rodar sozinha) + coluna `leads.motivo_desqualificacao` (text) e RLS liberando o SDR a desqualificar (023). Popup de motivo em `DisqualifyDialog`; motivos em `MOTIVO_DESQUALIFICACAO_LABELS`; relatório "Motivos de desqualificação".
- `018` — papel "Gestor de tráfego" (`team_members.role` aceita 'Trafego'; helper `app_is_traffic()`), insere Eduardo (eduardo@floowdigital.com), e cria `ad_investments` (investimento de ads por período, trava de sobreposição via EXCLUDE gist, RLS leitura=autenticado/escrita=admin+trafego). Rodar DEPOIS da 016.
- `038` — **gasto da Meta POR CRIATIVO**: tabela `meta_creative_spend_daily` (day + criativo_codigo → spend/leads/impressions/clicks), preenchida por `/api/meta/sync` via `fetchDailyCreativeInsights` (insights `level=ad`). ⚠️ O código do criativo sai do **último número do NOME DO ANÚNCIO** na Meta (`creativeCodeFromAdName`): `add_video_08`→8, `add_video_AD_30`→30, `contratação`→ignorado. Se renomearem os anúncios sem número, o gasto deixa de ser atribuído. Base do "Relatório de criativos" (`buildCreativeReport`) que cruza gasto Meta × resultado do CRM (`leads.criativo_codigo`) pra CPL/CAC/ROAS por criativo.
- `052` — **excluir lead = exclusivo do admin** (RLS delete de `leads` passou de `app_is_admin() or app_owns_lead(...)` pra só `app_is_admin()`). UI já era admin-only (botão gated por `isAdmin` no `LeadDetailsPanel`/`MeetingModal`); agora vale no banco também. **Confirmação forte**: excluir exige digitar `EXCLUIR` (prompt), não só OK. ⚠️ Ainda é HARD delete (FK cascade apaga histórico) — soft-delete/lixeira foi oferecido mas não escolhido.
- `051` — **pastas (estilo Drive) na Biblioteca de Materiais**: tabela `materiais_folders` (name, `parent_id` self-ref on delete cascade) + `materiais.folder_id` (on delete set null). RLS read=auth/write=admin + realtime. UI em `app/materiais/page.tsx` (`Biblioteca`): navegação por pasta (breadcrumb), "Pasta"/"Material" (admin), upload cai na pasta atual, excluir pasta só se vazia. Substituiu o agrupamento por `categoria`.
- `050` — **SDR/Closer só edita lead que é DELE** (dono). O `using` da policy de UPDATE de `leads` passou de `authenticated` (qualquer um editava qualquer lead) pra `app_is_admin() or app_owns_lead(sdr_responsavel, closer_responsavel)`. `with check` mantém a trava da zona do Closer (lista = `SDR_STAGES`). Corrige furo com 2+ SDRs (Mariana/Celine). **Relatórios** viraram **admin-only** (sidebar dentro do bloco admin + guard em `app/relatorios/page.tsx` — sem migração).
- `049` — **integração WhatsApp/Z-API POR USUÁRIO** (sai do env pro banco): tabela `team_zapi` (team_member_id → whatsapp_number + instance_id/token/client_token). RLS **sem policy** (só service_role lê/escreve — segredos não vazam pro client). Gerenciada em **Configurações → Usuários** (expander "WhatsApp/Z-API" por membro; `/api/team/zapi` GET status mascarado / POST upsert, admin guard). Webhook (`sdrForNumberDB`) roteia lead pelo número do banco (fallback env `WHATSAPP_NUMBER_MAP`→default); `send-audio` (`instanceForSdrDB`) pega a instância do banco (fallback env `ZAPI_INSTANCES`). Onboarding de SDR novo agora é 100% pelo formulário (sem editar env/redeploy). Nome do membro tem que casar em tudo.
- `048` — **`playbooks.tipo`** (`documento` | `mapa_mental` | `organograma`) separa as **3 guias** da página de Playbooks, cada uma com **editor visual próprio** (admin edita; RLS herdada de 046):
  - **Documentos** = editor **Notion/WYSIWYG** (`components/playbooks/NotionEditor.tsx`, BlockNote `@blocknote/*`, dict pt, menu "/"); importa/**exporta Markdown** (round-trip via `tryParseMarkdownToBlocks`/`blocksToMarkdownLossy`) → guarda Markdown em `conteudo` e o leitor segue `components/playbooks/Markdown.tsx` (react-markdown). Carregado via `next/dynamic` `ssr:false`. Toggle **Notion ⇄ Markdown** (o markdown cru é escape hatch pra fidelidade total — ex.: blockquotes do script).
  - **Mapa mental** e **Organograma** = editor de nós **arrastar-e-soltar** (`components/playbooks/GraphEditor.tsx`, React Flow `@xyflow/react`): adiciona nó, liga puxando das bordas, duplo-clique edita, paleta de cores, zoom/minimap. Guarda **JSON `{nodes,edges}`** em `conteudo` (`isGraphJson()` detecta; `components/playbooks/Mermaid.tsx` fica só como fallback de conteúdo Mermaid legado).
  - Seed: **📞 Script de ligação (validado)** (documento, palavras exatas da equipe — pontos-chave Instagram→Desqualificado, Estoque→Carteira, Decisor→Em agendamento); **mapa da ligação** (grafo, árvore esq→dir) e **funil comercial** (grafo, funil top-down colorido por zona SDR/Closer/ganho/perdido/parking). Re-seedados como grafo via scratchpad `seed_graphs.js`. `PlaybookTipo`/`PLAYBOOK_TIPO_LABELS` em `lib/types.ts`.
- **Automações** (era "Áudios"): rota `/automacoes` (`app/automacoes/page.tsx`) com abas. Aba **Áudios** = `components/automacoes/AudiosManager.tsx` (extraído do antigo `app/audios/page.tsx`, que agora só **redireciona**). Abas-base "em breve": Mensagens prontas, Cadências de follow-up, Gatilhos. Sidebar: item "Automações" (ícone `Zap`), admin-only.
- `046`/`047` — **Playbooks** (`046`: tabela + updated_at + RLS read=auth/write=`app_is_admin()` + realtime; página Notion-like em `app/playbooks/page.tsx`) e **Materiais e mídias** (`047`: tabela `materiais` + bucket público `materiais`; UI depois).
- `044` — **códigos de anúncio configuráveis** (`ad_codes`: code/label/active) + `leads.criativo_codigo_txt` (código como texto, alfanumérico). O webhook do WhatsApp só cria lead se o código entre colchetes da 1ª mensagem estiver **cadastrado e ativo** (aceita `[08]`, `[C1-25]`, `[08V2]`). Gerenciado em **Configurações** (`AdCodesCard`, só admin; RLS write=`app_is_admin()`). Seed automático com os `criativo_codigo` numéricos já usados. **Fallback**: se a tabela ainda não existe (044 não rodou), o webhook aceita numérico `[NN]` como antes (não para de capturar). Numéricos preenchem `criativo_codigo` (int) tb; alfanuméricos só o `_txt`. Extensão: `findByName` reescrito à prova de homônimo (prioriza empresa; nome só vincula se inequívoco).
- `043` — **`leads.agendado_por`** (quem realizou o agendamento; `team_members.name`). Carimbado ao mover pra `reuniao_agendada` (kanban `handleConfirmCloser` + extensão `askCloserDate`) com o usuário logado. Distinto de `sdr_responsavel` (origem, fixo) e `closer_responsavel` (quem conduz). Exibido no `LeadDetailsPanel`. **Atribuição de SDR agora é FIXA na origem**: o webhook do WhatsApp NÃO reatribui mais o SDR quando um lead existente manda mensagem por outro número (removida a lógica de "último SDR") — evitava roubo de leads entre SDRs. Relatórios ganharam **"Por segmento"** (`buildSegmentStats`) + **"Perfil dos leads"** (`buildProfileStats`: distribuição por experiência/situação/canal/estoque/histórico de tráfego/estrutura) em `SegmentReport` — pra calibrar campanhas.
- `042` — **localização do lead** (`leads.cidade` text + `leads.estado` UF). Obrigatórios já na **PRÉ-QUALIFICAÇÃO** (`isPreQualComplete` exige `nome && empresa && instagram && segmento && estado && cidade`). UX **estado→cidade**: `EstadoCidadeSelect` (`components/ui/`) — escolhe a UF (27) e depois a **cidade exata** (municípios reais do IBGE em `lib/data/cidades-br.json`, ~5.571, com busca). Em `CompletePreQualDialog`, `NewLeadDialog` (modo completo) e `LeadDetailsPanel`. `fonte` segue no `CompleteQualificationDialog` (Qualificado+); `isQualComplete` = `fonte + qualificação + BANT` (produto removido). Extensão sincronizada: `askBusinessInfo` ganhou selects estado→cidade (dataset em `../../lib/data/cidades-br.json`, helpers `ESTADO_OPTIONS`/`UF_LABELS`/`cidadesForUf` em crm.ts); `askQualification` perdeu a cidade. **Local** (online/presencial) no `CloserSelectDialog` (agendamento). `CidadeSelect` (cidades-alvo) foi aposentado. **Campo `produto` REMOVIDO** de todo o CRM/extensão (tipo `Lead.produto`, `LeadProduto`, `PRODUTO_*`, filtro do kanban, forms) — a coluna `leads.produto` continua no banco (sempre null), `valor` agora é 100% manual. Relatórios/Dashboard: seção **"Localização dos leads"** (`GeoReport` + `buildGeoStats` em `lib/reports.ts`) — mapa de calor por estado (grade de tiles `TILE_POS`, sem depender de internet) + pizza por estado + ranking por cidade + filtro por resultado (`GeoOutcome`: todos/ganhos/perdidos/agendados). CSV ganhou colunas Cidade/Estado. `UF_LABELS`/`ESTADO_OPTIONS`/`ufForCidade` em `lib/types.ts`.
- `040` / `041` — **biblioteca de áudios da extensão**: `audio_snippets` (nome, `urls[]` = variantes, emoji, ordem, active) + bucket público `audios` (040); `audio_snippets.owner` (null = todos; senão `team_members.name` — filtra quem vê/envia) + policies de escrita no bucket pra upload pela tela (041). Cada snippet tem N variantes do MESMO áudio; a extensão envia uma **aleatória** por clique (anti-ban). Envio via `/api/ext/send-audio` (Bearer do SDR → instância do Z-API em env `ZAPI_INSTANCES` `{ "<team_members.name>": { instanceId, token, clientToken } }`, `clientToken` obrigatório mesmo com "Token de segurança da conta" inativo no Z-API) → `send-audio` (voice note, sem "encaminhado"). Rota tem CORS (chamada de web.whatsapp.com) e valida `owner`. Admin gerencia em **`/audios`** (upload client→Storage, cria via `/api/audios/create`; `/api/audios/delete` limpa Storage). Extensão filtra `!owner || owner===member.name`.
- `037` — `leads.perdido_em` (trigger + backfill). Faltava carimbo do perdido — sem ele os relatórios não contavam "perdidos no período" pela data do evento. Relatórios contam TODA atividade pela data do evento (`agendado_em`/`reuniao_realizada_em`/`ganho_em`/`perdido_em`/`last_no_show_em`), não pela entrada do lead.
- `035` — `leads.motivo_carteira` (popup de motivo ao mandar pra Carteira + emenda no agendamento de tarefa). Carteira é "estacionamento": não exige qualificação.
- `036` — RLS de UPDATE sincronizada com `SDR_STAGES` (corrigiu lacuna: `agendando` e `pre_qualificado` nunca tinham sido liberados pro SDR; `no_show` liberado a pedido). **Manter essa lista igual ao `SDR_STAGES` de `lib/types.ts`.**
- `034` — etapa **`pre_qualificado`** ("Pré qualificado") no enum, entre `qualificado` (Entrada) e `em_agendamento` (Qualificado). Rodar SOZINHA (ALTER TYPE ADD VALUE). Info do negócio obrigatória pra entrar (empresa, instagram, decisor, segmento — `isPreQualComplete` + `CompletePreQualDialog`); BANT/qualificação (`isQualComplete`) segue obrigatória só de "Qualificado" em diante. Kanban usa `runMove` (trava 1: info do negócio → trava 2: qualificação → trava 3: dados extras da etapa). Segmento saiu do `CompleteQualificationDialog` (agora é da pré-qualificação). Campo **Cargo removido** do CRM (tipo `Lead.cargo`, `CARGO_OPTIONS`, `CargoSelect`, CSV, forms). Cron `stale-leads`: Entrada > `STALE_LEAD_DAYS` (7d, por created_at) **e** Pré qualificado > `PRE_QUAL_STALE_DAYS` (30d, por updated_at) → `sem_resposta`.
- `028` — etapa **`agendando`** ("Em agendamento") no enum, entre `em_agendamento` e `reuniao_agendada`. Rodar SOZINHA (ALTER TYPE ADD VALUE). Voltar um lead de `reuniao_agendada` pra essa etapa limpa o agendamento (igual qualificado/em_agendamento/no_show em `useLeads.updateLead`).
- `029` — rastreio de **no-shows seguidos**: `leads.no_show_count` (int default 0) + `leads.last_no_show_em` (timestamptz). Estende `set_status_timestamps`: ao entrar em `no_show` guarda `OLD.data_agendamento` em `last_no_show_em` e incrementa o contador; quando a reunião acontece (sai de `reuniao_agendada` p/ ganho/perdido/follow_up/carteira) zera o contador. 2+ → aviso vermelho no `LeadCard`. Backfill via `lead_events`. Rodar DEPOIS da 028.
- **Período global + Financeiro por dados** (pós-033): seletor de período reutilizável `PeriodPicker` (presets hoje/ontem/7d/14d/30d/tudo + intervalo personalizado via calendário) ligado ao `PeriodProvider` (contexto global, persiste em localStorage). Modelo em `lib/reports.ts`: `PeriodSelection`, `resolveRange()`, `filterLeadsByRange()`, `faturamentoInRange()`, `ganhosInRange()`. Aplicado em Dashboard, Relatórios e Financeiro. **Financeiro** virou painel de dados (sem lançamento manual): lê gasto da Meta (`useMetaSpendContext`), mostra Investido/Faturamento/Lucro/ROAS/CPL/CAC/Ticket + gasto dia a dia, com botão "Sincronizar com a Meta". Helpers `metaSpendInWindow`/`metaLeadsInWindow` em `lib/finance.ts`. `ad_investments` (manual) segue no banco mas não é mais exposto no Financeiro.
- `033` — **integração Meta Ads (gasto automático)**: tabela `meta_ad_spend_daily` (1 linha/dia: spend, leads, impressions, clicks) preenchida por `/api/meta/sync` (UPSERT por dia, service_role; RLS leitura=autenticado). Cliente da Marketing API em `lib/meta/insights.ts` (`fetchDailyInsights(since,until)`, env `META_ACCESS_TOKEN`/`META_AD_ACCOUNT_ID`/`META_API_VERSION`). Rota `/api/meta/sync?days=N` autoriza por `CRON_SECRET` (Bearer, cron da Vercel diária 6h UTC em `vercel.json`) OU sessão de admin (botão no Financeiro). Middleware libera `/api/meta`. Granularidade diária → soma exata por intervalo (sem rateio). `leads` = actions de mensagem/lead (`LEAD_ACTION_TYPES`, ajustável). **Pendente**: fiação do Financeiro/Relatórios pra ler dessa tabela (feito após validar o token real).
- `032` — `leads.produto` (text: 'aceleracao'|'floow_insta'|'floow_catalogo') = produto ofertado, **obrigatório na qualificação** (`isQualComplete` no kanban, `NewLeadDialog` e `CompleteQualificationDialog`). Ao selecionar, pré-preenche `leads.valor` com `PRODUTO_VALORES` (aceleração R$1397 · insta R$397 · catálogo R$97) — editável depois; no painel do lead só preenche se `valor` estiver vazio (não sobrescreve). Filtro por produto no kanban. `PRODUTO_LABELS`/`PRODUTO_VALORES`/`PRODUTO_OPTIONS` em `lib/types.ts`. Coluna editável no painel: **Data de entrada no funil** (`created_at`) agora é editável (`EditableDateRow allowClear={false}`); `UpdateLeadInput` em `useLeads` deixou de omitir `created_at`.
- `030` — `leads.fonte` (text: 'meta_ads'|'indicacao'|'outbound'|'outro') = fonte de marketing (read-only no card + select no `LeadDetailsPanel`). Webhook do WhatsApp grava `fonte='meta_ads'`. Backfill: `origem='whatsapp'`→`meta_ads`. NÃO confundir com `origem` (controle interno 'manual'|'whatsapp'). Relatórios: `buildSourceStats` ("Por origem (fonte)") + coluna no CSV.
- `016` — RLS com papéis no banco (antes era só `auth.role() = 'authenticated'`). Adiciona coluna `team_members.is_admin` (admin vira dado, não email fixo) e helpers SECURITY DEFINER (`app_is_admin`, `app_is_closer`, `app_owns_lead`, `app_owns_goal`) que cruzam `auth.email()` × `team_members`. Regras: leads UPDATE trava a zona do Closer pro SDR (status resultante só pode ser etapa SDR); leads DELETE só admin/dono; team_members escrita só admin (API routes com service_role ignoram RLS); user_goals cada um edita a meta do próprio papel. SELECT continua aberto a autenticados (de propósito). `app_is_admin()` lê `is_admin` com fallback no email `rafe@floowdigital.com` (rede de segurança, espelha `ADMIN_EMAIL` em `lib/types.ts`). Client: `TeamContext.isAdmin` = `currentMember.is_admin || isAdminEmail(email)`; TopBar só mostra o lápis de meta pro dono do papel/admin. Rollback: `016_rls_permissions_rollback.sql`.

## Phased delivery — current state

- Phase 1 (done) — Kanban, lead CRUD, status history, SDR goals, Supabase realtime
- Phase 2.1 (done) — Sidebar nav, Dashboard, B2B lead form with BANT obrigatório, WhatsApp button, Closer goals
- Phase 2.2 (done) — Gamification: pontos, streak, nível, badges, ranking SDR vs Closer (all derived from `lead_events`)
- Phase 2.3 (done) — Agenda visual com toggle mês/semana, navegação por período, click → painel lateral
- Phase 2.7 (done) — Etapa "Em agendamento"; papéis/permissões (admin, zona do Closer travada pro SDR); filtro por responsável (só admin); gestão de usuários self-service; celebrações (dopamina) ao agendar/ganhar
- Phase 3 (done) — WhatsApp lead capture via Z-API (webhook `app/api/webhooks/whatsapp/route.ts`): leads do anúncio entram em "Entrada" gateados por código `[NN]`, roteamento de SDR por número (`WHATSAPP_NUMBER_MAP`), `origem='whatsapp'`, `fonte='meta_ads'`
- Phase 4 (MVP done) — **Extensão Chrome sobre o WhatsApp Web** (`whatsapp-extension/`). Ver seção abaixo.

### Extensão WhatsApp (Phase 4)

Diretório `whatsapp-extension/` (projeto à parte, vanilla TS + esbuild, NÃO faz parte do build Next). Painel injetado em `web.whatsapp.com` via content script que conversa direto com o mesmo Supabase (anon key embutida no build via `build.mjs` lendo `../.env.local`).
- `src/content.ts` — UI do painel (DOM puro, escopado em `#floow-*`) + login Supabase (sessão em `chrome.storage.local`) + realtime + ações.
- `src/whatsapp.ts` — lê a conversa aberta (`#main header span[title]`); frágil por design (HTML ofuscado), busca manual é a rede de segurança.
- `src/crm.ts` — espelho enxuto de tipos/labels/`canMoveTo`/`normalizePhone` do app. Manter em sincronia se o funil mudar.
- Só move pra `SAFE_STAGES` (sem dialogs de info extra); respeita RLS por papel. Build: `cd whatsapp-extension && npm install && npm run build` → carrega `dist/` em `chrome://extensions` (modo dev). `dist/` é commitado pra instalar sem buildar.
- **Ligações**: botão "📞 Ligar pelo WhatsApp" (`handleCall`) tenta clicar no botão de chamada de voz nativo do WhatsApp Web (`startNativeCall` em `whatsapp.ts`, best-effort — DOM ofuscado); se não achar, fallback `whatsapp://`. Em qualquer caso pergunta o resultado (`CALL_OUTCOME_LABELS`: atendeu/nao_atendeu/caixa_postal/ocupado) e **registra no histórico** via `lead_events` `tipo='ligacao'` (payload `{outcome, via:'whatsapp_ext'}`). Card mostra contador (`refreshCallHistory`); CRM mostra na timeline do `LeadDetailsPanel`. Sem migração (tipo é text livre). `LeadEventType` no app ganhou `"ligacao"`.

### Papéis e permissões (Phase 2.7)

Identidade do usuário = cruzamento `team_members.email` × email da sessão Supabase Auth, feito em `TeamContext`:
- `currentMember` — o membro do time correspondente ao login.
- `isAdmin` — `email === ADMIN_EMAIL` (`rafe@floowdigital.com`, constante em `lib/types.ts`). Admin é fixo; não há coluna no banco.
- Helpers em `lib/types.ts`: `isAdminEmail()`, `SDR_STAGES` (qualificado/em_agendamento/reuniao_agendada), `canMoveTo(status, {role, isAdmin})`.

Regras:
- **Visibilidade do funil** (`app/kanban/page.tsx`, `visibleLeads`): admin vê tudo + filtro por responsável; SDR/Closer veem só leads onde são `sdr_responsavel`/`closer_responsavel`.
- **Zona do Closer**: da `reuniao_agendada` em diante (no_show, follow_up, carteira, ganho, perdido) o SDR não move cards — colunas ficam mais escuras + cadeado (`Column locked`, droppable `disabled`). Closer e admin movem livremente. A trava é aplicada no Board (DnD), na LeadDetailsPanel ("Mover para") e via `canMoveTo`.
- **Dono padrão do lead**: `NewLeadDialog` pré-seleciona `dono` = `currentMember.role`.

### Gestão de usuários (Phase 2.7)

Só o admin gerencia (card "Usuários" em `/configuracoes`). Cria contas de login de verdade via API routes server-side com service_role:
- `POST /api/team/create-user` — cria auth user (senha temporária, `email_confirm: true`) + linha em `team_members`. Rollback do auth se a inserção falhar.
- `POST /api/team/delete-user` — desativa em `team_members` + apaga o login.
- Ambas passam por `app/api/team/guard.ts` (`getAdminSupabaseGuard`) que exige sessão e `isAdminEmail`. Expostas no client via `TeamContext.createUser/removeUser`.

### Celebrações (Phase 2.7)

`components/ui/Celebration.tsx` — overlay full-screen, `pointer-events-none`, auto-dismiss ~1.8s. `kind: 'meeting'` (reuniao_agendada) e `'win'` (negocio_ganho, sino + dinheiro). Disparado de `app/kanban/page.tsx` (`triggerCelebration`) após mover/criar/completar pra esses status. Partículas usam pseudo-random **determinístico** (`Math.sin`) — `Math.random` durante render quebra a regra `react-hooks/purity` do React 19. Animações em `globals.css` (`floow-*`).

### Gamification details (Phase 2.2)

All metrics are **derived client-side from `leads` + `lead_events`** — no extra tables. See `lib/gamification.ts`:
- `computePoints(leads, events, owner)` — SDR: +10 por agendamento criado, -5 por no-show. Closer: +20 por reunião realizada, +100 por negócio ganho + 1% do valor.
- `computeStreak(leads, events, goal, owner)` — dias consecutivos batendo `daily_goal`. Today doesn't break streak (dia ainda em curso).
- `computeLevel(points)` — Bronze 0-500 · Prata 501-2000 · Ouro 2001-5000 · Diamante 5001+
- `computeBadges(...)` — derivados das contagens (primeira venda, streak 5/15, big deal, low no-show, 10 fechamentos…).
- `computeWeeklyPoints(...)` — pontos só na semana corrente (pra ranking).

Hook `useAllLeadEvents()` busca os últimos 2000 eventos com realtime INSERT. Não está em contexto (single subscription, só Dashboard usa). Se for usado em outro lugar, mover pra context pra evitar canais duplicados.

### Agenda details (Phase 2.3)

`app/agenda/page.tsx` controla `cursor` (Date) + `view` (`'mes' | 'semana'`). Os componentes (`MonthView`, `WeekView`) são puros e recebem os leads. Reuniões são leads com `data_agendamento` preenchido. Cores seguem `STATUS_COLORS` do lead.
- Month grid: 7×6 (sempre 42 células), dias fora do mês ficam acinzentados, "+N mais" se passar de 3 reuniões no dia.
- Week timeline: 7 colunas, 7h-21h, posição vertical proporcional ao minuto.

## Conventions to maintain

- Don't add features beyond the current phase. User gates each phase.
- Keep components in language-aware structure: `app/<route>/page.tsx`, `components/<area>/...`, `lib/...`.
- Update this file when schema changes or new architectural patterns emerge.
