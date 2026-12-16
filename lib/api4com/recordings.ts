/**
 * Gravações da API4COM → nosso storage.
 *
 * O webhook da API4COM traz um `recordUrl` (mp3 público/pré-assinado hospedado NO
 * SERVIDOR DELES). Isso toca na timeline, mas o arquivo depende da API4COM pra
 * sempre (retenção, conta cancelada, link que expira). Aqui baixamos esse mp3 e
 * guardamos no nosso bucket privado `call-recordings` (o mesmo das gravações do
 * WhatsApp) — aí a gravação passa a MORAR no CRM.
 *
 * O arquivo pode levar alguns minutos pra ficar pronto depois que a ligação cai.
 * Por isso: o webhook tenta na hora (best-effort) e um cron diário varre os que
 * ainda não vieram. Em qualquer caso o link externo fica como rede de segurança,
 * então a gravação nunca some da timeline enquanto a migração não acontece.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

const BUCKET = "call-recordings";
const MAX_BYTES = 80 * 1024 * 1024; // 80MB — gravação de voz nunca chega perto
const FETCH_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 8; // depois disso desiste (provavelmente a API4COM já purgou)
const MAX_AGE_HOURS = 24 * 7; // janela pra migrar antes da retenção da API4COM

// Formato gravado no payload.recording do lead_event.
export type RecordingPayload = {
  url?: string;
  path?: string;
  name?: string;
  durationMs?: number;
  stored_at?: string;        // quando migramos pro nosso bucket
  migrate_attempts?: number; // tentativas de download que falharam
  migrate_failed?: boolean;  // desistimos (fica só o link externo)
};

/**
 * Baixa o mp3 da `recordUrl` e sobe pro bucket `call-recordings`.
 * Retorna o path dentro do bucket, ou null se não deu (arquivo ainda não pronto,
 * link quebrado, etc.) — nesse caso o chamador mantém o link externo.
 */
export async function fetchAndStoreRecording(
  admin: SupabaseClient,
  { leadId, callId, recordUrl }: { leadId: string; callId: string; recordUrl: string },
): Promise<{ path: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(recordUrl, { signal: controller.signal });
    if (!res.ok) return null; // 404/403 = ainda não pronto ou sem acesso
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > MAX_BYTES) return null;

    const ct = res.headers.get("content-type") || "";
    const contentType = ct.startsWith("audio/") ? ct : "audio/mpeg";
    const path = `${leadId}/api4com-${callId}.mp3`;

    const { error } = await admin.storage
      .from(BUCKET)
      .upload(path, new Blob([buf], { type: contentType }), { contentType, upsert: true });
    if (error) {
      console.error("[api4com/recordings] upload falhou:", error.message);
      return null;
    }
    return { path };
  } catch {
    return null; // timeout / rede / abort → tenta de novo no cron
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Varre os lead_events de ligação da API4COM cuja gravação ainda só tem link
 * externo (sem `path`) e tenta trazer o arquivo pro nosso bucket. Idempotente:
 * quem já tem path é ignorado; quem falha ganha +1 tentativa; depois de
 * MAX_ATTEMPTS ou da janela de retenção, marca migrate_failed e para de tentar.
 */
export async function migratePendingRecordings(
  admin: SupabaseClient,
  { limit = 50 }: { limit?: number } = {},
): Promise<{ scanned: number; migrated: number; stillPending: number; gaveUp: number }> {
  // Baixa os eventos de ligação mais recentes e filtra em JS (o volume é baixo e
  // evita a fragilidade de filtrar JSON aninhado no PostgREST).
  const { data, error } = await admin
    .from("lead_events")
    .select("id, lead_id, created_at, payload")
    .eq("tipo", "ligacao")
    .order("created_at", { ascending: false })
    .limit(400);
  if (error || !data) return { scanned: 0, migrated: 0, stillPending: 0, gaveUp: 0 };

  const ageCutoff = Date.now() - MAX_AGE_HOURS * 3_600_000;
  const pending = data.filter((ev) => {
    const p = (ev.payload ?? {}) as { via?: string; recording?: RecordingPayload };
    const rec = p.recording;
    return (
      p.via === "api4com" &&
      rec?.url &&
      !rec.path &&
      !rec.migrate_failed
    );
  });

  let migrated = 0;
  let stillPending = 0;
  let gaveUp = 0;

  for (const ev of pending.slice(0, limit)) {
    const p = (ev.payload ?? {}) as Record<string, unknown> & { recording?: RecordingPayload };
    const rec = p.recording as RecordingPayload;
    const callId = typeof p.call_id === "string" ? p.call_id : ev.id;

    const stored = await fetchAndStoreRecording(admin, {
      leadId: ev.lead_id as string,
      callId,
      recordUrl: rec.url as string,
    });

    if (stored) {
      const nextRec: RecordingPayload = { ...rec, path: stored.path, stored_at: new Date().toISOString() };
      delete nextRec.migrate_attempts;
      await admin.from("lead_events").update({ payload: { ...p, recording: nextRec } }).eq("id", ev.id);
      migrated++;
    } else {
      const attempts = (rec.migrate_attempts ?? 0) + 1;
      const tooOld = new Date(ev.created_at as string).getTime() < ageCutoff;
      const nextRec: RecordingPayload = { ...rec, migrate_attempts: attempts };
      if (attempts >= MAX_ATTEMPTS || tooOld) {
        nextRec.migrate_failed = true;
        gaveUp++;
      } else {
        stillPending++;
      }
      await admin.from("lead_events").update({ payload: { ...p, recording: nextRec } }).eq("id", ev.id);
    }
  }

  return { scanned: pending.length, migrated, stillPending, gaveUp };
}
