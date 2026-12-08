"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { BarChart3, BookOpen, Calendar, CheckSquare, DollarSign, LayoutDashboard, Kanban, Library, Megaphone, MessagesSquare, Mic, MoreHorizontal, Settings, Target, X, Zap } from "lucide-react";
import { FloowLogo } from "@/components/icons/FloowLogo";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { canSeeSdrReport } from "@/lib/types";

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
};

// Admin vê o menu completo. Os demais usuários (SDR/Closer) veem só o essencial de
// operação: Funil, Agenda, Tarefas, Playbooks, Materiais, Backlog. (Configurações
// fica no rodapé pra todos — é onde está o logout.)
function useNavItems(): NavItem[] {
  const { isAdmin, currentMember } = useTeamContext();

  if (isAdmin) {
    return [
      { href: "/", label: "Dashboard", icon: LayoutDashboard },
      { href: "/kanban", label: "Funis de vendas", icon: Kanban },
      { href: "/conversas", label: "Conversas", icon: MessagesSquare },
      { href: "/agenda", label: "Agenda", icon: Calendar },
      { href: "/tarefas", label: "Tarefas", icon: CheckSquare },
      { href: "/indicadores", label: "Indicadores", icon: Target },
      { href: "/playbooks", label: "Playbooks", icon: BookOpen },
      { href: "/materiais", label: "Materiais", icon: Library },
      { href: "/relatorios", label: "Relatórios", icon: BarChart3 },
      { href: "/backlog", label: "Backlog", icon: Mic },
      { href: "/campanhas", label: "Campanhas", icon: Megaphone },
      { href: "/financeiro", label: "Financeiro", icon: DollarSign },
      { href: "/automacoes", label: "Automações", icon: Zap },
    ];
  }

  const items: NavItem[] = [
    { href: "/kanban", label: "Funis de vendas", icon: Kanban },
    { href: "/agenda", label: "Agenda", icon: Calendar },
    { href: "/tarefas", label: "Tarefas", icon: CheckSquare },
    { href: "/playbooks", label: "Playbooks", icon: BookOpen },
    { href: "/materiais", label: "Materiais", icon: Library },
    { href: "/backlog", label: "Backlog", icon: Mic },
  ];
  // SDR (e emails liberados, ex.: Leo) também veem Relatórios — mas só a aba de
  // performance de SDR (a página esconde os números financeiros pra quem não é admin).
  if (canSeeSdrReport(currentMember, false)) {
    items.push({ href: "/relatorios", label: "Relatórios", icon: BarChart3 });
  }
  return items;
}

const bottomItems: NavItem[] = [
  { href: "/configuracoes", label: "Configurações", icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const items = useNavItems();

  return (
    <aside className="group hidden md:flex fixed left-0 top-0 bottom-0 z-30 w-16 hover:w-56 transition-[width] duration-200 bg-black border-r border-zinc-900 flex-col">
      {/* Logo */}
      <div className="flex h-16 items-center gap-3 border-b border-zinc-900 px-5 overflow-hidden">
        <FloowLogo size={26} className="text-[#f5c518] shrink-0" />
        <span className="text-base font-semibold text-zinc-100 tracking-tight opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
          floow
        </span>
      </div>

      {/* Nav */}
      <nav className="flex flex-col gap-1 p-2 mt-2">
        {items.map((it) => (
          <NavLink key={it.href} item={it} pathname={pathname} />
        ))}
      </nav>

      {/* Bottom items */}
      <nav className="mt-auto flex flex-col gap-1 p-2 border-t border-zinc-900">
        {bottomItems.map((it) => (
          <NavLink key={it.href} item={it} pathname={pathname} />
        ))}
      </nav>
    </aside>
  );
}

function NavLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const Icon = item.icon;
  const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
  return (
    <Link
      href={item.href}
      className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors overflow-hidden ${
        active
          ? "bg-[#f5c518]/10 text-[#f5c518]"
          : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
      }`}
    >
      <Icon size={18} strokeWidth={active ? 2.5 : 2} className="shrink-0" />
      <span className="opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
        {item.label}
      </span>
    </Link>
  );
}

// Barra inferior do mobile: 4 itens PRINCIPAIS + "Mais" (abre gaveta com tudo).
// Antes a barra espremia TODOS os itens (até 13 no admin) numa linha só.
const MOBILE_SHORT: Record<string, string> = {
  "/": "Painel", "/kanban": "Funil", "/conversas": "Chat", "/agenda": "Agenda",
  "/tarefas": "Tarefas", "/playbooks": "Playbooks", "/materiais": "Materiais", "/backlog": "Backlog",
};

export function MobileBottomNav() {
  const pathname = usePathname();
  const items = useNavItems();
  const [menuOpen, setMenuOpen] = useState(false);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  // 4 atalhos = os primeiros itens do menu do próprio usuário (admin ou não).
  const primary = items.slice(0, 4);
  const onPrimary = primary.some((it) => isActive(it.href));
  const allItems: NavItem[] = [...items, ...bottomItems];

  return (
    <>
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 flex border-t border-zinc-900 bg-black/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
        {primary.map((it) => {
          const Icon = it.icon;
          const active = isActive(it.href);
          return (
            <Link key={it.href} href={it.href}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] ${active ? "text-[#f5c518]" : "text-zinc-400"}`}>
              <Icon size={21} strokeWidth={active ? 2.5 : 2} />
              <span className="max-w-full truncate px-0.5">{MOBILE_SHORT[it.href] ?? it.label}</span>
            </Link>
          );
        })}
        <button onClick={() => setMenuOpen(true)}
          className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] ${menuOpen || !onPrimary ? "text-[#f5c518]" : "text-zinc-400"}`}>
          <MoreHorizontal size={21} strokeWidth={menuOpen || !onPrimary ? 2.5 : 2} />
          <span>Mais</span>
        </button>
      </nav>

      {menuOpen && (
        <div className="md:hidden fixed inset-0 z-[60] flex flex-col justify-end" onClick={() => setMenuOpen(false)}>
          <div className="flex-1 bg-black/60 backdrop-blur-sm" />
          <div onClick={(e) => e.stopPropagation()} className="rounded-t-2xl border-t border-zinc-800 bg-zinc-950 p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-zinc-700" />
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-semibold text-zinc-200"><FloowLogo size={16} className="text-[#f5c518]" /> Menu</span>
              <button onClick={() => setMenuOpen(false)} className="rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"><X size={18} /></button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {allItems.map((it) => {
                const Icon = it.icon;
                const active = isActive(it.href);
                return (
                  <Link key={it.href} href={it.href} onClick={() => setMenuOpen(false)}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 ${active ? "border-[#f5c518]/50 bg-[#f5c518]/10 text-[#f5c518]" : "border-zinc-800 bg-zinc-900/40 text-zinc-300 active:bg-zinc-800"}`}>
                    <Icon size={20} strokeWidth={active ? 2.5 : 2} />
                    <span className="text-center text-[10px] leading-tight">{it.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
