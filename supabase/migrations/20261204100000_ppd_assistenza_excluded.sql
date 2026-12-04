-- Portfolio Progetti Digiduu: progetti di Assistenza agganciati a una scheda
-- (stesso Progetto Padre) le cui ore, ore previste e canoni fatturati NON
-- entrano nei totali del progetto (build-portfolio-fixture.mjs dal
-- 04/12/2026). Va applicata PRIMA di caricare su Supabase una generazione che
-- lo contiene.
alter table public.ppd_project_groups
  add column if not exists assistenza_excluded jsonb;

comment on column public.ppd_project_groups.assistenza_excluded is
  'Assistenza esclusa dai totali: { projects: [nomi], days: giornate spese escluse, revenue: canoni fatturati esclusi, draft: canoni in bozza esclusi }. Null se la scheda non ha assistenze agganciate.';
