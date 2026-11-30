#!/usr/bin/env node
// Costruisce i fixture della Pipeline Commerciale (fixtures/<company>/<data>.json)
// a partire dagli scarichi grezzi di Odoo fatti via MCP in una sessione Claude
// (risultati di search_records salvati su disco così come restituiti, mai
// ritrascritti a mano). Regole: skill "pipeline-commerciale-odoo" + schema a
// stati introdotto il 05/10/2026 (Previsione - Probabile/Possibile via
// Fattibilità) + note di credito incluse dal 08/10/2026.
//
// File attesi nella cartella <raw>:
//   inv_oriens.json, inv_digiduu.json  account.move out_invoice+out_refund
//                                       dell'anno, state != cancel, per azienda
//                                       (name, move_type, partner_id,
//                                       commercial_partner_id, invoice_origin,
//                                       invoice_date, state, amount_untaxed_signed)
//   piano.json      x_piano_fatturazione_d, entrambe le aziende, kanban_state
//                   in Proposta/Consuntivi/Target, x_studio_date nell'anno
//   crm.json        crm.lead opportunità in fase "Fare preventivo", entrambe
//   projects.json   project.project non interni/non template (gli archiviati
//                   vengono ignorati), nell'ordinamento predefinito di Odoo
//   partners.json   res.partner di tutti i clienti coinvolti (+ loro
//                   commercial_partner_id), con user_id, digiduu_account_id,
//                   project_leader_id
//   so_tipo.json    (facoltativo, solo Digiduu) sale.order company_id=6 con
//                   tag_ids != false o opportunity_id.tag_ids != false
//                   (name, tag_ids, opportunity_id)
//   lead_tipo.json  (facoltativo, solo Digiduu) crm.lead company_id=6, attive
//                   e archiviate, tag_ids != false (name, tag_ids)
//   crm_tags.json   (facoltativo) crm.tag, tutte (name)
//                   → campo tipi_progetto delle righe (filtro "Tipo progetto")
//   crm_proposta.json    (facoltativo, dal 09/11/2026) crm.lead type=opportunity
//                        in fase "Proposta" (stage_id=33), company_id in [1,6]
//                        (name, partner_id, expected_revenue, user_id,
//                        company_id, stage_id, order_ids, tag_ids)
//   proposta_orders.json sale.order con opportunity_id.stage_id=33
//                        (name, opportunity_id, state, amount_untaxed,
//                        invoice_ids, company_id)
//   proposta_piano.json  x_piano_fatturazione_d con
//                        x_studio_many2one_field_WPfGn.opportunity_id.stage_id=33,
//                        tutte le date (x_studio_many2one_field_WPfGn,
//                        x_studio_kanban_state, x_studio_date, x_studio_value,
//                        x_active)
//   partners_proposta.json (facoltativo) res.partner dei clienti di quelle
//                        opportunità non già in partners.json (+ aziende madri)
//                   → elenco "Proposta in fase di valorizzazione": opportunità
//                     in "Proposta" non valorizzate, cioè senza fatture e
//                     senza righe di piano attive (stato diverso da
//                     "Bloccato") sui loro preventivi non annullati
//
// Uso: node scripts/build-pipeline-fixture.mjs <raw> <data YYYY-MM-DD> "<source_note oriens>" "<source_note digiduu>"
// Il target annuo per cliente (solo Digiduu) non viene da Odoo: è ripreso
// dalla tabellina target_table dell'ultimo fixture Digiduu esistente.

import { existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const [raw, dataAsOf, noteOriens, noteDigiduu] = process.argv.slice(2);
if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(dataAsOf || "")) {
  console.error("Uso: node scripts/build-pipeline-fixture.mjs <raw> <YYYY-MM-DD> [note oriens] [note digiduu]");
  process.exit(1);
}
const YEAR = Number(dataAsOf.slice(0, 4));
const load = (f) => JSON.parse(readFileSync(join(raw, f), "utf-8")).records;

