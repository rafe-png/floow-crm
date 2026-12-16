"use client";

/**
 * Gerenciador SINGLETON do webphone embutido (SIP sobre WebRTC via JsSIP).
 *
 * Por que JsSIP direto (e não a libwebphone da API4COM): a libwebphone deles é
 * CommonJS cru (não está no npm, não tem build de navegador) — impossível incluir
 * via <script>. A libwebphone é só um wrapper do JsSIP, que é a engine real de SIP
 * sobre WebSocket, está no npm e é empacotável. Falamos o mesmo SIP com o servidor
 * da API4COM, lemos o header custom X-Api4comintegratedcall na INVITE que entra e
 * controlamos o áudio nós mesmos (toca a voz do lead num <audio> que criamos).
 *
 * Fluxo: a API4COM origina via POST /calls → o servidor LIGA pro nosso ramal (INVITE
 * entra aqui, marcada com X-Api4comintegratedcall:true) → auto-atendemos → a API
 * disca pro lead e faz a ponte. O vendedor fala pelo microfone do PC.
 *
 * Precisa ser montado onde NÃO recarrega ao navegar (AppShell): recarregar encerra
 * a ligação. Uma instância por ramal. UI assina via useSyncExternalStore.
 */

export type WebphoneStatus =
  | "idle" | "loading" | "connecting" | "online"
  | "calling" | "incall" | "offline" | "error";

// Ligação que acabou e está esperando o vendedor marcar o resultado (popup).
export type PendingOutcome = { callId: string | null; leadId: string; label: string | null };

export type WebphoneSnapshot = {
  status: WebphoneStatus;
  label: string | null;
  startedAt: number | null;
  muted: boolean;
  error: string | null;
  pendingOutcome: PendingOutcome | null;
};

const SERVER_SNAPSHOT: WebphoneSnapshot = { status: "idle", label: null, startedAt: null, muted: false, error: null, pendingOutcome: null };
let snapshot: WebphoneSnapshot = { ...SERVER_SNAPSHOT };
const listeners = new Set<() => void>();
function set(patch: Partial<WebphoneSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((l) => l());
}

/* eslint-disable @typescript-eslint/no-explicit-any */
let JsSIP: any = null;
let ua: any = null;
let session: any = null;
let remoteAudio: HTMLAudioElement | null = null;
let onlinePromise: Promise<boolean> | null = null;
let micPrimed = false;

// Servidores ICE (STUN/TURN) do WebRTC. A API4COM NÃO publica STUN/TURN (o webphone
// oficial deles sobe com lista vazia e confia no SBC pra atravessar o NAT) — mas como
// o nosso phone é JsSIP próprio, adicionar STUN gera candidatos srflx e resolve o
// áudio de MÃO ÚNICA (a voz do vendedor não chegava ao servidor → a gravação saía só
// com a voz do lead) na grande maioria das redes. NAT simétrico/firewall corporativo
// ainda exige um TURN relay — quando a API4COM fornecer um, basta setar a env
// API4COM_ICE_SERVERS (a rota /api/calls/sip-config repassa) SEM mexer no código.
const DEFAULT_ICE: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];
let iceServers: RTCIceServer[] = DEFAULT_ICE;
// Ligação em andamento (pra, no fim, abrir o popup de resultado amarrado ao call_id).
// providerCallId = id REAL da API4COM (devolvido pela originação na rota /calls), o
// único aceito no POST /calls/{id}/hangup — usado pra derrubar a ponte no servidor.
let currentCall: { callId: string | null; providerCallId: string | null; leadId: string; label: string | null } | null = null;

function remoteAudioEl(): HTMLAudioElement {
  if (remoteAudio) return remoteAudio;
  const el = document.createElement("audio");
  el.autoplay = true;
  el.setAttribute("playsinline", "true");
  el.style.display = "none";
  document.body.appendChild(el);
  remoteAudio = el;
  return el;
}

function attachRemoteAudio(pc: any) {
  if (!pc) return;
  const el = remoteAudioEl();
  const play = (stream: MediaStream) => { el.srcObject = stream; el.play().catch(() => { /* autoplay pode falhar silenciosamente */ }); };
  try {
    pc.addEventListener("track", (ev: any) => {
      if (ev.streams && ev.streams[0]) play(ev.streams[0]);
      else if (ev.track) play(new MediaStream([ev.track]));
    });
  } catch { /* ignore */ }
  // Fallback: monta a stream a partir dos receivers já presentes.
  try {
    const tracks = (pc.getReceivers?.() ?? []).map((r: any) => r.track).filter(Boolean);
    if (tracks.length) play(new MediaStream(tracks));
  } catch { /* ignore */ }
}

function endCall() {
  session = null;
  // Ligação originada por nós (tem currentCall) → abre o popup "Como foi a ligação?".
  const call = currentCall;
  currentCall = null;
  set({
    status: ua ? "online" : "offline",
    startedAt: null,
    label: null,
    muted: false,
    error: null,
    pendingOutcome: call ? { callId: call.callId, leadId: call.leadId, label: call.label } : snapshot.pendingOutcome,
  });
}

function bindSession(s: any, request: any) {
  s.on("peerconnection", (e: any) => attachRemoteAudio(e?.peerconnection));
  s.on("accepted", () => { if (snapshot.status !== "incall") set({ status: "incall", startedAt: Date.now(), muted: false }); });
  s.on("confirmed", () => {
    if (snapshot.status !== "incall") set({ status: "incall", startedAt: Date.now(), muted: false });
    attachRemoteAudio(s.connection);
  });
  s.on("ended", () => endCall());
  s.on("failed", () => { if (snapshot.status === "calling") set({ error: "a ligação não completou" }); endCall(); });
  void request;
}

