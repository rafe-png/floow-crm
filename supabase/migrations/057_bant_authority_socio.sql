-- floow CRM — 057: novo valor no enum bant_authority.
-- A qualificação passou a usar "É o decisor" / "Tem sócio". Os valores antigos
-- ('influenciador', 'precisa_aprovar') continuam no enum (não dá pra remover valor
-- de enum sem recriar) mas não são mais oferecidos na UI.
alter type bant_authority add value if not exists 'tem_socio';
