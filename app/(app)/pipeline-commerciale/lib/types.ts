// Schema dei documenti di generazione della Pipeline Commerciale — porting 1:1
// dello schema descritto nell'handoff (sezione 3.1) e dei fixture reali.

export type Company = "oriens" | "digiduu";

export interface PipelineRow {
  cliente: string;
  origine: string | null;
  is_crm: boolean;
  crm_comment: string | null;
  // Fase CRM delle opportunità senza valorizzazione ("Fare preventivo" o
  // "Proposta"); assente nelle generazioni prima del 09/11/2026.
  crm_fase?: string | null;
  account: string | null;
  project_leader: string | null;
  referente: string | null;
  stato: string | null;
  // Titolo/oggetto del preventivo o ordine (es. "Fornitura e posa reti
  // anticaduta"), mostrato al passaggio del mouse sul codice in colonna
  // Origine. Non ancora presente in nessuna generazione storica esistente:
  // resta null finché la generazione da Odoo non lo porta.
  origine_titolo?: string | null;
  // Solo Digiduu, dalle etichette CRM dell'opportunità collegata ("Workshop",
  // "Progetti custom"); vuoto = "Altri progetti". Assente nelle generazioni
  // precedenti al 26/10/2026: lì il filtro "Tipo progetto" non compare.
  tipi_progetto?: string[];
  ordinato: number | null;
  months: (number | null)[];
  // Solo righe "Confermata - Fatturato" (dal 25/11/2026): stato di pagamento
  // delle fatture del mese — "paid" (pagate o in pagamento), "partial"
  // (pagamento parziale o misto), "unpaid" (non pagate).
  months_pay?: PayLevel[];
  // Note di credito del mese (importo negativo), dal 30/11/2026. Sono già
  // sottratte in months: servono solo a mostrarle in rosso nella cella.
  months_nc?: (number | null)[];
  totale: number | null;
  nota: string | null;
}

export type PayLevel = "paid" | "partial" | "unpaid" | null;

export interface StatoSummaryEntry {
  stato: string;
  color: string;
  months: number[];
  totale: number;
}

export interface TargetTableEntry {
  cliente: string | null;
  label?: string;
  ordinato: number;
  target: number;
  differenza: number;
}

export interface RevenueStep {
  label: string;
  op: string | null;
  value: number;
  bold?: boolean;
  highlight?: boolean;
}

export interface RevenueSummary {
  as_of: string;
  year: number;
  steps: RevenueStep[];
  source_note?: string;
  by_project_leader?: Record<string, RevenueStep[]>;
}

export interface PipelineDoc {
  label: string;
  year: number;
  generated_at: string | null;
  dual_mode: boolean;
  headers: string[] | null;
  source_note?: string | null;
  rows: PipelineRow[];
  overall: { ordinato: number | null; months: (number | null)[]; totale: number | null };
  stato_summary: StatoSummaryEntry[];
  target_table: TargetTableEntry[];
  revenue_summary?: RevenueSummary;
  // Anno successivo (dal 25/11/2026): stesso schema, mostrato col selettore
  // anno della pagina. Per i Project Leader le righe arrivano già filtrate
  // dalla funzione pipeline_generation_for_viewer.
  next_year?: PipelineDoc | null;
}