function bindUA(u: any) {
  u.on("disconnected", () => { if (snapshot.status !== "incall" && snapshot.status !== "calling") set({ status: "offline" }); });
  u.on("registered", () => { if (snapshot.status !== "incall" && snapshot.status !== "calling") set({ status: "online", error: null }); });
  u.on("unregistered", () => { if (snapshot.status !== "incall" && snapshot.status !== "calling") set({ status: "offline" }); });
  u.on("registrationFailed", (e: any) => set({ status: "error", error: "falha ao registrar no SIP" + (e?.cause ? ` (${e.cause})` : "") }));
  u.on("newRTCSession", (data: any) => {
    const s = data?.session;
    if (!s || s.direction !== "incoming") return; // não originamos do navegador
    const integrated = data?.request?.getHeader?.("X-Api4comintegratedcall") === "true";
    if (!integrated || session) { try { s.terminate(); } catch { /* ignore */ } return; }
    session = s;
    bindSession(s, data.request);
    try {
      // pcConfig com iceServers → candidatos srflx/relay (corrige áudio de mão única).
      s.answer({ mediaConstraints: { audio: true, video: false }, pcConfig: { iceServers, rtcpMuxPolicy: "require" } });
    } catch { /* ignore */ }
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
    if (snapshot.status === "offline" || snapshot.status === "idle") set({ status: "online" });
    return true;
  }
  if (onlinePromise) return onlinePromise;
  onlinePromise = (async () => {
    try {
      set({ status: "loading", error: null });
      if (!JsSIP) {
        const mod = await import("jssip");
        JsSIP = mod.default ?? mod;
        try { JsSIP.debug?.disable?.(); } catch { /* ignore */ }
      }
      // Permissão do microfone AGORA (dentro do gesto do clique) pra o answer() depois funcionar.
      try { await primeMic(); } catch { throw new Error("permita o acesso ao microfone pra ligar"); }

      const r = await fetch("/api/calls/sip-config", { credentials: "include" });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; domain?: string; username?: string; password?: string; wss?: string; iceServers?: RTCIceServer[] };
      if (!r.ok || !j.ok || !j.domain || !j.username || !j.wss) throw new Error(j.error || "sem configuração SIP");
      // STUN/TURN do servidor (env API4COM_ICE_SERVERS), com fallback pro STUN padrão.
      iceServers = Array.isArray(j.iceServers) && j.iceServers.length ? j.iceServers : DEFAULT_ICE;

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
          user_agent: "floow-crm-webphone",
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
  if (!online) throw new Error(snapshot.error || "o webphone não ficou online");
  set({ status: "calling", label: opts.label ?? null, error: null });
  try {
    const r = await fetch("/api/calls/originate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ leadId: opts.leadId, phone: opts.phone }),
    });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; id?: string; providerCallId?: string };
    if (!r.ok || !j.ok) throw new Error(j.error || "não consegui iniciar a ligação");
    // 200 = a ponte foi estabelecida; a INVITE que entra auto-atende e vira "incall".
    // Guarda a ligação pra, no fim, abrir o popup de resultado amarrado ao call_id.
    currentCall = { callId: j.id ?? null, providerCallId: j.providerCallId ?? null, leadId: opts.leadId, label: opts.label ?? null };
  } catch (e) {
    set({ status: ua ? "online" : "offline", label: null });
    throw e;
  }
}

// Vendedor marcou o resultado no popup → grava (vira a verdade) e fecha o popup.
async function submitOutcome(outcome: string): Promise<void> {
  const p = snapshot.pendingOutcome;
  set({ pendingOutcome: null });
  if (!p) return;
  try {
    await fetch("/api/calls/outcome", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ callId: p.callId, leadId: p.leadId, outcome }),
    });
  } catch { /* o webhook ainda registra o automático como fallback */ }
}

function dismissOutcome() {
  set({ pendingOutcome: null });
}

function hangup() {
  // Pega os ids ANTES do endCall() limpar o currentCall.
  const call = currentCall;
  // 1) BYE do SIP local: derruba JÁ a perna do webphone (UX imediata).
  try { session?.terminate(); } catch { /* ignore */ }
  try { ua?.terminateSessions?.(); } catch { /* ignore */ }
  endCall();
  // 2) Desligamento AUTORITATIVO no servidor (POST /calls/{id}/hangup pelo id REAL da
  //    API4COM). Só o BYE local NÃO derruba a ponte: a perna do LEAD continua na linha,
  //    cai no correio de voz, grava e deixa recado — isso não pode acontecer. Usamos o
  //    providerCallId (id do originate na rota /calls, aceito no hangup); como cada
  //    ligação tem id próprio, desligar o id DESTA chamada nunca corta outra. Antes isso
  //    quebrava porque mandava o correlationId (nosso UUID) no lugar. Fire-and-forget.
  const id = call?.providerCallId;
  if (id) {
    fetch("/api/calls/hangup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ callId: id }),
    }).catch(() => { /* best-effort: o webhook ainda finaliza o evento */ });
  }
}

function toggleMute() {
  if (!session) return;
  try {
    if (snapshot.muted) session.unmute({ audio: true });
    else session.mute({ audio: true });
    set({ muted: !snapshot.muted });
  } catch { /* ignore */ }
}

export const webphoneManager = {
  subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; },
  getSnapshot(): WebphoneSnapshot { return snapshot; },
  getServerSnapshot(): WebphoneSnapshot { return SERVER_SNAPSHOT; },
  ensureOnline,
  placeCall,
  hangup,
  toggleMute,
  submitOutcome,
  dismissOutcome,
};
