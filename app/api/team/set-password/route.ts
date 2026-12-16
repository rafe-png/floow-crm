import { NextResponse } from "next/server";
import { getAdminSupabaseGuard } from "../guard";

// Admin define/troca a senha de um usuário. Só admin (guard). service_role.
export async function POST(request: Request) {
  const guard = await getAdminSupabaseGuard();
  if (!guard.ok) return guard.response;
  const admin = guard.admin;

  let body: { email?: string; password?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "JSON inválido." }, { status: 400 }); }

  const email = body.email?.trim().toLowerCase();
  const password = body.password ?? "";
  if (!email) return NextResponse.json({ error: "email obrigatório." }, { status: 400 });
  if (password.length < 6) return NextResponse.json({ error: "A senha precisa ter pelo menos 6 caracteres." }, { status: 400 });

  // Acha o login (auth user) pelo email.
  const { data: list, error: listErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listErr) return NextResponse.json({ error: listErr.message }, { status: 400 });
  const user = list.users.find((u) => u.email?.toLowerCase() === email);
  if (!user) return NextResponse.json({ error: "Login não encontrado pra esse email." }, { status: 404 });

  const { error: upErr } = await admin.auth.admin.updateUserById(user.id, { password });
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 400 });

  return NextResponse.json({ ok: true });
}