const MONTHS = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];
const STATI = [
  ["Bozza - Contrattualizzato", "BDD7EE"],
  ["Confermata - Fatturato", "C6E0B4"],
  ["Previsione - Probabile", "FFC000"],
  ["Previsione - Possibile", "FFF2CC"],
  ["Consuntivi", "FFFF00"],
  ["Target", "CCC0DA"],
];
// Ordine delle righe dello stesso ordine di vendita
const ROW_ORDER = ["Confermata - Fatturato", "Bozza - Contrattualizzato", "Previsione - Probabile", "Previsione - Possibile", "Consuntivi", "Target"];
// x_fattibilita: id 2 = Probabile, id 1 = Possibile
const FATTIBILITA_PROBABILE = 2;

const round2 = (n) => Math.round(n * 100) / 100;

const partners = new Map(load("partners.json").map((p) => [p.id, p]));
// partners_2027.json (facoltativo): contatti presenti solo nei dati dell'anno successivo
for (const f of ["partners_2027.json"]) if (existsSync(join(raw, f))) for (const p of load(f)) if (!partners.has(p.id)) partners.set(p.id, p);
if (existsSync(join(raw, "partners_proposta.json"))) {
  for (const p of load("partners_proposta.json")) if (!partners.has(p.id)) partners.set(p.id, p);
}
// Opportunità in fase "Proposta" non valorizzate (vedi intestazione)
const hasProposta = ["crm_proposta.json", "proposta_orders.json", "proposta_piano.json"].every((f) => existsSync(join(raw, f)));
const ORDER_STATE = { draft: "bozza", sent: "inviato", sale: "confermato" };
const unvaluedProposta = [];
if (hasProposta) {
  const orders = load("proposta_orders.json");
  const pianoP = load("proposta_piano.json");
  for (const l of load("crm_proposta.json")) {
    const os = orders.filter((o) => o.opportunity_id?.[0] === l.id && o.state !== "cancel");
    const ids = new Set(os.map((o) => o.id));
    const valued =
      os.some((o) => o.invoice_ids.length) ||
      pianoP.some((p) => p.x_active !== false && p.x_studio_kanban_state !== "blocked" && ids.has(p.x_studio_many2one_field_WPfGn?.[0]));
    if (!valued) unvaluedProposta.push({ ...l, orders: os });
  }
}
// inv_payment.json (facoltativo): account.move delle fatture dell'anno, campi
// id, payment_state → bollino di pagamento sulle fatture confermate.
const paymentState = new Map(existsSync(join(raw, "inv_payment.json")) ? load("inv_payment.json").map((m) => [m.id, m.payment_state]) : []);
// Livello di pagamento di un mese: tutte pagate/in pagamento = "paid", nessuna
// pagata = "unpaid", altrimenti (anche pagamento parziale) = "partial".
const payLevel = (states) => {
  if (!states.length) return null;
  const done = states.filter((p) => p === "paid" || p === "in_payment").length;
  if (done === states.length) return "paid";
  if (done === 0 && states.every((p) => p === "not_paid")) return "unpaid";
  return "partial";
};
const projects = load("projects.json");
const piano = load("piano.json");
const crm = load("crm.json");

// Filtro "Tipo progetto" (solo Digiduu): tutte le etichette CRM
// dell'opportunità collegata all'ordine e dell'ordine stesso, col nome che
// hanno in Odoo. Righe senza etichette = tipi_progetto vuoto, cioè "Senza
// etichetta" nella pagina.
// so_titoli.json (facoltativo): sale.order [company_id in (1,6), name in
// <codici Origine delle righe>], campi name, x_studio_titolo_contratto_cliente,
// company_id — titolo del contratto mostrato al passaggio sul codice commessa.
const contractTitles = new Map(
  (existsSync(join(raw, "so_titoli.json")) ? JSON.parse(readFileSync(join(raw, "so_titoli.json"), "utf-8")).records : [])
    .filter((s) => s.x_studio_titolo_contratto_cliente)
    .map((s) => [s.name, s.x_studio_titolo_contratto_cliente.trim()])
);

const hasTipo =["so_tipo.json", "lead_tipo.json", "crm_tags.json"].every((f) => existsSync(join(raw, f)));
const tagNames = new Map(hasTipo ? load("crm_tags.json").map((t) => [t.id, t.name.trim()]) : []);
const toTipi = (ids) => [...new Set(ids)].map((id) => tagNames.get(id) ?? `Etichetta ${id}`).sort((a, b) => a.localeCompare(b, "it"));
const leadTagIds = new Map(hasTipo ? load("lead_tipo.json").map((l) => [l.id, l.tag_ids]) : []);
const orderTipi = new Map(
  hasTipo
    ? load("so_tipo.json").map((o) => [o.name, toTipi([...o.tag_ids, ...(o.opportunity_id ? leadTagIds.get(o.opportunity_id[0]) || [] : [])])])
    : []
);

