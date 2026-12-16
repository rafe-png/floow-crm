import { NextResponse, after } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { turnoAgora, sendAudioZapi, type ZapiMessage } from "@/lib/zapi";
import { logWebhookMessage } from "@/lib/conversas";

export const runtime = "nodejs";

// Envia o áudio de abordagem do TURNO atual, ~7s depois (3 tempos variados,
// anti-ban). Só roda se a automação estiver ligada (app_settings.abordagem_auto).
async function enviarAbordagem(admin: ReturnType<typeof getAdminSupabase>, sdr: string | null, phoneRaw: string) {
  try {
    const { data: cfg } = await admin.from("app_settings").select("value").eq("key", "abordagem_auto").maybeSingle();
    if (cfg?.value !== "on" || !sdr) return;

    // Tempo total ~7s, variado (anti-ban): parte é espera "lendo a mensagem",
    // parte é o WhatsApp mostrando "🎙️ gravando áudio…" (delayTyping da Z-API).
    const i = Math.floor(Math.random() * 3);
    const preWaitMs = [2000, 3000, 4000][i]; // "leu a mensagem"
    const delayTypingSec = [4, 5, 6][i];     // "gravando áudio…"
    await new Promise((r) => setTimeout(r, preWaitMs));

    const turno = turnoAgora();
    // Pode haver mais de um membro ATIVO com o mesmo nome (ex: Rafe SDR + Closer).
    // NÃO usar maybeSingle aqui — com 2+ linhas ele dá erro e mataria a automação.
    const { data: mems } = await admin.from("team_members").select("id").eq("name", sdr).eq("active", true);
    const memberIds = (mems ?? []).map((m) => m.id as string);

    // Instância Z-API do SDR: primeiro o banco (team_zapi por qualquer id do nome),
    // senão o env ZAPI_INSTANCES (mesmo fallback do envio manual de áudio).
    let inst: { instanceId: string; token: string; clientToken?: string | null } | null = null;
    if (memberIds.length) {
      const { data: zrows } = await admin.from("team_zapi").select("instance_id,token,client_token").in("team_member_id", memberIds);
      const z = (zrows ?? []).find((r) => r.instance_id && r.token);
      if (z) inst = { instanceId: z.instance_id as string, token: z.token as string, clientToken: (z.client_token as string) || null };
    }
    if (!inst) {
      try {
        const map = JSON.parse(process.env.ZAPI_INSTANCES || "{}") as Record<string, { instanceId: string; token: string; clientToken?: string }>;
        const e = map[sdr];
        if (e?.instanceId && e?.token) inst = { instanceId: e.instanceId, token: e.token, clientToken: e.clientToken ?? null };
      } catch { /* env inválido → sem envio */ }
    }
    if (!inst) { console.warn("[abordagem auto] sem instância Z-API pra", sdr); return; }

    const { data: auds } = await admin.from("audio_snippets")
      .select("urls,owner").eq("abordagem", true).eq("turno", turno).eq("active", true);
    const list = (auds ?? []).filter((a) => !a.owner || a.owner === sdr);
    if (!list.length) return;
    const chosen = list.find((a) => a.owner === sdr) ?? list[0]; // prefere o do dono
    const urls = (chosen.urls as string[]) ?? [];
    if (!urls.length) return;
    const audioUrl = urls[Math.floor(Math.random() * urls.length)]; // variante aleatória

    const digits = phoneRaw.replace(/\D/g, "");
    const r = await sendAudioZapi(inst, digits, audioUrl, delayTypingSec);
    if (!r.ok) console.error("[abordagem auto] Z-API falhou:", r.status, r.body);
  } catch (e) {
    console.error("[abordagem auto] erro:", e instanceof Error ? e.message : e);
  }
}

// Payload do webhook "Ao receber" da Z-API (campos que usamos).
type ZApiBody = {
  fromMe?: boolean;
  isGroup?: boolean;
  isNewsletter?: boolean;
  phone?: string;          // telefone de quem mandou
  connectedPhone?: string; // o NOSSO número que recebeu (define o responsável)
  instanceId?: string;     // id da instância Z-API (alternativa de roteamento)
  senderName?: string;
  chatName?: string;
  text?: { message?: string };
};

