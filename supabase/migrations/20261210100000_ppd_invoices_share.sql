-- Portfolio Progetti Digiduu: per ogni fattura della scheda, la quota che
-- conta nei ricavi di quella scheda (se diversa dall'imponibile: canoni di
-- assistenza esclusi, ordine condiviso tra più schede) e il canone escluso
-- segnalato dalla scheda. Servono al filtro Anno della pagina per calcolare
-- i ricavi dell'anno come quelli della scheda. Va applicata PRIMA di caricare
-- una generazione che li contiene.
alter table public.ppd_invoices
  add column if not exists share numeric,
  add column if not exists canone_out numeric;

comment on column public.ppd_invoices.share is
  'Quota della fattura che conta nei ricavi della scheda; null = tutto l''imponibile.';
comment on column public.ppd_invoices.canone_out is
  'Parte di canone di assistenza esclusa dai ricavi della scheda (segnalata solo dalla scheda proprietaria dell''ordine).';