function commercial(pid) {
  const p = partners.get(pid);
  if (!p) return null;
  return p.commercial_partner_id ? p.commercial_partner_id[0] : p.id;
}
function clientName(pid) {
  const c = partners.get(commercial(pid));
  return c ? c.name.trim() : partners.get(pid)?.name?.trim() ?? "n.d.";
}
// Valore di un campo m2o sul contatto, con priorità al valore del contatto
// figlio e roll-up sull'azienda madre (commercial_partner_id).
function partnerUser(pid, field) {
  const p = partners.get(pid);
  if (p && p[field]) return p[field][1];
  const c = partners.get(commercial(pid));
  if (c && c[field]) return c[field][1];
  return null;
}

// Solo progetti attivi; se più progetti attivi puntano allo stesso ordine vale
// l'ultimo nell'ordinamento predefinito di Odoo (stesso esito delle generazioni
// precedenti).
function projectFallback(companyId, orderName, commercialId) {
  const own = projects.filter((p) => p.company_id?.[0] === companyId && p.active !== false);
  const linked = own.findLast((p) => p.reinvoiced_sale_order_id && p.reinvoiced_sale_order_id[1] === orderName && p.user_id);
  if (linked) return linked.user_id[1];
  // Clienti confrontati per nome: i contatti duplicati (stesso nome, id
  // diversi) contano come lo stesso cliente.
  const counts = {};
  for (const p of own) {
    if (p.user_id && p.partner_id && clientName(p.partner_id[0]) === clientName(commercialId)) {
      counts[p.user_id[1]] = (counts[p.user_id[1]] || 0) + 1;
    }
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

// Digiduu: il nome dell'opportunità perde il prefisso "<cliente> - " (la
// colonna Cliente lo mostra già); Oriens lo tiene. Nome non ripulito dagli
// spazi interni, come nelle generazioni precedenti.
function crmOrigin(name, cliente, isDig) {
  if (!isDig) return name;
  const i = name.indexOf(" - ");
  if (i < 0) return name;
  const head = name.slice(0, i).toLowerCase();
  const c = cliente.toLowerCase();
  return c.startsWith(head) || head.startsWith(c) ? name.slice(i + 3) : name;
}

function buildDoc(company, Y, invRecs, pianoRecs, main) {
  const isDig = company === "digiduu";
  const companyId = isDig ? 6 : 1;
  // key cliente|origine|stato → { partnerId, months[] }
  const cells = new Map();
  const add = (partnerId, origine, stato, monthIdx, amount, isInvoice, payState, isRefund = false) => {
    const cliente = clientName(partnerId);
    const key = `${cliente}|${origine}|${stato}`;
    if (!cells.has(key))
      cells.set(key, { cliente, origine, stato, partnerId, months: Array(12).fill(0), nc: Array(12).fill(0), pay: Array.from({ length: 12 }, () => []), isInvoice });
    cells.get(key).months[monthIdx] += amount;
    // Note di credito: già sottratte in months (importo negativo), tenute anche
    // a parte per mostrarle in rosso nella cella (campo months_nc).
    if (isRefund) cells.get(key).nc[monthIdx] += amount;
    if (payState) cells.get(key).pay[monthIdx].push(payState);
  };

  for (const inv of invRecs) {
    if (!["draft", "posted"].includes(inv.state)) continue;
    const stato = inv.state === "draft" ? "Bozza - Contrattualizzato" : "Confermata - Fatturato";
    const m = Number(inv.invoice_date.slice(5, 7)) - 1;
    const pid = (inv.partner_id || inv.commercial_partner_id)[0];
    // Stato di pagamento solo per le fatture confermate (non note di credito né fatture stornate)
    const ps = inv.payment_state ?? paymentState.get(inv.id);
    const payState = inv.state === "posted" && inv.move_type === "out_invoice" && ps && ps !== "reversed" ? ps : null;
    add(pid, inv.invoice_origin || "n.d.", stato, m, inv.amount_untaxed_signed, true, payState, inv.move_type === "out_refund");
  }
  for (const r of pianoRecs) {
    if (r.x_studio_company_id?.[0] !== companyId) continue;
    if (!r.x_studio_date || Number(r.x_studio_date.slice(0, 4)) !== Y) continue;
    let stato;
    if (r.x_studio_kanban_state === "Proposta") {
      stato = (r.x_studio_many2many_field_BuQG5 || []).includes(FATTIBILITA_PROBABILE) ? "Previsione - Probabile" : "Previsione - Possibile";
    } else if (r.x_studio_kanban_state === "Consuntivi") stato = "Consuntivi";
    else if (r.x_studio_kanban_state === "Target") stato = "Target";
    else continue;
    const m = Number(r.x_studio_date.slice(5, 7)) - 1;
    add(r.x_studio_cliente[0], r.x_studio_many2one_field_WPfGn ? r.x_studio_many2one_field_WPfGn[1] : "n.d.", stato, m, r.x_studio_value || 0, false);
  }

  const rows = [];
  for (const c of cells.values()) {
    const months = c.months.map((v) => (Math.abs(v) < 0.005 ? null : round2(v)));
    const totale = round2(c.months.reduce((a, b) => a + b, 0));
    if (months.every((v) => v === null)) continue;
    const comm = commercial(c.partnerId);
    const fb = () => (c.origine !== "n.d." ? projectFallback(companyId, c.origine, comm) : projectFallback(companyId, null, comm));
    rows.push({
      account: isDig ? partnerUser(c.partnerId, "digiduu_account_id") ?? "Non assegnato" : null,
      cliente: c.cliente,
      crm_comment: null,
      is_crm: false,
      months,
      nota: null,
      ordinato: c.isInvoice ? totale : 0,
      origine: c.origine,
      project_leader: isDig ? partnerUser(c.partnerId, "project_leader_id") ?? fb() ?? "Non assegnato" : null,
      referente: isDig ? null : partnerUser(c.partnerId, "user_id") ?? fb() ?? "Non assegnato",
      stato: c.stato,
      ...(isDig && hasTipo ? { tipi_progetto: orderTipi.get(c.origine) || [] } : {}),
      totale,
      ...(c.stato === "Confermata - Fatturato" && c.pay.some((p) => p.length) ? { months_pay: c.pay.map(payLevel) } : {}),
      ...(c.nc.some((v) => Math.abs(v) >= 0.005) ? { months_nc: c.nc.map((v) => (Math.abs(v) < 0.005 ? null : round2(v))) } : {}),
    });
  }

  // Opportunità CRM "Fare preventivo" di clienti non ancora in pipeline
  const present = new Set(rows.map((r) => r.cliente.toLowerCase()));
  const crmAdded = [];
  for (const l of crm) {
    if (l.company_id?.[0] !== companyId || !l.partner_id) continue;
    const cliente = clientName(l.partner_id[0]);
    if (present.has(cliente.toLowerCase())) continue;
    const comm = commercial(l.partner_id[0]);
    const imp = l.expected_revenue
      ? `Importo stimato ${l.expected_revenue.toLocaleString("it-IT")} EUR. ma la riga resta senza valori: è ancora una stima non quotata. non un ordine o un piano di fatturazione.`
      : "Nessun importo/piano di fatturazione ancora associato in Odoo.";
    const fb = () => projectFallback(companyId, null, comm) ?? l.user_id?.[1] ?? null;
    const row = {
      account: isDig ? partnerUser(l.partner_id[0], "digiduu_account_id") ?? "Non assegnato" : null,
      cliente,
      crm_comment: `Opportunità CRM "${l.name.trim()}" - fase "Fare preventivo". ${imp}`,
      crm_fase: "Fare preventivo",
      is_crm: true,
      months: Array(12).fill(null),
      nota: null,
      ordinato: null,
      origine: `${crmOrigin(l.name, cliente, isDig)} (opp. CRM)`,
      project_leader: isDig ? partnerUser(l.partner_id[0], "project_leader_id") ?? fb() ?? "Non assegnato" : null,
      referente: isDig ? null : partnerUser(l.partner_id[0], "user_id") ?? fb() ?? "Non assegnato",
      stato: "Previsione - Possibile",
      ...(isDig && hasTipo ? { tipi_progetto: toTipi(leadTagIds.get(l.id) || []) } : {}),
      totale: null,
    };
    rows.push(row);
    crmAdded.push(row);
  }

  // Opportunità in fase "Proposta" non valorizzate: tutte, anche di clienti
  // già in pipeline (è l'opportunità a non avere previsioni, non il cliente).
  for (const l of unvaluedProposta) {
    if (l.company_id?.[0] !== companyId || !l.partner_id) continue;
    const cliente = clientName(l.partner_id[0]);
    const comm = commercial(l.partner_id[0]);
    const prev = l.orders.length
      ? `Preventiv${l.orders.length > 1 ? "i" : "o"} ${l.orders.map((o) => `${o.name} (${ORDER_STATE[o.state] || o.state})`).join(", ")} senza piano di fatturazione né fatture.`
      : "Nessun preventivo collegato in Odoo.";
    const stima = l.expected_revenue ? ` Importo stimato ${l.expected_revenue.toLocaleString("it-IT")} EUR.` : "";
    const fb = () => projectFallback(companyId, null, comm) ?? l.user_id?.[1] ?? null;
    const row = {
      account: isDig ? partnerUser(l.partner_id[0], "digiduu_account_id") ?? "Non assegnato" : null,
      cliente,
      crm_comment: `Opportunità CRM "${l.name.trim()}" - fase "Proposta". ${prev}${stima}`,
      crm_fase: "Proposta",
      is_crm: true,
      months: Array(12).fill(null),
      nota: null,
      ordinato: null,
      origine: `${crmOrigin(l.name, cliente, isDig)} (opp. CRM)`,
      project_leader: isDig ? partnerUser(l.partner_id[0], "project_leader_id") ?? fb() ?? "Non assegnato" : null,
      referente: isDig ? null : partnerUser(l.partner_id[0], "user_id") ?? fb() ?? "Non assegnato",
      stato: "Previsione - Possibile",
      ...(isDig && hasTipo ? { tipi_progetto: toTipi(leadTagIds.get(l.id) || l.tag_ids || []) } : {}),
      totale: null,
    };
    rows.push(row);
    crmAdded.push(row);
  }

  const coll = (a, b) => (a || "").localeCompare(b || "", "it", { sensitivity: "base" });
  rows.sort((a, b) =>
    (isDig ? 0 : coll(a.referente, b.referente)) ||
    coll(a.cliente, b.cliente) ||
    (a.is_crm === b.is_crm ? 0 : a.is_crm ? 1 : -1) ||
    coll(a.origine === "n.d." ? "￿" : a.origine, b.origine === "n.d." ? "￿" : b.origine) ||
    ROW_ORDER.indexOf(a.stato) - ROW_ORDER.indexOf(b.stato)
  );

  const stato_summary = STATI.map(([stato, color]) => {
    const months = Array(12).fill(0);
    for (const r of rows) if (r.stato === stato && !r.is_crm) r.months.forEach((v, i) => (months[i] += v || 0));
    return { stato, color, months: months.map(round2), totale: round2(months.reduce((a, b) => a + b, 0)) };
  });
  const overallMonths = Array(12).fill(0);
  rows.forEach((r) => r.months.forEach((v, i) => (overallMonths[i] += v || 0)));
  const overall = {
    months: overallMonths.map(round2),
    ordinato: round2(rows.reduce((a, r) => a + (r.ordinato || 0), 0)),
    totale: round2(rows.reduce((a, r) => a + (r.totale || 0), 0)),
  };

  let target_table = [];
  if (isDig && main) {
    const prevFile = readdirSync(join("fixtures", company)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f < `${dataAsOf}.json`).sort().pop();
    const prev = JSON.parse(readFileSync(join("fixtures", company, prevFile), "utf-8"));
    target_table = prev.target_table.map((t) => {
      const ordinato = t.cliente.startsWith("Altri") && !rows.some((r) => r.cliente === t.cliente)
        ? 0
        : round2(rows.filter((r) => r.cliente === t.cliente).reduce((a, r) => a + (r.ordinato || 0), 0));
      return { cliente: t.cliente, ordinato, target: t.target, differenza: round2(t.target - ordinato) };
    });
    const orphan = target_table.filter((t) => !t.cliente.startsWith("Altri") && !rows.some((r) => r.cliente === t.cliente));
    if (orphan.length) console.warn(`⚠️  ${company}: target senza righe in pipeline: ${orphan.map((t) => t.cliente).join(", ")}`);
  }

  const headers = isDig
    ? ["Account", "Project Leader", "Cliente", "Origine", "Ordinato", ...MONTHS, `TOTALE ${Y}`, "Cliente", `Ordinato ${Y}`, "Target", "Differenza"]
    : ["Referente", "Cliente", "Origine", "Ordinato", ...MONTHS, `TOTALE ${Y}`];

  // Titolo del contratto (sale.order.x_studio_titolo_contratto_cliente) per
  // ogni codice commessa: la pagina lo mostra passando sopra la colonna
  // Origine (campo origine_titolo delle righe).
  for (const r of rows) {
    if (!r.is_crm && r.origine && contractTitles.has(r.origine)) r.origine_titolo = contractTitles.get(r.origine);
  }

  const out = {
    dual_mode: isDig,
    generated_at: `${dataAsOf}T00:00:00+02:00`,
    headers,
    label: isDig ? "Digiduu" : "Oriens Consulting",
    overall,
    revenue_summary: null,
    rows,
    source_note: (isDig ? noteDigiduu : noteOriens) || `Rigenerazione live del ${dataAsOf} da Odoo via MCP.`,
    stato_summary,
    target_table,
    year: Y,
  };
  if (main) logBuild(out, rows, crmAdded, isDig);
  return out;
}

function logBuild(out, rows, crmAdded, isDig) {
  console.log(`\n=== ${out.label} ${out.year}`);
  console.log(`righe: ${rows.length} (di cui ${crmAdded.length} da opportunità CRM)`);
  console.log(`ordinato: ${out.overall.ordinato}  totale: ${out.overall.totale}`);
  for (const s of out.stato_summary) console.log(`  ${s.stato}: ${s.totale}`);
  for (const k of isDig ? ["account", "project_leader"] : ["referente"]) {
    const na = [...new Set(rows.filter((r) => r[k] === "Non assegnato").map((r) => r.cliente))];
    if (na.length) console.log(`  ${k} "Non assegnato": ${na.join(", ")}`);
  }
  if (isDig && hasTipo) {
    for (const t of [...new Set(rows.flatMap((r) => r.tipi_progetto))].sort()) {
      const o = [...new Set(rows.filter((r) => r.tipi_progetto.includes(t)).map((r) => r.origine))];
      console.log(`  ${t}: ${o.join(", ") || "nessuna riga"}`);
    }
  }
  const neg = rows.filter((r) => (r.totale || 0) < 0);
  if (neg.length) console.log(`  righe con totale negativo: ${neg.map((r) => `${r.cliente} ${r.origine} ${r.totale}`).join("; ")}`);
}

// Anno successivo (facoltativo): inv_<anno+1>.json (account.move come sopra ma
// invoice_date nell'anno successivo, entrambe le aziende, + company_id e
// payment_state) e piano_<anno+1>.json (come piano.json, anno successivo).
// Finisce nel campo next_year del documento, mostrato col selettore anno.
const NEXT = YEAR + 1;
const hasNext = existsSync(join(raw, `inv_${NEXT}.json`)) && existsSync(join(raw, `piano_${NEXT}.json`));
for (const company of ["oriens", "digiduu"]) {
  const companyId = company === "digiduu" ? 6 : 1;
  const out = buildDoc(company, YEAR, load(company === "digiduu" ? "inv_digiduu.json" : "inv_oriens.json"), piano, true);
  if (hasNext) {
    out.next_year = buildDoc(
      company,
      NEXT,
      load(`inv_${NEXT}.json`).filter((i) => i.company_id?.[0] === companyId),
      load(`piano_${NEXT}.json`),
      false
    );
    console.log(`   ${NEXT}: ${out.next_year.rows.filter((r) => !r.is_crm).length} righe, totale ${out.next_year.overall.totale}`);
  }
  const file = join("fixtures", company, `${dataAsOf}.json`);
  writeFileSync(file, JSON.stringify(out, null, 2) + "\n", "utf-8");
  console.log(`   → ${file}`);
}