// Convenção de código do anúncio: [PREFIXO + CÓDIGO], ex.: [MT08], [IG38] (slim) ou
// [IG-08] (com traço, compat). O PREFIXO de 2 letras no início define o canal/fonte.
// Prefixos conhecidos entram SEM precisar cadastrar — o próprio prefixo é o filtro
// anti-ruído. Pra adicionar um canal novo, inclua aqui + o regex abaixo + CANAL_LABELS
// em lib/reports.ts.
//   IG = Instagram · WA = WhatsApp · FB = Facebook · MT = Meta (WhatsApp/Facebook)
const CANAL_FROM_PREFIX: Record<string, string> = { IG: "ig", WA: "wa", FB: "fb", MT: "mt" };

// Lê o canal do PREFIXO do código (2 letras no começo, com ou sem traço). Retorna o
// canal (ig/wa/fb/mt) se for prefixo conhecido, senão null (ex.: [08] legado, [C1-25]).
function canalForCode(code: string): string | null {
  const m = code.toUpperCase().match(/^(IG|WA|FB|MT)-?/);
  return m ? CANAL_FROM_PREFIX[m[1]] ?? null : null;
}

// Normaliza telefone pra comparar formatos diferentes: só dígitos, sem o 55 do
// país, e sem o "9" extra de celular (DDD + 9XXXXXXXX → DDD + XXXXXXXX) — porque
// o Z-API às vezes reporta o número com e às vezes sem o 9.
function normPhone(p: string): string {
  let d = p.replace(/\D/g, "").replace(/^55/, "");
  if (d.length === 11 && d[2] === "9") d = d.slice(0, 2) + d.slice(3);
  return d;
}

// SDR do número que recebeu a mensagem.
// WHATSAPP_NUMBER_MAP = JSON {"<numero>":"<Nome>"} (ex: {"5511988887777":"Rafe"}).
// strict=false: sem match cai no WHATSAPP_DEFAULT_SDR (usado ao CRIAR um lead novo).
// strict=true:  sem match retorna null (usado ao REATRIBUIR — não queremos jogar
//               todo mundo no SDR padrão só porque o número não está mapeado).
function sdrForNumber(connectedPhone: string | undefined, strict: boolean): string | null {
  const raw = process.env.WHATSAPP_NUMBER_MAP;
  if (raw && connectedPhone) {
    try {
      const map = JSON.parse(raw) as Record<string, string>;
      const key = normPhone(connectedPhone);
      for (const [num, nome] of Object.entries(map)) {
        if (normPhone(num) === key) return nome;
      }
    } catch {
      // JSON inválido → cai no padrão (se não-strict)
    }
  }
  return strict ? null : (process.env.WHATSAPP_DEFAULT_SDR || "Mariana");
}

// Roteamento pelo BANCO (team_zapi.whatsapp_number → team_members.name). Tem
// prioridade sobre o env; se a tabela não existir ou não casar, devolve null e
// o chamador cai no env/default. `admin` = service_role.
async function sdrForNumberDB(
  admin: ReturnType<typeof getAdminSupabase>,
  connectedPhone: string | undefined,
): Promise<string | null> {
  if (!connectedPhone) return null;
  try {
    const { data, error } = await admin
      .from("team_zapi")
      .select("whatsapp_number, team_members!inner(name, active)");
    if (error || !data) return null;
    const key = normPhone(connectedPhone);
    type Row = { whatsapp_number: string | null; team_members: { name: string; active: boolean } | { name: string; active: boolean }[] | null };
    for (const row of data as unknown as Row[]) {
      const tm = Array.isArray(row.team_members) ? row.team_members[0] : row.team_members;
      if (row.whatsapp_number && normPhone(row.whatsapp_number) === key && tm?.active) {
        return tm.name;
      }
    }
  } catch {
    // tabela ausente / erro → fallback no chamador
  }
  return null;
}

// Confere se o segredo bate (vem na URL: ?token=...).
function authorized(request: Request): boolean {
  const secret = process.env.WHATSAPP_WEBHOOK_SECRET;
  if (!secret) return false;
  const token = new URL(request.url).searchParams.get("token");
  return token === secret;
}

