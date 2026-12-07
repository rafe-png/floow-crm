// Lê a conversa aberta no WhatsApp Web. O HTML é ofuscado e muda às vezes — por
// isso tentamos várias fontes: o telefone vem do data-id das mensagens (JID
// "<fromMe>_<telefone>@c.us_<msgId>"), com o título do header como apoio.

// Identificador da conversa aberta. Pega o JID das mensagens (dentro do #main):
// pode ser telefone real (@c.us / @s.whatsapp.net) OU um @lid (ID interno que o
// WhatsApp usa por privacidade). O webhook do Z-API salva o MESMO id no lead, então
// casar @lid-com-@lid funciona igual telefone-com-telefone.
export function readActiveChatPhone(): string | null {
  const main = document.querySelector("#main");
  if (!main) return null;
  // Só o data-id das MENSAGENS (contato da conversa aberta). NÃO varremos todos os
  // atributos — isso pegava um JID solto/persistente e vinculava sempre o mesmo lead.
  const RE = /(\d{8,})@(?:c\.us|s\.whatsapp\.net|lid)/;
  let lidFallback: string | null = null;
  for (const n of Array.from(main.querySelectorAll("[data-id]"))) {
    const id = n.getAttribute("data-id") || "";
    const m = id.match(RE);
    if (!m) continue;
    if (id.includes("@lid")) { lidFallback = lidFallback ?? m[1]; continue; }
    return m[1]; // telefone real tem prioridade sobre @lid
  }
  return lidFallback;
}

// Textos do header que NÃO são o nome do contato (status, dicas, rótulos).
// O WhatsApp mostra "online", "digitando…", "visto por último…" logo abaixo do
// nome — sem filtrar, a extensão pegava "online" como se fosse o nome.
const NOT_A_NAME =
  /^(online|digitando|gravando|typing|recording|visto por|last seen|online h|clique para|click here|toque para|tap here|conta comercial|business account|carregando|loading|criptografia|encrypted)/i;

// Título da conversa aberta: nome do contato (salvo) OU o número (não salvo).
export function readActiveChatTitle(): string | null {
  const main = document.querySelector("#main");
  if (!main) return null;
  const header = main.querySelector("header");
  if (!header) return null;

  // Junta os candidatos (spans com title + spans de texto) e devolve o 1º que
  // parece um nome de verdade (não é status/dica).
  const candidates: string[] = [];
  header.querySelectorAll("span[title]").forEach((el) => {
    const t = (el as HTMLElement).getAttribute("title")?.trim();
    if (t) candidates.push(t);
  });
  header.querySelectorAll('span[dir="auto"]').forEach((el) => {
    const t = el.textContent?.trim();
    if (t) candidates.push(t);
  });

  for (const c of candidates) {
    if (c.length >= 2 && !NOT_A_NAME.test(c)) return c;
  }
  return null;
}

// Tenta iniciar a ligação de VOZ nativa do WhatsApp Web (clica no botão do topo
// da conversa). Best-effort: o HTML é ofuscado, então varremos os botões do header
// procurando o de voz (evitando o de vídeo). Retorna true se achou e clicou.
export function startNativeCall(): boolean {
  const header = document.querySelector("#main header");
  if (!header) return false;

  // Varre TUDO no header que tenha rótulo ou ícone (aria-label/title/data-icon),
  // inclusive nós aninhados. O HTML é ofuscado e muda de tempos em tempos, então
  // olhamos o rótulo do próprio elemento E de qualquer data-icon dentro dele.
  const els = Array.from(header.querySelectorAll<HTMLElement>("[aria-label],[title],[data-icon],button,[role=button]"));
  const labelOf = (el: HTMLElement): string => {
    const own = (el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("data-icon") || "").toLowerCase();
    if (own) return own;
    // Sem rótulo próprio → tenta o data-icon de um filho (o SVG do ícone).
    const ic = el.querySelector("[data-icon]")?.getAttribute("data-icon") || "";
    return ic.toLowerCase();
  };
  const isVideo = (l: string) => /v[ií]deo|video|cam/.test(l);
  const isVoice = (l: string) => /voz|voice|chamada de voz|audio.?call|call|ligar|phone|telefone|discar/.test(l);

  // 1ª passada: rótulo claramente de VOZ (e não de vídeo).
  for (const el of els) {
    const label = labelOf(el);
    if (!label || isVideo(label)) continue;
    if (isVoice(label)) {
      const clickable = (el.closest('[role="button"],button,a,div[role="button"]') as HTMLElement) || el;
      clickable.click();
      return true;
    }
  }
  // 2ª passada (fallback): há exatamente um botão de "chamada" além do de vídeo.
  // Pega o primeiro rótulo que fala em chamada/call e não é vídeo.
  for (const el of els) {
    const label = labelOf(el);
    if (!label || isVideo(label)) continue;
    if (/chamada|call/.test(label)) {
      const clickable = (el.closest('[role="button"],button,a,div[role="button"]') as HTMLElement) || el;
      clickable.click();
      return true;
    }
  }
  return false;
}

