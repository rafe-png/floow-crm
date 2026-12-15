// Helpers do Z-API (envio de áudio) + turno do dia. Usado no webhook (automação).

export type ZapiInstance = { instanceId: string; token: string; clientToken?: string | null };
export type Turno = "dia" | "tarde" | "noite";

// Turno pelo horário de Brasília (UTC-3, sem horário de verão).
// Manhã/"dia" (bom dia) 05–11:59 · Tarde 12–17:59 · Noite 18h–04:59.
// A manhã começa às 5h de propósito: antes era 9h, então leads de 6–8h caíam no
// "noite" e recebiam "boa noite" de manhã (bug).
export function turnoAgora(now: Date = new Date()): Turno {
  const h = (now.getUTCHours() - 3 + 24) % 24;
  if (h >= 5 && h < 12) return "dia";
  if (h >= 12 && h < 18) return "tarde";
  return "noite";
}

// Envia um áudio (voice note) pelo Z-API.
// `delayTypingSec` = quantos segundos o WhatsApp mostra "🎙️ gravando áudio…"
// antes de mandar (parâmetro `delayTyping` da Z-API, 1–15s). Deixa natural.
export async function sendAudioZapi(
  inst: ZapiInstance,
  phoneDigits: string,
  audioUrl: string,
  delayTypingSec = 0,
) {
  const url = `https://api.z-api.io/instances/${inst.instanceId}/token/${inst.token}/send-audio`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (inst.clientToken) headers["Client-Token"] = inst.clientToken;
  const body: Record<string, unknown> = { phone: phoneDigits, audio: audioUrl, waveform: true };
  if (delayTypingSec > 0) body.delayTyping = Math.min(15, Math.max(1, Math.round(delayTypingSec)));
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text().catch(() => "");
  return { ok: res.ok, status: res.status, body: text.slice(0, 300) };
}

// Envia uma mensagem de TEXTO pelo Z-API (usada pelo chat do CRM).
export async function sendTextZapi(inst: ZapiInstance, phoneDigits: string, message: string) {
  const url = `https://api.z-api.io/instances/${inst.instanceId}/token/${inst.token}/send-text`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (inst.clientToken) headers["Client-Token"] = inst.clientToken;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ phone: phoneDigits, message }) });
  const json = (await res.json().catch(() => ({}))) as { messageId?: string; id?: string; error?: string; message?: string };
  return { ok: res.ok, status: res.status, messageId: json.messageId ?? json.id ?? null, error: json.error ?? json.message ?? null };
}

// ============================================================
// Histórico de conversa (backfill) + mapeamento de mensagem do Z-API.
// ============================================================

// Forma solta de uma mensagem do Z-API (webhook "Ao receber/Ao enviar" e chat-messages
// têm o MESMO formato de conteúdo). Campos opcionais — lemos defensivamente.
export type ZapiMessage = {
  messageId?: string;
  fromMe?: boolean;
  momment?: number;      // timestamp em ms (sim, "momment" — grafia do Z-API)
  phone?: string;
  connectedPhone?: string;
  instanceId?: string;
  senderName?: string;
  chatName?: string;
  type?: string;
  text?: { message?: string };
  image?: { imageUrl?: string; caption?: string; mimeType?: string };
  audio?: { audioUrl?: string; mimeType?: string };
  video?: { videoUrl?: string; caption?: string; mimeType?: string };
  document?: { documentUrl?: string; fileName?: string; title?: string; mimeType?: string; caption?: string };
  sticker?: { stickerUrl?: string };
};

export type MappedMessage = {
  zapiMessageId: string | null;
  fromMe: boolean;
  ts: string;            // ISO
  type: string;          // text | image | audio | video | document | sticker | other
  body: string | null;
  mediaUrl: string | null;
  mediaMime: string | null;
  mediaFilename: string | null;
  senderName: string | null;
};

// Converte uma mensagem do Z-API no nosso formato (webhook e backfill usam isto).
export function mapZapiMessage(m: ZapiMessage): MappedMessage {
  const ts = m.momment && m.momment > 0 ? new Date(m.momment).toISOString() : new Date().toISOString();
  const base = {
    zapiMessageId: m.messageId ?? null,
    fromMe: !!m.fromMe,
    ts,
    senderName: m.senderName ?? m.chatName ?? null,
    body: null as string | null,
    mediaUrl: null as string | null,
    mediaMime: null as string | null,
    mediaFilename: null as string | null,
  };
  if (m.image?.imageUrl) return { ...base, type: "image", body: m.image.caption ?? null, mediaUrl: m.image.imageUrl, mediaMime: m.image.mimeType ?? null };
  if (m.audio?.audioUrl) return { ...base, type: "audio", mediaUrl: m.audio.audioUrl, mediaMime: m.audio.mimeType ?? null };
  if (m.video?.videoUrl) return { ...base, type: "video", body: m.video.caption ?? null, mediaUrl: m.video.videoUrl, mediaMime: m.video.mimeType ?? null };
  if (m.document?.documentUrl) return { ...base, type: "document", body: m.document.caption ?? null, mediaUrl: m.document.documentUrl, mediaMime: m.document.mimeType ?? null, mediaFilename: m.document.fileName ?? m.document.title ?? null };
  if (m.sticker?.stickerUrl) return { ...base, type: "sticker", mediaUrl: m.sticker.stickerUrl };
  if (m.text?.message != null) return { ...base, type: "text", body: m.text.message };
  return { ...base, type: "other" };
}

// Puxa as últimas N mensagens de um chat (histórico) de uma instância.
export async function fetchChatMessages(inst: ZapiInstance, phoneDigits: string, amount = 60) {
  const url = `https://api.z-api.io/instances/${inst.instanceId}/token/${inst.token}/chat-messages/${phoneDigits}?amount=${amount}`;
  const headers: Record<string, string> = {};
  if (inst.clientToken) headers["Client-Token"] = inst.clientToken;
  try {
    const res = await fetch(url, { headers });
    if (!res.ok) return { ok: false, status: res.status, messages: [] as ZapiMessage[] };
    const json = await res.json().catch(() => null);
    const arr = Array.isArray(json)
      ? json
      : (json?.messages ?? json?.data ?? []);
    return { ok: true, status: res.status, messages: (arr as ZapiMessage[]) ?? [] };
  } catch {
    return { ok: false, status: 0, messages: [] as ZapiMessage[] };
  }
}