export async function GET(request: Request) {
  // Pra você testar a URL no navegador.
  if (!authorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ ok: true, hint: "Webhook do WhatsApp ativo. A Z-API deve fazer POST aqui." });
}

export async function POST(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: ZApiBody;
  try {
    body = (await request.json()) as ZApiBody;
  } catch {
    return NextResponse.json({ ok: true, skipped: "json inválido" });
  }

  // DIAGNÓSTICO (compacto, valores de roteamento primeiro pra não truncar).
  console.log(
    "[wh]",
    "cp=" + (body.connectedPhone ?? "null"),
    "inst=" + (body.instanceId ?? "null"),
    "ph=" + (body.phone ?? "null"),
    "fromMe=" + (body.fromMe ?? "null"),
    "txt=" + (body.text?.message?.slice(0, 22) ?? "null"),
  );

  // Ignora grupos, newsletters e sem telefone (não entram em nada).
  const phoneRaw = body.phone?.trim();
  if (body.isGroup || body.isNewsletter || !phoneRaw) {
    return NextResponse.json({ ok: true, skipped: true });
  }

  const admin = getAdminSupabase();

  // Mensagem enviada por NÓS (webhook "Ao enviar" do Z-API): não cria/atualiza lead,
  // só registra no histórico do chat (se o telefone for de um lead). Roda em background.
  if (body.fromMe) {
    after(() => logWebhookMessage(admin, body as unknown as ZapiMessage, null));
    return NextResponse.json({ ok: true, logged: "out" });
  }

  const text = body.text?.message?.trim() || null;
  const name = (body.senderName || body.chatName || "").trim() || phoneRaw;

  // Click-id da LP (rastreio do anúncio). Vem na 1ª mensagem. Formato novo (código
  // único): "#IG08-ck_xxxx" (criativo + id juntos). Legado: "[IG-08] ... #ck_xxxx".
  // Removemos esse token do texto guardado (não polui as observações).
  let clickId: string | null = null;
  let textoLimpo = text;
  if (text) {
    const ck = text.match(/ck_[A-Za-z0-9]+/);
    if (ck) clickId = ck[0];
    textoLimpo = text
      .replace(/#[^\s#]*ck_[A-Za-z0-9]+/g, "")                 // token novo (#COD-ck_xxx) ou #ck_xxx
      .replace(/\[\s*[A-Za-z0-9][A-Za-z0-9\- ]*\]/g, "")        // colchete legado [IG-08]
      .trim() || null;
  }

  // Código do criativo: do TOKEN novo "#IG08-ck_xxx" OU do colchete legado "[IG-08]".
  // Prefixo conhecido (IG/WA/FB/MT) entra direto; numérico/legado exige cadastro ativo.
  let criativo: number | null = null;       // código numérico (relatório de criativos)
  let criativoTxt: string | null = null;    // código do criativo (texto)
  if (text) {
    let raw: string | null = null;
    const tokNew = text.match(/#([A-Za-z0-9][A-Za-z0-9\-]{0,15})-ck_[A-Za-z0-9]+/); // formato novo
    if (tokNew) raw = tokNew[1].trim().toUpperCase();
    if (!raw) {
      const m = text.match(/\[\s*([A-Za-z0-9][A-Za-z0-9\-]{0,15})\s*\]/);            // legado
      if (m) raw = m[1].trim().toUpperCase();
    }
    if (raw) {
      if (canalForCode(raw)) {
        // AUTO POR CONVENÇÃO: código com prefixo de canal conhecido (MT08, IG08)
        // entra direto, sem cadastro. O prefixo conhecido é o filtro.
        criativoTxt = raw;
      } else {
        // Fora do padrão (numérico/legado como [08], [C1-25]): exige cadastro
        // ativo em `ad_codes` — mantém o filtro anti-ruído pra esses.
        const { data: codes, error: codesErr } = await admin.from("ad_codes").select("code").eq("active", true);
        if (codesErr) {
          // Tabela `ad_codes` ainda não existe (migração 044 não rodou) → segurança:
          // aceita código numérico como antes, pra não parar de capturar leads.
          if (/^\d{1,3}$/.test(raw)) { criativoTxt = raw; criativo = parseInt(raw, 10); }
        } else {
          const hit = (codes ?? []).find((c) => String(c.code).trim().toUpperCase() === raw);
          if (hit) {
            criativoTxt = String(hit.code).trim();
            if (/^\d+$/.test(criativoTxt)) criativo = parseInt(criativoTxt, 10);
          }
        }
      }
    }
  }

  // Procura lead já existente por telefone/LID (bloqueia duplicação).
  // ⚠️ Pagina de 1000 em 1000: o PostgREST corta em 1000 por request. Sem isso, o
  // dedup só enxergava os 1000 primeiros leads e DUPLICAVA quem estava além disso
  // (foi o que criou várias duplicatas — ex.: Ana Paula, mesmo telefone 2x).
  const target = normPhone(phoneRaw);
  type ExistingLead = { id: string; telefone: string | null; criativo_codigo: number | null; criativo_codigo_txt: string | null; sdr_responsavel: string | null; status: string; campaign_id: string | null };
  let match: ExistingLead | undefined;
  for (let from = 0; !match; from += 1000) {
    const { data: page } = await admin
      .from("leads")
      .select("id, telefone, criativo_codigo, criativo_codigo_txt, sdr_responsavel, status, campaign_id")
      .range(from, from + 999);
    const rows = (page ?? []) as ExistingLead[];
    match = rows.find((l) => l.telefone && normPhone(l.telefone) === target);
    if (rows.length < 1000) break; // última página
  }

  if (match) {
    // Registra a mensagem recebida no histórico do chat (background, defensivo).
    after(() => logWebhookMessage(admin, body as unknown as ZapiMessage, match!.id));

    // Lead já existe → NÃO duplica. Só atualiza o que faz sentido:
    const patch: Record<string, unknown> = {};

    // (a) ATRIBUIÇÃO LAST-TOUCH: sempre marca o ÚLTIMO criativo que trouxe o lead.
    // Se ele voltar clicando em OUTRO anúncio, troca pro código novo. Só mexe quando
    // a mensagem trouxe um código cadastrado e ele é DIFERENTE do atual (mensagens
    // normais, sem colchete, não têm código e não alteram nada). Atualiza os dois
    // campos juntos pra não ficarem inconsistentes (num vs. texto).
    if (criativoTxt != null && criativoTxt !== (match.criativo_codigo_txt as string | null)) {
      patch.criativo_codigo_txt = criativoTxt;
      patch.criativo_codigo = criativo; // numérico do código novo (null se for alfanumérico)
    }

    // (a2) ENRIQUECIMENTO DE TRACKING: se o lead ainda não tem atribuição (campaign_id
    // nulo) e esta mensagem veio de um clique de anúncio, preenche o contexto (campanha/
    // conjunto/anúncio/UTM/fbc/fbp/canal) SEM sobrescrever. Corrige o furo de leads
    // reincidentes/reaquecidos: melhora o match da CAPI e atribui no painel de campanhas.
    if (clickId && match.campaign_id == null) {
      const { data: ck } = await admin.from("ad_clicks").select("*").eq("click_id", clickId).maybeSingle();
      if (ck) {
        patch.utm_source = ck.utm_source; patch.utm_medium = ck.utm_medium; patch.utm_campaign = ck.utm_campaign;
        patch.utm_content = ck.utm_content; patch.utm_term = ck.utm_term;
        patch.campaign_id = ck.campaign_id; patch.adset_id = ck.adset_id; patch.ad_id = ck.ad_id;
        patch.canal = canalForCode(criativoTxt ?? "") ?? ck.canal ?? null;
        patch.fbc = ck.fbc; patch.fbp = ck.fbp; patch.fbclid = ck.fbclid;
        patch.client_ip_address = ck.client_ip_address; patch.client_user_agent = ck.client_user_agent;
        await admin.from("ad_clicks").update({ used: true }).eq("click_id", clickId);
      }
    }

    // (b) TEMPERATURA / REAQUECIMENTO: o lead respondeu → carimba a última resposta
    // (fica quente de novo). E se estava em "Reaquecimento" (sem_resposta), volta
    // pra Entrada automaticamente no topo (quente).
    patch.last_inbound_at = new Date().toISOString();
    if ((match.status as string) === "sem_resposta") {
      patch.status = "qualificado";
    }

    // NÃO reatribui o SDR. A atribuição é FIXA na origem (o número que recebeu a
    // 1ª mensagem, definido na criação). Mensagens seguintes por outro número não
    // mudam o dono do lead — evita "roubar" leads entre SDRs.

    if (Object.keys(patch).length > 0) {
      const { error: upErr } = await admin.from("leads").update(patch).eq("id", match.id);
      if (upErr) {
        console.error("[whatsapp webhook] erro ao atualizar lead existente:", upErr.message);
        return NextResponse.json({ ok: false, error: upErr.message });
      }
      return NextResponse.json({ ok: true, updated: Object.keys(patch) });
    }
    return NextResponse.json({ ok: true, duplicate: true });
  }

  // Número novo: só vira lead se a mensagem trouxe um código CADASTRADO (ativo).
  // (Assim contato comum / fornecedor que manda mensagem não vira lead.)
  if (criativoTxt == null) {
    return NextResponse.json({ ok: true, skipped: "código do anúncio ausente ou não cadastrado" });
  }

  // Canal pela CONVENÇÃO do código: prefixo de 2 letras no início (ex.: [MT08] → Meta,
  // [IG38] → Instagram). Códigos sem prefixo conhecido não definem canal aqui — fica a
  // cargo da ponte de clique da LP.
  const canalCode = canalForCode(criativoTxt);

  const sdr = (await sdrForNumberDB(admin, body.connectedPhone)) ?? sdrForNumber(body.connectedPhone, false);

  // Contexto do anúncio (ponte de clique da LP): campanha/adset/anúncio/UTM/fbc/fbp.
  let track: Record<string, unknown> = {};
  if (clickId) {
    const { data: ck } = await admin.from("ad_clicks").select("*").eq("click_id", clickId).maybeSingle();
    if (ck) {
      track = {
        utm_source: ck.utm_source, utm_medium: ck.utm_medium, utm_campaign: ck.utm_campaign,
        utm_content: ck.utm_content, utm_term: ck.utm_term,
        campaign_id: ck.campaign_id, adset_id: ck.adset_id, ad_id: ck.ad_id,
        canal: ck.canal, fbc: ck.fbc, fbp: ck.fbp, fbclid: ck.fbclid,
        client_ip_address: ck.client_ip_address, client_user_agent: ck.client_user_agent,
      };
      await admin.from("ad_clicks").update({ used: true }).eq("click_id", clickId);
    }
  }

  const { data: created, error } = await admin.from("leads").insert({
    nome: name,
    telefone: phoneRaw,
    status: "qualificado", // etapa "Entrada"
    sdr_responsavel: sdr,
    criativo_codigo: criativo,          // numérico (se o código for número)
    criativo_codigo_txt: criativoTxt,   // código cadastrado (texto)
    last_inbound_at: new Date().toISOString(), // chegou agora → super hot
    origem: "whatsapp",
    fonte: "meta_ads", // leads da automação vêm do anúncio (Meta Ads) por padrão
    observacoes: textoLimpo ? `1ª mensagem (WhatsApp): ${textoLimpo}` : "Entrou pelo WhatsApp (anúncio).",
    ...track,
    // Canal pelo prefixo do código tem prioridade; cai pra ponte de clique da LP se o código for sem prefixo.
    canal: canalCode ?? (track.canal as string | undefined) ?? null,
  }).select("id").single();

  if (error) {
    console.error("[whatsapp webhook] erro ao criar lead:", error.message);
    // 200 de propósito: evita a Z-API ficar reenviando em loop.
    return NextResponse.json({ ok: false, error: error.message });
  }

  // Automação: manda o áudio de abordagem ~7s depois (fora da resposta do webhook).
  after(() => enviarAbordagem(admin, sdr, phoneRaw));

  // Registra a 1ª mensagem no histórico do chat (background, defensivo).
  if (created?.id) after(() => logWebhookMessage(admin, body as unknown as ZapiMessage, created.id));

  return NextResponse.json({ ok: true, created: true });
}
