"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { useAdCodes } from "@/lib/hooks/useAdCodes";

/** Formata um código numérico como [01]. (Mantido p/ compatibilidade.) */
export function formatCreativeCode(n: number | null | undefined): string {
  if (n == null) return "—";
  return `[${String(n).padStart(2, "0")}]`;
}

/** Rótulo do criativo priorizando o texto (alfanumérico, ex: V7V3) e caindo no número. */
export function codeLabel(txt: string | null | undefined, num: number | null | undefined): string {
  if (txt) return `[${txt}]`;
  if (num != null) return `[${String(num).padStart(2, "0")}]`;
  return "—";
}

type PickerProps = {
  value: string | null;
  // null = remover a seleção (clicar no código já selecionado desmarca).
  onChange: (v: string | null) => void;
};

/** Grade dos códigos de anúncio CADASTRADOS (Configurações) — aceita alfanuméricos
 *  (ex: V7V3, C1-25). Campo abaixo pra digitar um código avulso não cadastrado. */
export function CreativeCodePicker({ value, onChange }: PickerProps) {
  const codes = useAdCodes();
  const [custom, setCustom] = useState("");
  const known = value == null || codes.some((c) => c.code === value);

  function useCustom() {
    const c = custom.trim().toUpperCase();
    if (!c) return;
    onChange(c);
    setCustom("");
  }

  return (
    <div>
      {codes.length > 0 ? (
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {codes.map((c) => {
            const selected = value === c.code;
            return (
              <button
                key={c.id}
                type="button"
                title={selected ? "Clique pra remover a seleção" : c.label || undefined}
                onClick={() => onChange(selected ? null : c.code)}
                className={`flex items-center justify-center gap-1.5 rounded-md border px-2 py-2 text-xs font-semibold transition-colors ${
                  selected
                    ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-200"
                    : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                }`}
              >
                <span>[{c.code}]</span>
                {c.label && <span className="truncate text-[10px] font-normal text-zinc-500">{c.label}</span>}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="rounded-md border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-xs text-zinc-500">
          Nenhum código cadastrado ainda. Cadastre em <b className="text-zinc-300">Configurações → Códigos de anúncio</b>, ou digite um abaixo.
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value.toUpperCase())}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); useCustom(); } }}
          placeholder="Outro código (ex: V7V3)"
          className="w-40 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs uppercase text-zinc-200 outline-none focus:border-[#f5c518]"
        />
        <button
          type="button"
          onClick={useCustom}
          className="rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-700"
        >
          Usar
        </button>
        {value != null && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="ml-auto rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300 hover:border-rose-500/50"
          >
            Remover
          </button>
        )}
      </div>

      {value != null && !known && (
        <p className="mt-2 text-xs text-emerald-300">Selecionado: <span className="font-semibold">[{value}]</span></p>
      )}
    </div>
  );
}

type DialogProps = {
  open: boolean;
  leadName: string;
  initial?: string | null;
  initialValor?: number | null;
  onCancel: () => void;
  /** Confirma com o valor do negócio (obrigatório) + o código (ou null se pular). */
  onConfirm: (codigo: string | null, valor: number) => Promise<void>;
};

/** Popup ao marcar negócio GANHO: exige o valor do negócio + (opcional) o criativo. */
export function CreativeCodeDialog({ open, leadName, initial = null, initialValor = null, onCancel, onConfirm }: DialogProps) {
  const [codigo, setCodigo] = useState<string | null>(initial);
  const [valor, setValor] = useState<string>(initialValor != null ? String(initialValor) : "");
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const valorNum = Number(valor);
  const valorOk = valor.trim() !== "" && Number.isFinite(valorNum) && valorNum > 0;

  async function confirm(value: string | null) {
    if (!valorOk) return;
    setSaving(true);
    try {
      await onConfirm(value, valorNum);
      setCodigo(null);
      setValor("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-zinc-800 px-5 py-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">🎉 Fechou! Registre o valor do negócio</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              {leadName} · o valor é obrigatório pra marcar como ganho
            </p>
          </div>
          <button onClick={onCancel} className="text-zinc-500 hover:text-zinc-300" aria-label="Cancelar">
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* Valor do negócio — obrigatório */}
          <label className="mb-1.5 block text-sm font-medium text-zinc-200">
            Valor do negócio (R$) <span className="text-emerald-400">*</span>
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500">R$</span>
            <input
              type="number"
              min="1"
              step="1"
              autoFocus
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder="Ex: 1397"
              className="w-full rounded-md border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-3 text-sm text-zinc-100 outline-none focus:border-emerald-500"
            />
          </div>

          <div className="mt-5 mb-1.5 text-sm font-medium text-zinc-200">
            Qual criativo trouxe esse cliente? <span className="text-xs font-normal text-zinc-500">(opcional)</span>
          </div>
          <CreativeCodePicker value={codigo} onChange={setCodigo} />
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-zinc-800 px-5 py-3">
          <button
            onClick={() => confirm(null)}
            type="button"
            disabled={saving || !valorOk}
            title={!valorOk ? "Preencha o valor do negócio" : "Marcar como ganho sem informar o criativo"}
            className="rounded-md px-3 py-2 text-sm text-zinc-500 hover:text-zinc-300 disabled:opacity-40"
          >
            Sem criativo
          </button>
          <button
            onClick={() => confirm(codigo)}
            type="button"
            disabled={!valorOk || saving}
            className="rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-400 disabled:opacity-50"
          >
            {saving ? "Salvando…" : "Confirmar negócio ganho"}
          </button>
        </footer>
      </div>
    </div>
  );
}
