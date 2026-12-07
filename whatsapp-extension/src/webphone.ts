// Webphone embutido da EXTENSÃO (SIP sobre WebRTC via JsSIP), rodando no content
// script sobre o WhatsApp Web. As conexões do content script usam as permissões da
// EXTENSÃO (host_permissions), não a CSP da página — por isso o WebSocket pro SIP
// funciona aqui dentro. Mesmo motor do webphone do CRM, mas autenticando as rotas
// (/api/calls/sip-config e /api/calls/originate) por Bearer do token da sessão.
//
// Fluxo: a API4COM origina via POST /calls → liga pro nosso ramal (INVITE entra
// marcada com X-Api4comintegratedcall) → auto-atendemos → ponte pro lead. O áudio
// do lead toca num <audio> criado na página; o microfone é o do WhatsApp Web.

import JsSIP from "jssip";
import { supabase } from "./supabaseClient";
import { APP_URL } from "./config";

export type WpStatus =
  | "idle" | "loading" | "connecting" | "online"
  | "calling" | "incall" | "offline" | "error";

export type WpState = {
  status: WpStatus;
  label: string | null;
  startedAt: number | null;
  muted: boolean;
  error: string | null;
};

let state: WpState = { status: "idle", label: null, startedAt: null, muted: false, error: null };
const subs = new Set<(s: WpState) => void>();
function set(patch: Partial<WpState>) {
  state = { ...state, ...patch };
  subs.forEach((f) => { try { f(state); } catch { /* ignore */ } });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
let ua: any = null;
let session: any = null;
let remoteAudio: HTMLAudioElement | null = null;
let onlinePromise: Promise<boolean> | null = null;
let micPrimed = false;
// Ligação em andamento + callback de "acabou" (pra abrir o popup de resultado).
// providerCallId = id REAL da API4COM (aceito no POST /calls/{id}/hangup).
type CurrentCall = { callId: string | null; providerCallId: string | null; leadId: string; label: string | null };
let currentCall: CurrentCall | null = null;
let onEnded: ((c: CurrentCall) => void) | null = null;

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function remoteAudioEl(): HTMLAudioElement {
  if (remoteAudio) return remoteAudio;
  const el = document.createElement("audio");
  el.autoplay = true;
  el.setAttribute("playsinline", "true");
  el.style.display = "none";
  el.id = "floow-webphone-audio";
  document.body.appendChild(el);
  remoteAudio = el;
  return el;
}

function attachRemoteAudio(pc: any) {
  if (!pc) return;
  const el = remoteAudioEl();
  const play = (stream: MediaStream) => { el.srcObject = stream; el.play().catch(() => { /* ignore */ }); };
  try {
    pc.addEventListener("track", (ev: any) => {
      if (ev.streams && ev.streams[0]) play(ev.streams[0]);
      else if (ev.track) play(new MediaStream([ev.track]));
    });
  } catch { /* ignore */ }
  try {
    const tracks = (pc.getReceivers?.() ?? []).map((r: any) => r.track).filter(Boolean);
    if (tracks.length) play(new MediaStream(tracks));
  } catch { /* ignore */ }
}

function endCall() {
  const call = currentCall;
  currentCall = null;
  session = null;
  set({ status: ua ? "online" : "offline", startedAt: null, label: null, muted: false });
  // Ligação originada por nós → abre o popup "Como foi a ligação?".
  if (call && onEnded) { try { onEnded(call); } catch { /* ignore */ } }
}

function bindSession(s: any) {
  s.on("peerconnection", (e: any) => attachRemoteAudio(e?.peerconnection));
  s.on("accepted", () => { if (state.status !== "incall") set({ status: "incall", startedAt: Date.now(), muted: false }); });
  s.on("confirmed", () => {
    if (state.status !== "incall") set({ status: "incall", startedAt: Date.now(), muted: false });
    attachRemoteAudio(s.connection);
  });
  s.on("ended", () => endCall());
  s.on("failed", () => { if (state.status === "calling") set({ error: "a ligação não completou" }); endCall(); });
}

function bindUA(u: any) {
  u.on("disconnected", () => { if (state.status !== "incall" && state.status !== "calling") set({ status: "offline" }); });
  u.on("registered", () => { if (state.status !== "incall" && state.status !== "calling") set({ status: "online", error: null }); });
  u.on("unregistered", () => { if (state.status !== "incall" && state.status !== "calling") set({ status: "offline" }); });
  u.on("registrationFailed", (e: any) => set({ status: "error", error: "falha ao registrar no SIP" + (e?.cause ? ` (${e.cause})` : "") }));
  u.on("newRTCSession", (data: any) => {
    const s = data?.session;
    if (!s || s.direction !== "incoming") return;
    const integrated = data?.request?.getHeader?.("X-Api4comintegratedcall") === "true";
    if (!integrated || session) { try { s.terminate(); } catch { /* ignore */ } return; }
    session = s;
    bindSession(s);
    try { s.answer({ mediaConstraints: { audio: true, video: false } }); } catch { /* ignore */ }
  });
}

async function primeMic(): Promise<void> {
  if (micPrimed) return;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  stream.getTracks().forEach((t) => t.stop());
  micPrimed = true;
}

function waitRegistered(ms: number): Promise<boolean> {
  if (ua?.isRegistered?.()) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (ua?.isRegistered?.()) { clearInterval(iv); resolve(true); }
      else if (Date.now() - t0 > ms) { clearInterval(iv); resolve(false); }
    }, 300);
  });
}