// ============================================================
// Abrir uma conversa SEM recarregar o WhatsApp (usa a busca interna).
// Digita o número na caixa de pesquisa, espera o resultado e clica — a SPA do
// WhatsApp abre o chat na hora. Confirma pelo número aberto; se não bater/achar,
// devolve false (o content.ts cai no fallback de recarregar por URL).
// ============================================================
function getSearchBox(): HTMLElement | null {
  // A caixa de busca é um contenteditable; o seletor muda entre versões. Tenta várias.
  return (
    document.querySelector('#side div[contenteditable="true"][role="textbox"]') ||
    document.querySelector('#side div[contenteditable="true"]') ||
    document.querySelector('[data-tab="3"][contenteditable="true"]') ||
    document.querySelector('div[contenteditable="true"][data-tab="3"]') ||
    document.querySelector('#pane-side div[contenteditable="true"]')
  ) as HTMLElement | null;
}

// Digita no editor CONTROLADO do WhatsApp (React/Lexical). Mutar textContent direto
// não dispara a busca — por isso tentamos execCommand, depois um evento de PASTE
// (que o editor trata), e confirmamos lendo o texto de volta. Retorna o que ficou lá.
function typeInSearch(box: HTMLElement, text: string): string {
  box.focus();
  try { document.execCommand("selectAll", false); document.execCommand("delete", false); } catch { /* ignore */ }
  if (!text) { box.dispatchEvent(new InputEvent("input", { bubbles: true })); return ""; }

  try { document.execCommand("insertText", false, text); } catch { /* ignore */ }
  if ((box.textContent || "").trim().length > 0) return box.textContent || "";

  // Fallback: evento de paste (o editor controlado do WhatsApp costuma aceitar).
  try {
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  } catch { /* ignore */ }
  if ((box.textContent || "").trim().length > 0) return box.textContent || "";

  // Último recurso.
  box.textContent = text;
  box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text } as InputEventInit));
  return box.textContent || "";
}

