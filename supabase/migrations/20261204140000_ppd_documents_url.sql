-- Portfolio Progetti Digiduu: link al file SharePoint dei documenti SAL /
-- Certificato, trovati a ogni aggiornamento dal 04/12/2026 (vedi
-- build-portfolio-fixture.mjs, blocco "Documenti SAL / Certificato da
-- SharePoint"). Va applicata PRIMA di caricare una generazione che lo contiene.
alter table public.ppd_documents
  add column if not exists url text;

comment on column public.ppd_documents.url is
  'Indirizzo del file su SharePoint/OneDrive. Null per i documenti abbinati a mano nelle generazioni precedenti.';
