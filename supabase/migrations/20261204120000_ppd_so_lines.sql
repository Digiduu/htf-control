-- Portfolio Progetti Digiduu: dettaglio ricavi per voce degli ordini di
-- vendita della scheda (pulsante "Esplodi dettaglio ricavi" della nuova
-- pagina), da build-portfolio-fixture.mjs dal 04/12/2026. Va applicata PRIMA
-- di caricare su Supabase una generazione che lo contiene.
alter table public.ppd_project_groups
  add column if not exists so_lines jsonb;

comment on column public.ppd_project_groups.so_lines is
  'Per voce d''ordine: [{ order, name, ordered, invoiced, draft, days (giornate a foglio ore sulla voce), canone, invoices: [{ number, date, state, amount }] }]. Null se il dettaglio non è stato scaricato.';