function firstResultRow(): HTMLElement | null {
  const pane = document.querySelector("#pane-side");
  if (!pane) return null;
  // Pula cabeçalhos de seção ("Conversas"/"Contatos"/"Mensagens") — pega o 1º item
  // clicável de verdade (tem foto/nome). role=listitem/row cobre as versões.
  const rows = pane.querySelectorAll('[role="listitem"], [role="row"]');
  for (const r of Array.from(rows)) {
    const el = r as HTMLElement;
    if (el.offsetParent !== null && el.querySelector('span[title], img, [role="img"]')) return el;
  }
  return (rows[0] as HTMLElement) || null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function tailMatch(a: string | null, b: string): boolean {
  const da = (a || "").replace(/\D/g, ""); const db = (b || "").replace(/\D/g, "");
  if (da.length < 8 || db.length < 8) return false;
  return da.slice(-8) === db.slice(-8);
}

// Diagnóstico do último openWhatsAppChat (pra sabermos ONDE falhou quando não abre).
let lastDiag = "";
export function lastChatDiag(): string { return lastDiag; }

export async function openWhatsAppChat(digits: string, name: string): Promise<boolean> {
  const box = getSearchBox();
  if (!box) { lastDiag = "não achei a busca do WhatsApp"; return false; }

  let typedOk = false;    // consegui escrever na busca?
  let sawResult = false;  // a busca mostrou algum resultado?
  let openedWrong = false;// abriu uma conversa, mas não era o número alvo

  const attempt = async (q: string): Promise<boolean> => {
    const typed = typeInSearch(box, q);
    if (typed.trim().length > 0) typedOk = true;
    for (let i = 0; i < 16; i++) {          // espera o resultado aparecer (~3s)
      await wait(180);
      const row = firstResultRow();
      if (row) {
        sawResult = true;
        row.click();
        for (let j = 0; j < 14; j++) {      // confirma que abriu a conversa CERTA (~2.1s)
          await wait(150);
          if (tailMatch(readActiveChatPhone(), digits)) return true;
        }
        openedWrong = true;
        return false;                        // abriu algo, mas não é o número alvo
      }
    }
    return false;
  };

  // Tenta várias formas: número completo (55...), número sem o DDI 55 (como a pessoa
  // costuma estar salva), e o nome. Para na primeira que abrir a conversa certa.
  const queries: string[] = [];
  if (digits) {
    queries.push(digits);
    const noCc = digits.replace(/^55/, "");
    if (noCc && noCc !== digits && noCc.length >= 8) queries.push(noCc);
  }
  if (name && name.trim().length >= 3) queries.push(name.trim());

  let ok = false;
  for (const q of queries) { ok = await attempt(q); if (ok) break; }

  lastDiag = ok ? "ok"
    : !typedOk ? "não consegui digitar na busca do WhatsApp"
    : openedWrong ? "abri uma conversa mas o número não bateu"
    : !sawResult ? "a busca não achou essa conversa (talvez o lead não tenha WhatsApp)"
    : "não consegui abrir";

  typeInSearch(box, "");                      // limpa a busca
  box.blur();
  return ok;
}

// Diagnóstico (mostrado no painel quando não acha o lead).
export function readChatDebug(): { mainFound: boolean; phone: string | null; title: string | null } {
  return { mainFound: !!document.querySelector("#main"), phone: readActiveChatPhone(), title: readActiveChatTitle() };
}

// ============================================================
// Raspagem do HISTÓRICO da conversa aberta (o Z-API não devolve mensagens antigas
// no multi-dispositivo). Lê os balões do DOM e rola pra cima pra carregar mais.
// Captura só TEXTO com timestamp confiável (data-pre-plain-text) — mídia antiga
// fica no WhatsApp; mídia nova é capturada pelo webhook.
// ============================================================
export type ScrapedMsg = { id?: string; direction: "in" | "out"; ts: string; body: string; senderName?: string; type?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Direção da mensagem: sobe nos ancestrais procurando o sinal mais forte
// (data-id true_/false_ ou classe message-in/out); se nada, usa a POSIÇÃO do balão
// (WhatsApp alinha o enviado à direita).
function detectDirection(pre: Element, main: Element): { direction: "in" | "out"; msgId?: string } {
  let el: Element | null = pre;
  for (let i = 0; i < 30 && el && el !== main; i++) {
    const id = el.getAttribute?.("data-id") || "";
    if (/^(true|false)_/.test(id)) {
      return { direction: id.startsWith("true_") ? "out" : "in", msgId: id.split("_").pop() || undefined };
    }
    const cls = typeof el.className === "string" ? el.className : "";
    if (/\bmessage-out\b/.test(cls)) return { direction: "out" };
    if (/\bmessage-in\b/.test(cls)) return { direction: "in" };
    el = el.parentElement;
  }
  // Geometria: centro do balão na metade direita = enviado.
  try {
    const r = (pre as HTMLElement).getBoundingClientRect();
    const mr = (main as HTMLElement).getBoundingClientRect();
    const center = (r.left + r.right) / 2;
    if (center > mr.left + mr.width * 0.55) return { direction: "out" };
    if (center < mr.left + mr.width * 0.45) return { direction: "in" };
  } catch { /* sem geometria */ }
  return { direction: "in" };
}

// Cada mensagem de TEXTO tem data-pre-plain-text = "[HH:MM, DD/MM/AAAA] Nome: ".
function parseByPrePlain(pre: Element, main: Element): ScrapedMsg | null {
  const ppt = pre.getAttribute("data-pre-plain-text") || "";
  const m = ppt.match(/\[(\d{1,2}):(\d{2}),\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})\]\s*(.*?):\s*$/);
  if (!m) return null;
  const [, hh, mm, dd, mo, yyRaw, name] = m;
  const yy = yyRaw.length === 2 ? 2000 + +yyRaw : +yyRaw;
  const ts = new Date(yy, +mo - 1, +dd, +hh, +mm).toISOString();

  const textEl = pre.querySelector(".selectable-text") as HTMLElement | null;
  const body = ((textEl?.innerText ?? (pre as HTMLElement).innerText) || "").trim();
  if (!body) return null;

  const { direction, msgId } = detectDirection(pre, main);
  return { id: msgId, direction, ts, body, senderName: direction === "in" ? (name.trim() || undefined) : undefined, type: "text" };
}

