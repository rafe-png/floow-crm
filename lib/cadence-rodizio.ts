// Rodízio da troca de SDR quando os leads batem os 20 dias de cadência.
// Função pura (sem React nem banco) pra poder ser testada sozinha.

export type RodizioLead = { id: string; sdr_responsavel?: string | null };
export type RodizioAssignment = { leadId: string; sdr: string };

/**
 * Distribui os leads SÓ entre os SDRs marcados, de forma equilibrada.
 *
 * - Cada lead vai pro SDR marcado que tem MENOS leads até ali (empate: ordem da lista).
 * - Quando dá, evita devolver o lead pro SDR que já era o dono (o sentido da troca é
 *   mudar de mão). Se o dono atual for o único marcado, o lead fica com ele mesmo.
 * - Nenhum SDR marcado → nenhuma atribuição.
 */
export function distribuirRodizio(
  leads: RodizioLead[],
  marcados: string[],
): RodizioAssignment[] {
  const sdrs = Array.from(new Set(marcados.map((n) => n.trim()).filter(Boolean)));
  if (sdrs.length === 0) return [];

  const carga = new Map<string, number>(sdrs.map((n) => [n, 0]));
  const maisLeve = (lista: string[]) =>
    lista.reduce((melhor, n) => (carga.get(n)! < carga.get(melhor)! ? n : melhor), lista[0]);

  return leads.map((l) => {
    const outros = sdrs.filter((n) => n !== l.sdr_responsavel);
    const sdr = maisLeve(outros.length ? outros : sdrs);
    carga.set(sdr, carga.get(sdr)! + 1);
    return { leadId: l.id, sdr };
  });
}
