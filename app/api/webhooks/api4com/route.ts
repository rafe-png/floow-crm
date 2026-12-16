/**
 * POST /api/webhooks/api4com?token=<API4COM_WEBHOOK_SECRET>
 * Recebe os eventos de status da API4COM e grava a ligação na timeline do lead
 * (lead_events tipo='ligacao'). Amarra ao lead pelo `metadata` enviado na originação.
 *
 * COMO SABER SE O LEAD ATENDEU (doc oficial developers.api4com.com):
 *  - `channel-answer` é enviado QUANDO O DESTINO ATENDE. É o sinal definitivo.
 *  - No `channel-hangup`, o campo `answeredAt` só vem quando o destino atendeu.
 *  - `duration` sozinho NÃO serve: caixa postal / lead que desliga na hora registra
 *    1–3s e, pela regra antiga (duration>0), virava "atendeu" errado.
 * Então: answered = recebemos channel-answer OU veio answeredAt. Uma conversa curta
 * (< MIN_TALK_S) conta como caixa postal, não como atendimento real.
 *
 * A API4COM NÃO assina o webhook → protegemos com o secret no ?token=. /api/webhooks/*
 * já é público no middleware. Service_role (o chamador não é um usuário logado).
 *
 * UM evento por ligação, identificado por call_id (= body.id). O channel-answer cria/
 * marca o evento (answered=true, em curso); o channel-hangup finaliza (duração, causa,
 * resultado, gravação). Dedup/merge por call_id — a API4COM pode reenviar.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { fetchAndStoreRecording } from "@/lib/api4com/recordings";

export const runtime = "nodejs";

// Abaixo desse tempo de conversa, um "atendido" é quase sempre caixa postal ou o
// lead desligou na hora → não conta como atendimento real (vira "caixa_postal").
const MIN_TALK_S = 8;

type Api4comEvent = {
  eventType?: string;
  id?: string;                 // id da chamada (igual no answer e no hangup)
  direction?: string;
  caller?: string;
  called?: string;
  startedAt?: string;
  answeredAt?: string;         // SÓ vem quando o DESTINO (lead) atendeu
  endedAt?: string;
  duration?: number | string;
  hangupCause?: string;
  hangupCauseCode?: string;
  recordUrl?: string;
  metadata?: Record<string, unknown>;
};

// Resultado final da ligação a partir do sinal de atendimento + causa de desligamento.
function classify(answered: boolean, durationS: number, hangupCause?: string): string {
  if (answered) return durationS >= MIN_TALK_S ? "atendeu" : "caixa_postal";
  const cause = (hangupCause || "").toUpperCase();
  if (cause === "USER_BUSY") return "ocupado";
  return "nao_atendeu"; // NO_ANSWER / NO_USER_RESPONSE / ORIGINATOR_CANCEL / NUMBER_CHANGED / NORMAL_CLEARING(dur 0) / ...
}

export async function POST(req: NextRequest) {
  const secret = process.env.API4COM_WEBHOOK_SECRET;
  const token = new URL(req.url).searchParams.get("token");
  if (!secret || token !== secret) {
    return NextResponse.json({ ok: false, error: "não autorizado" }, { status: 401 });
  }

  let body: Api4comEvent;
  try { body = (await req.json()) as Api4comEvent; }
  catch { return NextResponse.json({ ok: false, error: "body inválido" }, { status: 400 }); }

  const eventType = body.eventType;
  if (eventType !== "channel-answer" && eventType !== "channel-hangup") {
    return NextResponse.json({ ok: true }); // outros eventos: só 200-ack
  }

  const meta = body.metadata ?? {};
  const leadId = typeof meta.leadId === "string" ? meta.leadId : null;
  // Chave do evento = NOSSO correlationId (vem no metadata, igual no answer e no hangup,
  // e é o MESMO id que o /api/calls/outcome recebe do cliente). O id da API4COM (body.id)
  // é DIFERENTE entre originar e webhook — por isso duplicava. Fallback no body.id só pra
  // ligações antigas (originadas antes deste deploy, sem correlationId no metadata).
  const correlationId = typeof meta.correlationId === "string" ? meta.correlationId : null;
  const providerCallId = typeof body.id === "string" ? body.id : (body.id != null ? String(body.id) : null);
  const callId = correlationId ?? providerCallId ?? "";
  // Sem lead/call pra amarrar (ex. ligação do keypad) → só 200-ack.
  if (!leadId || !callId) return NextResponse.json({ ok: true });

  const admin = getAdminSupabase();
  const memberName = typeof meta.memberName === "string" ? meta.memberName : null;
  const memberId = typeof meta.memberId === "string" ? meta.memberId : null;

  // Evento existente dessa ligação (pode já ter sido criado pelo channel-answer).
  // limit(1) em vez de maybeSingle p/ não estourar se houver corrida.
  const { data: rows } = await admin
    .from("lead_events").select("id, payload")
    .eq("tipo", "ligacao").eq("payload->>call_id", callId)
    .order("created_at", { ascending: true }).limit(1);
  const existing = rows?.[0] as { id: string; payload: Record<string, unknown> } | undefined;
  const prevPayload = (existing?.payload ?? {}) as Record<string, unknown>;
  const prevAnswered = prevPayload.answered === true;

  // Email do vendedor (actor do evento), best-effort.
  let actorEmail: string | null = null;
  if (memberId) {
    const { data: m } = await admin.from("team_members").select("email").eq("id", memberId).maybeSingle();
    actorEmail = (m?.email as string) ?? null;
  }

  // ---- channel-answer: o DESTINO atendeu. Marca o evento como em curso/atendido. ----
  if (eventType === "channel-answer") {
    const payload: Record<string, unknown> = {
      ...prevPayload,
      via: "api4com",
      call_id: callId,
      provider_call_id: providerCallId ?? (prevPayload.provider_call_id as string | null) ?? null,
      by: memberName ?? prevPayload.by ?? null,
      direction: body.direction ?? prevPayload.direction ?? "outbound",
      answered: true,
      // provisório — o hangup pode rebaixar p/ caixa_postal se for curta. MAS se o
      // vendedor já marcou o resultado manualmente, a escolha dele manda.
      outcome: prevPayload.manual === true ? (prevPayload.outcome as string) : "atendeu",
      answered_at: body.answeredAt ?? body.startedAt ?? prevPayload.answered_at ?? null,
    };
    if (existing) {
      await admin.from("lead_events").update({ payload }).eq("id", existing.id);
    } else {
      await admin.from("lead_events").insert({
        lead_id: leadId, tipo: "ligacao", actor_email: actorEmail, actor_name: memberName, payload,
      });
    }
    return NextResponse.json({ ok: true });
  }

  // ---- channel-hangup: finaliza a ligação. ----
  const duration = Number(body.duration ?? 0) || 0;
  const answered = prevAnswered || !!body.answeredAt;
  // Se o vendedor marcou o resultado no popup (manual), a escolha dele é a verdade —
  // o automático só entra se ninguém marcou. (Classificação por áudio erra em caixa
  // postal / não-atende.)
  const outcome = prevPayload.manual === true
    ? ((prevPayload.outcome as string) ?? classify(answered, duration, body.hangupCause))
    : classify(answered, duration, body.hangupCause);

  const payload: Record<string, unknown> = {
    ...prevPayload,
    via: "api4com",
    call_id: callId,
    provider_call_id: providerCallId ?? (prevPayload.provider_call_id as string | null) ?? null,
    outcome,
    answered,
    by: memberName ?? prevPayload.by ?? null,
    duration_s: duration,
    direction: body.direction ?? prevPayload.direction ?? "outbound",
    hangup_cause: body.hangupCause ?? null,
    hangup_cause_code: body.hangupCauseCode ?? null,
    answered_at: body.answeredAt ?? prevPayload.answered_at ?? null,
    started_at: body.startedAt ?? prevPayload.started_at ?? null,
    ended_at: body.endedAt ?? null,
  };
  // Gravação: só quando atendeu de verdade (o recordUrl só tem áudio se atendida).
  if (body.recordUrl && answered && duration > 0) {
    payload.recording = {
      ...(prevPayload.recording as Record<string, unknown> | undefined),
      url: body.recordUrl,
      name: "Gravação da ligação (API4COM)",
      durationMs: duration * 1000,
    };
  }

  let eventId: string | null = existing?.id ?? null;
  if (existing) {
    const { error } = await admin.from("lead_events").update({ payload }).eq("id", existing.id);
    if (error) { console.error("[webhook/api4com] update falhou:", error.message); return NextResponse.json({ ok: false, error: error.message }); }
  } else {
    const { data: ins, error } = await admin.from("lead_events").insert({
      lead_id: leadId, tipo: "ligacao", actor_email: actorEmail, actor_name: memberName, payload,
    }).select("id").single();
    if (error) { console.error("[webhook/api4com] insert falhou:", error.message); return NextResponse.json({ ok: false, error: error.message }); }
    eventId = ins?.id ?? null;
  }

  // Best-effort: baixa o mp3 pro nosso storage já (se ainda não tem path). O cron
  // diário /api/cron/migrate-recordings pega os que não vierem agora.
  const recNow = payload.recording as { path?: string } | undefined;
  if (recNow && !recNow.path && body.recordUrl && eventId) {
    const stored = await fetchAndStoreRecording(admin, { leadId, callId, recordUrl: body.recordUrl });
    if (stored) {
      const recording = { ...recNow, path: stored.path, stored_at: new Date().toISOString() };
      await admin.from("lead_events").update({ payload: { ...payload, recording } }).eq("id", eventId);
    }
  }

  // Reaquecimento: só atendimento real (não caixa postal) conta como contato.
  if (outcome === "atendeu") {
    await admin.from("leads").update({ last_inbound_at: new Date().toISOString() }).eq("id", leadId);
  }

  return NextResponse.json({ ok: true });
}
