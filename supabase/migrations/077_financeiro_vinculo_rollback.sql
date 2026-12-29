-- floow CRM — desfaz a TRAVA da 077 (o ganho volta a ser gravado direto, como antes).
-- As colunas financeiro_* ficam: guardam o vínculo dos clientes já cadastrados e não atrapalham.
-- Use junto com a volta do CRM para a versão anterior.
drop trigger if exists trg_guard_lead_ganho on leads;
drop function if exists guard_lead_ganho();
notify pgrst, 'reload schema';
