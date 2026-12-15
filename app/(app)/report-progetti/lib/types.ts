// Schema dei documenti di generazione del Report Progetti Digiduu — porting 1:1
// dello schema descritto nel pacchetto di handoff (DATA-SCHEMA.md) e dei
// fixture reali (ALL_PLS nell'Artifact di riferimento).

export interface Invoice {
  date: string;
  due_date: string | null;
  state: "posted" | "draft";
  amount: number;
  number: string | null;
  payment_state:
    | "paid"
    | "in_payment"
    | "partial"
    | "not_paid"
    | "reversed"
    | "blocked"
    | "invoicing_legacy";
  is_credit_note: boolean;
  is_overdue: boolean;
  // Portfolio (dal 10/12/2026): quota che conta nei ricavi della scheda, se
  // diversa dall'imponibile, e canone escluso segnalato dalla scheda.
  share?: number | null;
  canone_out?: number | null;
  // Solo nei valori "estesi" del Portfolio: id della fattura Odoo e ordine
  id?: number;
  order?: string | null;
}

export interface PlanningByResource {
  resource: string;
  role: string;
  days: Record<string, number>;
  total: number;
}

export interface PlanningFuture {
  months: string[];
  by_resource: PlanningByResource[];
  total_days: number;
  slot_count: number;
}

export interface Milestone {
  name: string;
  deadline: string | null;
  is_reached: boolean;
  reached_date: string | null;
  source: string | null;
}

export interface TaskStageEntry {
  stage: string;
  count: number;
}

export interface SaleOrder {
  id: number;
  name: string;
  date_start: string | null;
  date_end: string | null;
}

export interface Doc {
  name: string;
  location: string;
  date?: string | null;
  note?: string | null;
  // Link al file su SharePoint (documenti trovati dal 04/12/2026)
  url?: string | null;
}

export interface Group {
  id: number;
  ids: number[];
  name: string;
  partner: string;
  active: boolean;
  stage: string;
  // Solo Portfolio Progetti Digiduu (facoltativi): stato di avanzamento Odoo
  // del progetto (last_update_status) e giornate spese per persona dal mese
  // corrente (nome risorsa -> YYYY-MM -> giornate).
  update_status?: string | null;
  spent_by_resource?: Record<string, Record<string, number>>;
  // Giornate del mese corrente a foglio ore non ancora convalidate, per
  // persona (dal 15/12/2026): bollino rosso (in bozza) / verde (convalidate).
  spent_draft_by_resource?: Record<string, number> | null;
  // Turni di Planning dei mesi passati (ultimi 12 mesi, dal 01/12/2026), per
  // confrontare pianificate e spese mese per mese. Non entrano nei totali.
  planning_past?: { months: string[]; by_resource: { resource: string; role: string; days: Record<string, number>; total: number }[] };
  // Portfolio (dal 04/12/2026): progetti di Assistenza agganciati alla scheda
  // le cui ore e i cui canoni fatturati NON entrano nei totali del progetto.
  assistenza_excluded?: {
    projects: string[];
    days: number;
    revenue: number;
    draft: number;
    monthly?: Record<string, number>;
    by_resource?: Record<string, Record<string, number>>;
    // true quando il pulsante "Includi ore di assistenza" le ha rimesse nei totali
    included?: boolean;
  } | null;
  // Ordini di vendita del gruppo senza "Prezzo indicato in proposta".
  baseline_missing?: string[];
  // Previsioni di fattura a consuntivo (piano di fatturazione, stato
  // "Consuntivi") incluse nei Ricavi forecast.
  fc_consuntivi?: number;
  fc_consuntivi_lines?: { date: string | null; name: string; amount: number; order: string | null }[];
  date_start: string | null;
  date_end: string | null;
  chiusura: string | null;
  prop_days: number;
  prop_price: number;
  act_days: number;
  act_rev: number;
  draft_rev: number;
  plan_days: number;
  fc_rev: number;
  days_to_plan: number;
  members: string[];
  member_count: number;
  baseline_excluded: string[];
  sale_orders: SaleOrder[];
  invoices: Invoice[];
  invoiced_total: number;
  draft_total: number;
  paid_total: number;
  planning_future: PlanningFuture;
  tags: string[];
  milestones: Milestone[];
  task_stages: TaskStageEntry[];
  task_total: number;
  sal_docs: Doc[];
  cert_docs: Doc[];
  overdue_total: number;
  overdue_count: number;
  // Giornate a foglio ore con nota Odoo "Omaggio"/"Sospese" (x_studio_nota),
  // sull'intera vita del progetto — non hanno un dettaglio mensile, solo il
  // totale (vedi migration 20261009140000_ppd_omaggio_sospese.sql).
  omaggio_days: number;
  sospese_days: number;
  // Portfolio (dal 04/12/2026): dettaglio per voce degli ordini della scheda,
  // fatturato e giornate a foglio ore registrate su quella voce.
  // Dal 10/12/2026 { orders, lines } (ordini delle voci dei lavori del
  // progetto, ore del progetto per voce); prima solo l'elenco delle voci.
  so_lines?: SoLineDetail[] | SoDetail | null;
}

export interface SoLineDetail {
  order: string | null;
  name: string;
  ordered: number;
  invoiced: number;
  draft: number;
  // vecchio formato: giornate sulla voce da tutti i progetti
  days?: number;
  // nuovo formato: giornate del progetto della scheda / di altri progetti, e per mese
  days_here?: number;
  days_other?: number;
  here_m?: Record<string, number>;
  all_m?: Record<string, number>;
  canone: boolean;
  invoices: { number: string | null; date: string | null; state: "posted" | "draft"; amount: number }[];
}

export interface SoDetail {
  orders: { id?: number; live?: boolean; name: string; baseline: number; baseline_days: number; amount: number; counted: boolean }[];
  lines: SoLineDetail[];
  // Dal 10/12/2026 (pagina nuova del Portfolio): valori della scheda estesi a
  // tutti gli ordini collegati — tutte le loro fatture (parte non-canone),
  // baseline di quegli ordini, giornate di altri progetti (id progetto ->
  // YYYY-MM -> giornate) sulle loro voci non-canone.
  ext?: {
    invoices: Invoice[];
    other_days: Record<string, Record<string, number>>;
    prop_price: number;
    prop_days: number;
  };
}

export interface ProjectLeaderReport {
  pl_name: string;
  groups: Group[];
  notes: string[];
}

export interface Alert {
  key: "sforamento" | "sal" | "certificato";
  label: string;
  detail: string;
}

export interface RiepSummary {
  activeCount: number;
  totalCount: number;
  prop_days: number;
  prop_price: number;
  act_rev: number;
  fc_rev: number;
  invoiced_total: number;
  alertCount: number;
}