async function ensureOnline(): Promise<boolean> {
  if (ua?.isRegistered?.()) {
    if (state.status === "offline" || state.status === "idle") set({ status: "online" });
    return true;
  }
  if (onlinePromise) return onlinePromise;
  onlinePromise = (async () => {
    try {
      set({ status: "loading", error: null });
      try { JsSIP.debug?.disable?.(); } catch { /* ignore */ }
      try { await primeMic(); } catch { throw new Error("permita o acesso ao microfone pra ligar"); }

      const r = await fetch(`${APP_URL}/api/calls/sip-config`, { headers: { ...(await authHeader()) } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok || !j.domain || !j.username || !j.wss) throw new Error(j.error || "sem configuração SIP");

      set({ status: "connecting" });
      if (!ua) {
        const socket = new JsSIP.WebSocketInterface(j.wss);
        ua = new JsSIP.UA({
          sockets: [socket],
          uri: `sip:${j.username}@${j.domain}`,
          password: j.password || "",
          authorization_user: j.username,
          register: true,
          register_expires: 600,
          session_timers: false,
          user_agent: "floow-ext-webphone",
        });
        bindUA(ua);
        ua.start();
      } else {
        try { ua.register(); } catch { /* ignore */ }
      }
      const ok = await waitRegistered(15000);
      set({ status: ok ? "online" : "error", error: ok ? null : "o webphone não registrou no SIP (tempo esgotado)" });
      return ok;
    } catch (e) {
      set({ status: "error", error: e instanceof Error ? e.message : "erro ao conectar o webphone" });
      return false;
    } finally {
      onlinePromise = null;
    }
  })();
  return onlinePromise;
}

async function placeCall(opts: { leadId: string; phone?: string; label?: string }): Promise<void> {
  const online = await ensureOnline();
  if (!online) throw new Error(state.error || "o webphone não ficou online");
  set({ status: "calling", label: opts.label ?? null, error: null });
  try {
    const r = await fetch(`${APP_URL}/api/calls/originate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeader()) },
      body: JSON.stringify({ leadId: opts.leadId, phone: opts.phone }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || "não consegui iniciar a ligação");
    // Guarda a ligação pra abrir o popup de resultado no fim (amarrado ao call_id).
    currentCall = { callId: (j.id as string) ?? null, providerCallId: (j.providerCallId as string) ?? null, leadId: opts.leadId, label: opts.label ?? null };
  } catch (e) {
    set({ status: ua ? "online" : "offline", label: null });
    throw e;
  }
}

// Vendedor marcou o resultado no popup → grava no CRM (vira a verdade).
async function submitOutcome(callId: string | null, leadId: string, outcome: string): Promise<void> {
  try {
    await fetch(`${APP_URL}/api/calls/outcome`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeader()) },
      body: JSON.stringify({ callId, leadId, outcome }),
    });
  } catch { /* o webhook registra o automático como fallback */ }
}

function hangup() {
  // Pega os ids ANTES do endCall() limpar o currentCall.
  const call = currentCall;
  // 1) BYE do SIP local: derruba JÁ a perna do webphone.
  try { session?.terminate(); } catch { /* ignore */ }
  try { ua?.terminateSessions?.(); } catch { /* ignore */ }
  endCall();
  // 2) Desligamento AUTORITATIVO no servidor pelo id REAL da API4COM (providerCallId).
  //    Só o BYE local NÃO derruba a ponte → a perna do LEAD seguia pro correio de voz,
  //    gravava e deixava recado. Cada ligação tem id próprio, então desligar o id DESTA
  //    nunca corta outra (o bug antigo mandava o correlationId no lugar). Fire-and-forget.
  const id = call?.providerCallId;
  if (id) {
    void (async () => {
      try {
        await fetch(`${APP_URL}/api/calls/hangup`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(await authHeader()) },
          body: JSON.stringify({ callId: id }),
        });
      } catch { /* best-effort: o webhook ainda finaliza o evento */ }
    })();
  }
}

function toggleMute() {
  if (!session) return;
  try {
    if (state.muted) session.unmute({ audio: true });
    else session.mute({ audio: true });
    set({ muted: !state.muted });
  } catch { /* ignore */ }
}

export const extWebphone = {
  subscribe(cb: (s: WpState) => void) { subs.add(cb); cb(state); return () => { subs.delete(cb); }; },
  getState(): WpState { return state; },
  ensureOnline,
  placeCall,
  hangup,
  toggleMute,
  submitOutcome,
  setOnCallEnded(cb: (c: CurrentCall) => void) { onEnded = cb; },
};
