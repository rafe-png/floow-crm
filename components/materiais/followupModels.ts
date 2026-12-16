// Modelos de imagem de Follow-up criativo. Cada modelo tem uma arte-base (imagem
// no bucket 'materiais') + a geometria medida nela: onde entra a FOTO do cliente
// (moldura) e, opcionalmente, o NOME. O gerador desenha por cima.
import { getSupabase } from "@/lib/supabase/client";

// Moldura da foto. Para um CÍRCULO: fw=fh e fr=fw/2.
export type PhotoSpec = { fx: number; fy: number; fw: number; fh: number; fr: number };
export type NameSpec = {
  x: number; baseline: number; capHeight: number; maxWidth: number;
  color: string; align: "left" | "center"; upper?: boolean;
};
export type FollowupGeo = {
  w: number; h: number;
  photo?: PhotoSpec;
  name?: NameSpec;
  defName?: string;
  defFy?: number; defFx?: number; defZoom?: number;
};

export type FollowupModel = {
  id: string;
  nome: string;
  descricao: string;
  bgPath: string;
  bgVer: number; // bump ao trocar a arte (fura cache)
  geo: FollowupGeo;
};

export const FOLLOWUP_MODELS: FollowupModel[] = [
  {
    id: "procura-se",
    nome: "Procura-se",
    descricao: "Cartaz “procura-se” com a foto e o nome do cliente.",
    bgPath: "followup/procura-se.png",
    bgVer: 10,
    geo: {
      w: 2000, h: 2300,
      photo: { fx: 659, fy: 846, fw: 584, fh: 596, fr: 44 },
      name: { x: 950, baseline: 800, capHeight: 64, maxWidth: 540, color: "#0B0B0B", align: "center", upper: true },
      defName: "EDNA", defFy: 35, defFx: 50, defZoom: 100,
    },
  },
  {
    id: "esqueleto",
    nome: "Esperando retorno",
    descricao: "“Eu esperando você me responder” — a foto do cliente na bolha.",
    bgPath: "followup/esqueleto.png",
    bgVer: 1,
    geo: {
      w: 2000, h: 2300,
      photo: { fx: 1174, fy: 278, fw: 490, fh: 490, fr: 245 },
      defFy: 40, defFx: 50, defZoom: 100,
    },
  },
  {
    id: "moda-center",
    nome: "Dia perfeito (Moda Center)",
    descricao: "Frase no céu do Moda Center — a foto do cliente no sinal.",
    bgPath: "followup/moda-center.png",
    bgVer: 10,
    geo: {
      w: 2000, h: 2300,
      photo: { fx: 67, fy: 1437, fw: 342, fh: 342, fr: 171 },
      defFy: 40, defFx: 50, defZoom: 100,
    },
  },
];

// URL pública da arte-base. Sempre com ?v= pra furar cache quando a arte muda.
export function modelBgUrl(bgPath: string, version?: number): string {
  const base = getSupabase().storage.from("materiais").getPublicUrl(bgPath).data.publicUrl;
  return `${base}?v=${version ?? 1}`;
}
