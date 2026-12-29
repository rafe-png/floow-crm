import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// /api/ext/* autentica por bearer token (extensão do WhatsApp), não por cookie.
// /api/meta/sync autentica por CRON_SECRET (cron) ou sessão de admin (checada
// dentro da rota) — fica fora do redirect de login.
// /api/recordings/delete autentica por bearer (extensão) OU cookie (CRM) e valida
// admin DENTRO da rota — por isso fica fora do redirect de login (igual /api/ext).
// /api/financeiro/* (ponte com o financeiro) autentica por cookie (CRM) OU bearer (extensão)
// e valida login + função Closer DENTRO da rota: sem login responde 401 em JSON, não redirect.
const PUBLIC_PATHS = ["/login", "/api/auth", "/api/webhooks", "/api/cron", "/api/ext", "/api/meta", "/api/recordings", "/api/track", "/api/conversas/ingest", "/api/calls", "/api/financeiro"];

export async function middleware(request: NextRequest) {
  // Domínio oficial: redireciona o endereço antigo (.vercel.app) pro domínio
  // próprio. Só o alias fixo de produção — previews (floow-<hash>.vercel.app)
  // continuam funcionando normalmente.
  const host = request.headers.get("host") || "";
  if (host === "floow-crm.vercel.app" && !request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.redirect(
      new URL(request.nextUrl.pathname + request.nextUrl.search, "https://crm.floowdigital.com"),
      308,
    );
  }

  const response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(toSet) {
          for (const { name, value } of toSet) {
            request.cookies.set(name, value);
          }
          for (const { name, value, options } of toSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  const { data: { user } } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }

  if (user && path === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  // Páginas EXCLUSIVAS do admin — bloqueio real por URL (não basta esconder do menu).
  // O não-admin (SDR/Closer) só acessa: /kanban, /agenda, /tarefas, /playbooks,
  // /materiais, /backlog (+ /configuracoes pra sair). Todo o resto — Dashboard (KPIs
  // e faturamento), Indicadores, Conversas, Financeiro, Campanhas, Relatórios,
  // Automações — é só do admin.
  const ADMIN_EMAIL = "rafe@floowdigital.com";
  // Exclusivo do admin (dados financeiros/estratégicos).
  const ADMIN_ONLY = ["/financeiro", "/campanhas", "/automacoes", "/indicadores", "/conversas"];
  // Admin + SDR: Relatórios. O SDR só enxerga a aba de performance de SDR e a
  // própria página esconde os números financeiros (faturamento/CAC/ROAS/ticket).
  const SDR_OK = ["/relatorios"];
  const adminArea = ADMIN_ONLY.some((p) => path === p || path.startsWith(p + "/"));
  const reportArea = SDR_OK.some((p) => path === p || path.startsWith(p + "/"));
  const isDashboard = path === "/"; // raiz = Dashboard (números gerais) → só admin
  if (user && (adminArea || reportArea || isDashboard)) {
    let isAdmin = (user.email || "").toLowerCase() === ADMIN_EMAIL;
    let role: string | null = null;
    if (!isAdmin) {
      // admin também pode vir da coluna is_admin (não só do email fixo); role define
      // quem é SDR (pra liberar Relatórios).
      const { data: m } = await supabase
        .from("team_members")
        .select("is_admin, role")
        .eq("email", user.email)
        .eq("active", true)
        .maybeSingle();
      isAdmin = !!m?.is_admin;
      role = (m?.role as string | null) ?? null;
    }
    // Relatórios libera pra SDR; o restante é só do admin.
    const allowed = isAdmin || (reportArea && role === "SDR");
    if (!allowed) {
      const url = request.nextUrl.clone();
      url.pathname = "/kanban";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all paths exceto:
     * - _next/static, _next/image, favicon, public assets
     */
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
