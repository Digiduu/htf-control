-- Portfolio Progetti Digiduu: turni di Planning dei mesi passati (ultimi 12
-- mesi), per confrontare giornate pianificate e spese mese per mese
-- (build-portfolio-fixture.mjs dal 01/12/2026). Facoltativo: se vuoto la
-- pagina mostra solo il mese corrente e i futuri, come prima. Va applicata
-- PRIMA di caricare su Supabase una generazione che lo contiene.
alter table public.ppd_project_groups
  add column if not exists planning_past jsonb;

comment on column public.ppd_project_groups.planning_past is
  'Turni di Planning dei mesi passati: { months: ["YYYY-MM"], by_resource: [{ resource, role, days: { "YYYY-MM": giornate }, total }] }. Non entra nei totali di pianificazione.';
