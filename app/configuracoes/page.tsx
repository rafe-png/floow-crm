"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, Check, ChevronDown, ExternalLink, KeyRound, Loader2, LogOut, Mic, MicOff, Phone, Smartphone, X } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { AdCodesCard } from "@/components/configuracoes/AdCodesCard";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { getSupabase } from "@/lib/supabase/client";
import { TEAM_ROLE_LABELS, type TeamMember, type TeamRole } from "@/lib/types";

export default function ConfiguracoesPage() {
  return (
    <Suspense fallback={null}>
      <ConfiguracoesContent />
    </Suspense>
  );
}

function ConfiguracoesContent() {
  const params = useSearchParams();
  const connectedParam = params.get("connected");
  const errorParam = params.get("error");
  const { isAdmin } = useTeamContext();

  const [status, setStatus] = useState<{ connected: boolean; email: string | null } | null>(null);
  const [authUserEmail, setAuthUserEmail] = useState<string | null>(null);
  const [loadingDisconnect, setLoadingDisconnect] = useState(false);

  useEffect(() => {
    fetch("/api/calendar/status")
      .then((r) => r.json())
      .then((d) => setStatus(d))
      .catch(() => setStatus({ connected: false, email: null }));

    getSupabase()
      .auth.getUser()
      .then(({ data }) => setAuthUserEmail(data.user?.email ?? null));
  }, [connectedParam]);

  async function handleDisconnect() {
    if (!confirm("Desconectar a agenda do Google? Eventos futuros não serão criados.")) return;
    setLoadingDisconnect(true);
    try {
      await fetch("/api/auth/google/disconnect", { method: "POST" });
      setStatus({ connected: false, email: null });
    } finally {
      setLoadingDisconnect(false);
    }
  }

  async function handleLogout() {
    await getSupabase().auth.signOut();
    window.location.href = "/login";
  }

  return (
    <>
      <TopBar title="Configurações" />
      <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-2xl space-y-6">
          {/* Banners de feedback do OAuth */}
          {connectedParam && (
            <Banner kind="success">
              <Check size={14} />
              Agenda conectada{connectedParam !== "ok" ? ` como ${connectedParam}` : ""}.
            </Banner>
          )}
          {errorParam && (
            <Banner kind="error">
              <AlertCircle size={14} />
              Erro ao conectar: {errorParam}
            </Banner>
          )}

          {/* Card Google Calendar */}
          <Card title="Google Agenda" subtitle="1 agenda compartilhada para todos os usuários do CRM">
            {status === null ? (
              <p className="text-xs text-zinc-500">Carregando…</p>
            ) : status.connected ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm text-emerald-300">
                  <Check size={14} />
                  Conectado{status.email ? ` · ${status.email}` : ""}
                </div>
                <p className="text-xs text-zinc-500">
                  Todo lead criado/editado com data de agendamento gera evento no Google Calendar
                  com link do Meet incluso.
                </p>
                <button
                  onClick={handleDisconnect}
                  disabled={loadingDisconnect}
                  className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  Desconectar agenda
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-zinc-300">
                  Conecte uma conta Google. Os eventos das reuniões agendadas no CRM vão pra esta
                  agenda, e o link do Meet é gerado automaticamente.
                </p>
                <a
                  href="/api/auth/google"
                  className="inline-flex items-center gap-2 rounded-md bg-[#1a73e8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1557b0]"
                >
                  <ExternalLink size={14} />
                  Conectar Google Agenda
                </a>
              </div>
            )}
          </Card>

          {/* Usuários — só o admin gerencia */}
          {isAdmin ? (
            <UsuariosCard />
          ) : (
            <Card title="Usuários" subtitle="Gestão de acessos">
              <p className="text-xs text-zinc-500">
                Só o administrador pode cadastrar ou remover usuários.
              </p>
            </Card>
          )}

          {/* Códigos de anúncio — só o admin gerencia */}
          {isAdmin && <AdCodesCard />}

          {/* Conta */}
          <Card title="Conta" subtitle="Sessão atual">
            {authUserEmail && (
              <div className="mb-3 text-sm text-zinc-300">
                Logado como <span className="font-medium text-zinc-100">{authUserEmail}</span>
              </div>
            )}
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
            >
              <LogOut size={12} />
              Sair
            </button>
          </Card>
        </div>
      </main>
    </>
  );
}