// Diagnóstico do DOM (pra entender quando raspar 0). Loga uma amostra no console.
export function scrapeDebug(): { main: boolean; prePlain: number; dataIds: number; sampleId: string; samplePpt: string } {
  const main = document.querySelector("#main");
  const ids = main ? Array.from(main.querySelectorAll("[data-id]")) : [];
  const pps = main ? Array.from(main.querySelectorAll("[data-pre-plain-text]")) : [];
  const info = {
    main: !!main,
    prePlain: pps.length,
    dataIds: ids.length,
    sampleId: (ids[0]?.getAttribute("data-id") || "").slice(0, 40),
    samplePpt: (pps[0]?.getAttribute("data-pre-plain-text") || "").slice(0, 50),
  };
  try { console.log("[floow scrapeDebug]", info); } catch { /* */ }
  return info;
}

export async function scrapeConversationHistory(maxRounds = 25): Promise<ScrapedMsg[]> {
  const main = document.querySelector("#main");
  if (!main) return [];

  // Container rolável: sobe de um balão até achar o ancestral com rolagem.
  let scroller: HTMLElement | null = null;
  const anchor = (main.querySelector("[data-pre-plain-text], [data-id]") as HTMLElement | null);
  if (anchor) {
    let el: HTMLElement | null = anchor.parentElement;
    while (el && el !== main) {
      if (el.scrollHeight > el.clientHeight + 80) { scroller = el; break; }
      el = el.parentElement;
    }
  }

  const seen = new Map<string, ScrapedMsg>();
  const collect = () => {
    for (const pre of Array.from(main.querySelectorAll("[data-pre-plain-text]"))) {
      const msg = parseByPrePlain(pre, main);
      if (!msg) continue;
      const key = msg.id || `${msg.direction}|${msg.ts}|${msg.body.slice(0, 40)}`;
      if (!seen.has(key)) seen.set(key, msg);
    }
  };
  collect();

  // Rola pra cima carregando histórico, até estabilizar ou bater o limite.
  let rounds = 0, lastSize = -1, stable = 0;
  while (scroller && rounds < maxRounds && stable < 3) {
    scroller.scrollTop = 0;
    await sleep(650);
    collect();
    if (seen.size === lastSize) stable++; else stable = 0;
    lastSize = seen.size;
    rounds++;
  }
  if (scroller) scroller.scrollTop = scroller.scrollHeight; // volta pro fim

  return [...seen.values()].sort((a, b) => a.ts.localeCompare(b.ts));
}
