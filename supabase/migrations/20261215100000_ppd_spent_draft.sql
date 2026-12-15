-- Portfolio Progetti Digiduu: giornate a foglio ore del mese corrente NON
-- ancora convalidate (account.analytic.line.validated = false), per persona
-- (nome risorsa -> giornate). Servono al bollino rosso/verde accanto alle
-- giornate spese nella tabella di pianificazione. Va applicata PRIMA di
-- caricare una generazione che le contiene.
alter table public.ppd_project_groups
  add column if not exists spent_draft_by_resource jsonb;

comment on column public.ppd_project_groups.spent_draft_by_resource is
  'Giornate del mese corrente in bozza (non convalidate) per persona: { "Nome": giornate }.';
