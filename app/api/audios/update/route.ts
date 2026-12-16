/**
 * POST /api/audios/update  (admin)
 * Atualiza campos de um snippet de áudio (name, emoji, owner, turno, abordagem,
 * active, ordem). A RLS de `audio_snippets` só permite escrita via service_role
 * (ver migração 040) — por isso UPDATE pelo client falha silencioso. Esta rota
 * usa o cliente admin (service_role) com guard de admin.
 * Body: { id: string, patch: { name?, emoji?, owner?, turno?, abordagem?, active?, ordem? } }
 */
import { NextResponse } from "next/server";
import { getAdminSupabaseGuard } from "@/app/api/team/guard";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const guard = await getAdminSupabaseGuard();
  if (!guard.ok) return guard.response;
  const { admin } = guard;

  let body: { id?: string; patch?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "body inválido" }, { status: 400 });
  }

  const id = (body.id || "").trim();
  const p = body.patch || {};
  if (!id) return NextResponse.json({ error: "id obrigatório" }, { status: 400 });

  // Só atualiza campos CONHECIDOS (sanitizado) — nunca campos arbitrários.
  const patch: Record<string, unknown> = {};
  if ("name" in p) patch.name = String(p.name ?? "").trim() || "Áudio";
  if ("emoji" in p) patch.emoji = p.emoji ? String(p.emoji).trim() : null;
  if ("owner" in p) patch.owner = p.owner ? String(p.owner).trim() : null; // vazio/null = Todos
  if ("turno" in p) patch.turno = ["dia", "tarde", "noite"].includes(String(p.turno)) ? String(p.turno) : null;
  if ("abordagem" in p) patch.abordagem = !!p.abordagem;
  if ("active" in p) patch.active = !!p.active;
  if ("ordem" in p && typeof p.ordem === "number") patch.ordem = p.ordem;

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "nada pra atualizar" }, { status: 400 });
  }

  const { error } = await admin.from("audio_snippets").update(patch).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
