// Quem está chamando as rotas /api/financeiro/*: login do CRM (cookie) ou da extensão (Bearer),
// mais o papel em team_members. Só servidor.
import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { isAdminEmail } from "@/lib/types";

export const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

export type ErroFinanceiro = {
  ok: false;
  erro: string;
  codigo: string;
  campos?: Record<string, string>;
  numero?: number | null;
  link?: string | null;
};

export const responder = (corpo: unknown, status = 200) =>
  NextResponse.json(corpo, { status, headers: { ...CORS, "Cache-Control": "no-store" } });

export const falha = (erro: string, codigo: string, status: number, extra: Partial<ErroFinanceiro> = {}) =>
  responder({ ok: false, erro, codigo, ...extra } satisfies ErroFinanceiro, status);

export type Admin = ReturnType<typeof getAdminSupabase>;

export type QuemChama = {
  email: string;
  /** Nomes das linhas ativas do time com este e-mail (os leads apontam o dono por nome). */
  nomes: string[];
  isCloser: boolean;
  isAdmin: boolean;
};

export type Sessao = { ok: true; quem: QuemChama; admin: Admin } | { ok: false; resposta: NextResponse };

/** Exige login válido E função Closer ativa em team_members (o admin também precisa ser Closer). */
export async function sessaoCloser(req: NextRequest): Promise<Sessao> {
  const admin = getAdminSupabase();
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  let email: string | null = null;
  if (token) {
    const { data } = await admin.auth.getUser(token);
    email = data.user?.email ?? null;
  } else {
    const server = await getServerSupabase();
    const { data } = await server.auth.getUser();
    email = data.user?.email ?? null;
  }
  if (!email) return { ok: false, resposta: falha("Sua sessão expirou. Entre de novo no CRM.", "nao_autenticado", 401) };
  email = email.trim().toLowerCase();

  const { data: time, error } = await admin
    .from("team_members")
    .select("name, role, is_admin, email")
    .eq("active", true)
    .not("email", "is", null);
  if (error) return { ok: false, resposta: falha("Não consegui conferir o seu acesso. Tente de novo.", "indisponivel", 502) };

  const minhas = (time ?? []).filter((m) => String(m.email ?? "").trim().toLowerCase() === email);
  const quem: QuemChama = {
    email,
    nomes: minhas.map((m) => String(m.name ?? "")).filter(Boolean),
    isCloser: minhas.some((m) => m.role === "Closer"),
    isAdmin: isAdminEmail(email) || minhas.some((m) => !!m.is_admin),
  };
  if (!quem.isCloser) {
    return { ok: false, resposta: falha("Só quem tem a função Closer pode cadastrar o cliente e marcar ganho.", "sem_permissao", 403) };
  }
  return { ok: true, quem, admin };
}

/** Erro vindo da ponte, no formato das rotas do CRM. Assinatura recusada vira "indisponível" (não é o login do usuário). */
export function repassarErroDaPonte(status: number, corpo: Record<string, unknown>) {
  const codigo = typeof corpo.codigo === "string" ? corpo.codigo : "erro";
  if (status === 401 || codigo === "nao_autorizado") {
    return falha("A ligação com o financeiro recusou o pedido. Avise o admin.", "indisponivel", 502);
  }
  const campos: Record<string, string> = {};
  if (corpo.campos && typeof corpo.campos === "object") {
    for (const [c, m] of Object.entries(corpo.campos as Record<string, unknown>)) if (typeof m === "string") campos[c] = m;
  }
  const erro = typeof corpo.erro === "string" && corpo.erro ? corpo.erro : "O financeiro não aceitou o pedido. Tente de novo.";
  if (typeof corpo.campo === "string" && !campos[corpo.campo]) campos[corpo.campo] = erro;
  const http = status >= 400 && status <= 599 ? status : 502;
  return falha(erro, codigo, http, Object.keys(campos).length ? { campos } : {});
}
