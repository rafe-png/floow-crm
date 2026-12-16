// Meta Conversions API (CAPI) — envio server-side de eventos do funil pro Meta Ads.
// Reaproveita META_ACCESS_TOKEN/META_API_VERSION (já usados no sync de insights) e
// adiciona META_PIXEL_ID + META_TEST_EVENT_CODE (opcional, só em teste).
//
// Todos os dados pessoais (telefone/nome/cidade/estado/país) vão HASHEADOS em
// SHA-256, como o Meta exige. Os leads deste CRM vêm do WhatsApp, então o match
// principal é pelo TELEFONE (ph). fbc/fbp/ip/user_agent entram se existirem.

import crypto from "crypto";

const GRAPH = "https://graph.facebook.com";

export type CapiLead = {
  id: string;
  nome?: string | null;
  telefone?: string | null;
  email?: string | null;
  cidade?: string | null;
  estado?: string | null;
  fbc?: string | null;
  fbp?: string | null;
  client_ip_address?: string | null;
  client_user_agent?: string | null;
};

export type CapiInput = {
  event_name: string; // Lead | QualifiedLead | Schedule | Purchase
  lead: CapiLead;
  value?: number | null;
  currency?: string | null;
  content_name?: string | null;
  event_time?: number | null; // unix seconds; default = agora
};

function sha256(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v).trim().toLowerCase();
  if (!s) return null;
  return crypto.createHash("sha256").update(s).digest("hex");
}

// Telefone no formato internacional só com dígitos (55 + DDD + número).
export function formatPhone(p?: string | null): string | null {
  if (!p) return null;
  let d = p.replace(/\D/g, "");
  if (!d) return null;
  if (!d.startsWith("55")) d = "55" + d;
  return d;
}

export function buildUserData(lead: CapiLead): Record<string, unknown> {
  const ud: Record<string, unknown> = {};
  const em = sha256(lead.email);
  if (em) ud.em = [em];
  const ph = sha256(formatPhone(lead.telefone));
  if (ph) ud.ph = [ph];
  const fn = lead.nome ? sha256(lead.nome.trim().split(/\s+/)[0]) : null;
  if (fn) ud.fn = [fn];
  // Meta pede cidade em minúsculas e sem espaços antes do hash.
  const ct = lead.cidade ? sha256(lead.cidade.replace(/\s+/g, "")) : null;
  if (ct) ud.ct = [ct];
  const st = lead.estado ? sha256(lead.estado) : null;
  if (st) ud.st = [st];
  ud.country = [sha256("br")];
  // Não-hasheados (passam como estão) — melhoram muito o match quando existem.
  if (lead.fbc) ud.fbc = lead.fbc;
  if (lead.fbp) ud.fbp = lead.fbp;
  if (lead.client_ip_address) ud.client_ip_address = lead.client_ip_address;
  if (lead.client_user_agent) ud.client_user_agent = lead.client_user_agent;
  return ud;
}

export async function sendCapiEvent(input: CapiInput): Promise<{ ok: boolean; status: number; result: unknown }> {
  // Token DEDICADO da CAPI (conta/pixel de teste). Cai no META_ACCESS_TOKEN só se o
  // dedicado não existir — assim o setup atual (insights/Financeiro) fica intocado.
  const token = process.env.META_CAPI_ACCESS_TOKEN?.trim() || process.env.META_ACCESS_TOKEN?.trim();
  const pixel = process.env.META_PIXEL_ID?.trim();
  const version = process.env.META_API_VERSION?.trim() || "v21.0";
  const testCode = process.env.META_TEST_EVENT_CODE?.trim();
  if (!token) throw new Error("META_CAPI_ACCESS_TOKEN/META_ACCESS_TOKEN não configurado.");
  if (!pixel) throw new Error("META_PIXEL_ID não configurado.");

  const event: Record<string, unknown> = {
    event_name: input.event_name,
    event_time: input.event_time || Math.floor(Date.now() / 1000),
    // event_id ESTÁVEL por lead+evento → o Meta deduplica se reenviar (e com o
    // pixel, se um dia o mesmo event_id for usado nos dois lados).
    event_id: `${input.lead.id}_${input.event_name}`,
    action_source: "system_generated",
    user_data: buildUserData(input.lead),
  };
  const custom: Record<string, unknown> = {};
  if (input.value != null) custom.value = input.value;
  if (input.value != null || input.currency) custom.currency = input.currency || "BRL";
  if (input.content_name) custom.content_name = input.content_name;
  if (Object.keys(custom).length) event.custom_data = custom;

  const payload: Record<string, unknown> = { data: [event] };
  if (testCode) payload.test_event_code = testCode;

  const res = await fetch(`${GRAPH}/${version}/${pixel}/events?access_token=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, result };
}