function UsuariosCard() {
  const { sdrs, closers, members, createUser, removeUser } = useTeamContext();
  const traffic = members.filter((m) => m.role === "Trafego");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<TeamRole>("SDR");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  // Status WhatsApp/Z-API por membro (número + se tem credenciais). Segredos ficam no servidor.
  const [zapi, setZapi] = useState<Record<string, { whatsapp_number: string; has_creds: boolean }>>({});
  const loadZapi = useCallback(async () => {
    try {
      const r = await fetch("/api/team/zapi");
      const j = await r.json();
      if (Array.isArray(j?.rows)) {
        const m: Record<string, { whatsapp_number: string; has_creds: boolean }> = {};
        for (const x of j.rows) m[x.member_id] = { whatsapp_number: x.whatsapp_number || "", has_creds: !!x.has_creds };
        setZapi(m);
      }
    } catch { /* tabela ausente ou sem permissão */ }
  }, []);
  useEffect(() => { loadZapi(); }, [loadZapi]);

  // Status API4COM (ligação por telefone) por membro (ramal + se tem token). O token
  // fica no servidor.
  const [api4com, setApi4com] = useState<Api4comStatus>({});
  const loadApi4com = useCallback(async () => {
    try {
      const r = await fetch("/api/team/api4com");
      const j = await r.json();
      if (Array.isArray(j?.rows)) {
        const m: Api4comStatus = {};
        for (const x of j.rows) m[x.member_id] = { extension: x.extension || "", has_token: !!x.has_token, webhook_registered: !!x.webhook_registered };
        setApi4com(m);
      }
    } catch { /* tabela ausente ou sem permissão */ }
  }, []);
  useEffect(() => { loadApi4com(); }, [loadApi4com]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOk(null);
    const n = name.trim();
    const em = email.trim().toLowerCase();
    if (!n || !em || password.length < 6 || saving) {
      setError("Preencha nome, email e uma senha de pelo menos 6 caracteres.");
      return;
    }
    setSaving(true);
    try {
      await createUser({ name: n, email: em, password, role });
      setOk(`Usuário ${n} criado. Login: ${em}`);
      setName(""); setEmail(""); setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar usuário.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(m: TeamMember) {
    if (!confirm(`Remover ${m.name}? O acesso de login dele será apagado.`)) return;
    setRemovingId(m.id);
    setError(null);
    try {
      await removeUser(m);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao remover usuário.");
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <Card title="Usuários" subtitle="Cadastre acessos e defina a função (SDR, Closer ou Gestor de tráfego)">
      <div className="space-y-4">
        <UserGroup label="SDR" members={sdrs} onRemove={handleRemove} removingId={removingId} color="text-sky-300" zapi={zapi} onSavedZapi={loadZapi} api4com={api4com} onSavedApi4com={loadApi4com} />
        <UserGroup label="Closer" members={closers} onRemove={handleRemove} removingId={removingId} color="text-fuchsia-300" zapi={zapi} onSavedZapi={loadZapi} api4com={api4com} onSavedApi4com={loadApi4com} />
        {traffic.length > 0 && (
          <UserGroup label="Gestor de tráfego" members={traffic} onRemove={handleRemove} removingId={removingId} color="text-amber-300" zapi={zapi} onSavedZapi={loadZapi} api4com={api4com} onSavedApi4com={loadApi4com} />
        )}

        <form onSubmit={handleAdd} className="space-y-2 border-t border-zinc-900 pt-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Novo usuário
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome"
              className="rounded-md border border-zinc-800 bg-[#0f1218] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-[#f5c518]"
            />
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="email@floowdigital.com"
              type="email"
              autoComplete="off"
              className="rounded-md border border-zinc-800 bg-[#0f1218] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-[#f5c518]"
            />
          </div>
          {/* Função — linha própria, os 3 papéis bem visíveis */}
          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Função</div>
            <div className="flex flex-wrap gap-1.5">
              {(["SDR", "Closer", "Trafego"] as TeamRole[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRole(r)}
                  className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
                    role === r
                      ? "border-[#f5c518] bg-[#f5c518]/10 font-semibold text-[#f5c518]"
                      : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {TEAM_ROLE_LABELS[r]}
                </button>
              ))}
            </div>
          </div>

          {/* Senha + criar */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Senha temporária (mín. 6)"
              type="text"
              autoComplete="new-password"
              className="min-w-[180px] flex-1 rounded-md border border-zinc-800 bg-[#0f1218] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-[#f5c518]"
            />
            <button
              type="submit"
              disabled={saving || !name.trim() || !email.trim() || password.length < 6}
              className="rounded-md bg-[#f5c518] px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:opacity-50"
            >
              {saving ? "Criando…" : "Criar usuário"}
            </button>
          </div>

          {error && (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}
          {ok && (
            <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              {ok}
            </div>
          )}
          <p className="text-[10px] text-zinc-600">
            A pessoa entra com esse email + senha temporária e pode trocar a senha depois.
          </p>
        </form>
      </div>
    </Card>
  );
}

type ZapiStatus = Record<string, { whatsapp_number: string; has_creds: boolean }>;
type Api4comStatus = Record<string, { extension: string; has_token: boolean; webhook_registered: boolean }>;

function UserGroup({
  label, members, onRemove, removingId, color, zapi, onSavedZapi, api4com, onSavedApi4com,
}: {
  label: string;
  members: TeamMember[];
  onRemove: (m: TeamMember) => void | Promise<void>;
  removingId: string | null;
  color: string;
  zapi: ZapiStatus;
  onSavedZapi: () => void;
  api4com: Api4comStatus;
  onSavedApi4com: () => void;
}) {
  return (
    <div>
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
        {label}
      </div>
      {members.length === 0 ? (
        <p className="text-xs text-zinc-600">Ninguém cadastrado.</p>
      ) : (
        <div className="space-y-1.5">
          {members.map((m) => (
            <MemberRow key={m.id} m={m} color={color} onRemove={onRemove} removingId={removingId}
              status={zapi[m.id]} onSaved={onSavedZapi}
              api4com={api4com[m.id]} onSavedApi4com={onSavedApi4com} />
          ))}
        </div>
      )}
    </div>
  );
}

function MemberRow({
  m, color, onRemove, removingId, status, onSaved, api4com, onSavedApi4com,
}: {
  m: TeamMember;
  color: string;
  onRemove: (m: TeamMember) => void | Promise<void>;
  removingId: string | null;
  status?: { whatsapp_number: string; has_creds: boolean };
  onSaved: () => void;
  api4com?: { extension: string; has_token: boolean; webhook_registered: boolean };
  onSavedApi4com: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [num, setNum] = useState("");
  const [inst, setInst] = useState("");
  const [tok, setTok] = useState("");
  const [ctok, setCtok] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // API4COM (ligação por telefone)
  const [apiOpen, setApiOpen] = useState(false);
  const [ramal, setRamal] = useState("");
  const [apiTok, setApiTok] = useState("");
  const [apiSaving, setApiSaving] = useState(false);
  const [apiMsg, setApiMsg] = useState<string | null>(null);
  const apiConfigured = !!api4com?.has_token;
  const canCall = m.role === "SDR" || m.role === "Closer";

  function toggleApi() {
    if (!apiOpen) { setRamal(api4com?.extension || ""); setApiTok(""); setApiMsg(null); }
    setApiOpen((v) => !v);
  }
  async function saveApi() {
    setApiSaving(true); setApiMsg(null);
    try {
      const r = await fetch("/api/team/api4com", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ member_id: m.id, extension: ramal, access_token: apiTok }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || "Erro ao salvar.");
      setApiMsg(`Salvo ✓${j?.webhook ? " · " + j.webhook : ""}`); setApiTok("");
      onSavedApi4com();
    } catch (e) { setApiMsg(e instanceof Error ? e.message : "Erro."); }
    finally { setApiSaving(false); }
  }

  // Trocar senha
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);

  async function savePw() {
    if (pw.length < 6) { setPwMsg("Mínimo 6 caracteres."); return; }
    setPwSaving(true); setPwMsg(null);
    try {
      const r = await fetch("/api/team/set-password", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: m.email, password: pw }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || "Erro.");
      setPwMsg(`Senha definida ✓  (${pw})`);
    } catch (e) { setPwMsg(e instanceof Error ? e.message : "Erro."); }
    finally { setPwSaving(false); }
  }

  const configured = !!status?.whatsapp_number || !!status?.has_creds;

  // Gravação de ligação (só SDR/Closer). Só o admin altera; o SDR não tem autonomia.
  const canRecord = m.role === "SDR" || m.role === "Closer";
  const recOn = m.record_calls !== false; // default: ligado
  const [recSaving, setRecSaving] = useState(false);
  async function toggleRecord() {
    setRecSaving(true);
    const { error } = await getSupabase().from("team_members").update({ record_calls: !recOn }).eq("id", m.id);
    setRecSaving(false);
    if (error) alert("Não consegui alterar: " + error.message);
    // A lista atualiza sozinha via realtime do team_members.
  }

  function toggle() {
    if (!open) { setNum(status?.whatsapp_number || ""); setInst(""); setTok(""); setCtok(""); setMsg(null); }
    setOpen((v) => !v);
  }

  async function save() {
    setSaving(true); setMsg(null);
    try {
      const r = await fetch("/api/team/zapi", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ member_id: m.id, whatsapp_number: num, instance_id: inst, token: tok, client_token: ctok }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || "Erro ao salvar.");
      setMsg("Salvo ✓"); setInst(""); setTok(""); setCtok("");
      onSaved();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Erro."); }
    finally { setSaving(false); }
  }

  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-900">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5">
        <div className="min-w-0">
          <div className={`text-xs font-medium ${color}`}>{m.name}</div>
          {m.email && <div className="truncate text-[10px] text-zinc-500">{m.email}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {canRecord && (
            <button type="button" onClick={toggleRecord} disabled={recSaving}
              title={recOn ? "Gravação de ligação LIGADA — clique pra desligar (só admin)" : "Gravação de ligação DESLIGADA — clique pra ligar (só admin)"}
              className={`flex items-center gap-1 rounded px-1.5 py-1 text-[10px] hover:bg-zinc-800 disabled:opacity-40 ${recOn ? "text-emerald-400" : "text-zinc-500"}`}>
              {recSaving ? <Loader2 size={13} className="animate-spin" /> : recOn ? <Mic size={13} /> : <MicOff size={13} />}
              <span className="hidden sm:inline">{recOn ? "Gravar ✓" : "Gravar off"}</span>
            </button>
          )}
          <button type="button" onClick={toggle}
            title="WhatsApp / Z-API"
            className={`flex items-center gap-1 rounded px-1.5 py-1 text-[10px] ${configured ? "text-emerald-400" : "text-zinc-500"} hover:bg-zinc-800`}>
            <Smartphone size={13} />
            <span className="hidden sm:inline">{configured ? "WhatsApp ✓" : "WhatsApp"}</span>
            <ChevronDown size={12} className={open ? "rotate-180 transition" : "transition"} />
          </button>
          {canCall && (
            <button type="button" onClick={toggleApi}
              title="Telefone / API4COM (ligação por telefone)"
              className={`flex items-center gap-1 rounded px-1.5 py-1 text-[10px] ${apiConfigured ? "text-emerald-400" : "text-zinc-500"} hover:bg-zinc-800`}>
              <Phone size={13} />
              <span className="hidden sm:inline">{apiConfigured ? "Telefone ✓" : "Telefone"}</span>
              <ChevronDown size={12} className={apiOpen ? "rotate-180 transition" : "transition"} />
            </button>
          )}
          {m.email && (
            <button type="button" onClick={() => { setPwOpen((v) => !v); setPw(""); setPwMsg(null); }}
              title="Definir/trocar senha"
              className="flex items-center gap-1 rounded px-1.5 py-1 text-[10px] text-zinc-500 hover:bg-zinc-800">
              <KeyRound size={13} />
              <span className="hidden sm:inline">Senha</span>
            </button>
          )}
          <button type="button" onClick={() => onRemove(m)} disabled={removingId === m.id}
            className="text-zinc-600 hover:text-rose-400 disabled:opacity-40" title="Remover usuário">
            <X size={14} />
          </button>
        </div>
      </div>

      {open && (
        <div className="space-y-2 border-t border-zinc-800 px-3 py-2.5">
          <p className="text-[10px] text-zinc-500">
            Número conectado no Z-API roteia os leads do anúncio pra <b className="text-zinc-300">{m.name}</b>.
            As credenciais são pro envio de áudio pela extensão. Deixe os tokens em branco pra manter os já salvos.
          </p>
          <label className="block text-[10px] text-zinc-400">Número WhatsApp (só dígitos, com DDI/DDD)</label>
          <input value={num} onChange={(e) => setNum(e.target.value)} placeholder="5581999998888"
            className="w-full rounded border border-zinc-800 bg-[#0f1218] px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-[#f5c518]" />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input value={inst} onChange={(e) => setInst(e.target.value)} placeholder={status?.has_creds ? "instanceId (salvo)" : "instanceId"}
              className="rounded border border-zinc-800 bg-[#0f1218] px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-[#f5c518]" />
            <input value={tok} onChange={(e) => setTok(e.target.value)} placeholder={status?.has_creds ? "token (salvo)" : "token"}
              className="rounded border border-zinc-800 bg-[#0f1218] px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-[#f5c518]" />
            <input value={ctok} onChange={(e) => setCtok(e.target.value)} placeholder="client-token"
              className="rounded border border-zinc-800 bg-[#0f1218] px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-[#f5c518]" />
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={save} disabled={saving}
              className="flex items-center gap-1.5 rounded bg-[#f5c518] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:opacity-50">
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Salvar
            </button>
            {msg && <span className={`text-[11px] ${msg.includes("✓") ? "text-emerald-400" : "text-rose-400"}`}>{msg}</span>}
          </div>
        </div>
      )}

      {apiOpen && (
        <div className="space-y-2 border-t border-zinc-800 px-3 py-2.5">
          <p className="text-[10px] text-zinc-500">
            Ligação por telefone (API4COM) de <b className="text-zinc-300">{m.name}</b>. Cole o <b className="text-zinc-300">token de acesso</b> da API4COM (o &quot;nunca expira&quot; do portal) e o <b className="text-zinc-300">ramal</b> do usuário. Deixe o token em branco pra manter o já salvo.
            {api4com?.has_token && (
              <> {" "}Webhook: <b className={api4com.webhook_registered ? "text-emerald-400" : "text-amber-400"}>{api4com.webhook_registered ? "registrado" : "não registrado"}</b>.</>
            )}
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input value={ramal} onChange={(e) => setRamal(e.target.value)} placeholder="Ramal (ex. 1012)"
              className="rounded border border-zinc-800 bg-[#0f1218] px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-[#f5c518]" />
            <input value={apiTok} onChange={(e) => setApiTok(e.target.value)} placeholder={api4com?.has_token ? "token (salvo)" : "token de acesso"}
              className="rounded border border-zinc-800 bg-[#0f1218] px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-[#f5c518]" />
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={saveApi} disabled={apiSaving}
              className="flex items-center gap-1.5 rounded bg-[#f5c518] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:opacity-50">
              {apiSaving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Salvar
            </button>
            {apiMsg && <span className={`text-[11px] ${apiMsg.includes("✓") ? "text-emerald-400" : "text-rose-400"}`}>{apiMsg}</span>}
          </div>
        </div>
      )}

      {pwOpen && m.email && (
        <div className="space-y-2 border-t border-zinc-800 px-3 py-2.5">
          <p className="text-[10px] text-zinc-500">Define uma nova senha pra <b className="text-zinc-300">{m.name}</b> (ela entra com essa senha na hora).</p>
          <div className="flex flex-wrap items-center gap-2">
            <input value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Nova senha (mín. 6)" type="text" autoComplete="new-password"
              className="min-w-[180px] flex-1 rounded border border-zinc-800 bg-[#0f1218] px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-[#f5c518]" />
            <button type="button" onClick={() => setPw(genPassword())}
              className="rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:border-zinc-700">Gerar</button>
            <button type="button" onClick={savePw} disabled={pwSaving || pw.length < 6}
              className="flex items-center gap-1.5 rounded bg-[#f5c518] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:opacity-50">
              {pwSaving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Definir
            </button>
          </div>
          {pwMsg && <p className={`text-[11px] ${pwMsg.includes("✓") ? "text-emerald-400" : "text-rose-400"}`}>{pwMsg}</p>}
        </div>
      )}
    </div>
  );
}

// Senha temporária fácil de passar (sem caracteres ambíguos).
function genPassword(): string {
  const a = "ABCDEFGHJKMNPQRSTUVWXYZ", b = "abcdefghijkmnpqrstuvwxyz", n = "23456789";
  const pick = (s: string, k: number) => Array.from({ length: k }, (_, i) => s[(Date.now() >> (i * 3)) % s.length]).join("");
  return `${pick(a, 1)}${pick(b, 5)}${pick(n, 3)}`;
}

function Card({
  title, subtitle, children,
}: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-900 bg-zinc-950/60 p-5">
      <header className="mb-4">
        <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
        {subtitle && <p className="text-xs text-zinc-500">{subtitle}</p>}
      </header>
      {children}
    </section>
  );
}

function Banner({ kind, children }: { kind: "success" | "error"; children: React.ReactNode }) {
  const cls =
    kind === "success"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
      : "border-rose-500/30 bg-rose-500/10 text-rose-300";
  return (
    <div className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs ${cls}`}>
      {children}
    </div>
  );
}
