#!/usr/bin/env node
// Costruisce da zero i fixture di Portfolio Progetti Digiduu a partire dagli
// scarichi grezzi di Odoo fatti via MCP in una sessione Claude (risultati di
// search_records/aggregate_records salvati su disco così come restituiti):
//   fixtures/portfolio-progetti-digiduu/<data>.json
//   fixtures/portfolio-progetti-digiduu/active-projects-by-phase-<data>.json
// che poi vanno caricati con gli script di import già esistenti.
//
// Regole (ricostruite e verificate gruppo per gruppo contro la generazione
// del 08/10/2026, che era stata prodotta a mano in sessione):
// - Perimetro: progetti Digiduu (company_id=6), attivi e archiviati, esclusi
//   solo i modelli (is_template) e i progetti in fase "Non aggiornare" (i
//   progetti interni restano, come nelle generazioni precedenti).
// - Gruppo = conto analitico del progetto -> campo x_studio_progetto_padre;
//   senza padre il progetto è un gruppo a sé. Id e nome del gruppo: il
//   progetto il cui nome coincide col padre, altrimenti il primo membro
//   nell'ordinamento predefinito di Odoo (projects.json va scaricato così).
// - Numeri: somma dei campi pf_* dei membri; giornate/ricavi Baseline
//   (pf_proposal_*) contati una sola volta per ordine di vendita
//   (reinvoiced_sale_order_id), i membri doppi finiscono in baseline_excluded.
// - Stato/cliente/PL/chiusura dal progetto canonico; attivo se almeno un
//   membro è attivo; date = minima inizio e massima fine tra i membri.
// - Ordini: sale_order_id + reinvoiced_sale_order_id dei membri; fatture =
//   invoice_ids di quegli ordini (escluse le annullate), importo imponibile.
// - Pianificazione: planning.slot dal 1° del mese della data di generazione
//   (ora di Roma) in poi, ore/8 per risorsa, ruolo e mese. Partire dal 1° del
//   mese (non da oggi) serve a confrontare, nel mese corrente, le giornate
//   pianificate con quelle già spese.
// - Dal 01/12/2026 anche i mesi passati (planning_past + spent_by_resource),
//   per confrontare pianificate e spese mese per mese: planning.json,
//   ts_employee_month.json e ts_task_employee_month.json vanno scaricati dal
//   1° del mese di 11 mesi prima (finestra di 12 mesi, mese corrente incluso;
//   es. generazione 2026-12 → start_datetime / date >= 1° dicembre 2025 00:00
//   Europe/Rome, in UTC "2025-11-30 23:00:00"). I turni prima del mese
//   corrente finiscono solo in planning_past: giornate da fare, pianificazione
//   futura e plan_days non cambiano.
// - Ore mensili e giornate Omaggio/Sospese: account.analytic.line, ore/8.
// - Documenti SAL/Certificato: dal 04/12/2026 cercati su SharePoint a ogni
//   aggiornamento (sharepoint_docs.json, vedi il blocco "Documenti SAL /
//   Certificato da SharePoint" più sotto) e aggiunti a quelli già presenti;
//   senza quel file restano solo quelli ripresi per id gruppo
//   dall'ultima generazione esistente.
//
// File attesi in <raw>: projects.json, analytic.json, projects_so.json,
// sale_orders.json, moves.json, planning.json, milestones.json, tasks.json,
// tags.json, ts_monthly.json, ts_nota.json (vedi fixtures/README.md).
//
// Uso: node scripts/build-portfolio-fixture.mjs <raw> <YYYY-MM-DD>

import { existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const [raw, dataAsOf] = process.argv.slice(2);
if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(dataAsOf || "")) {
  console.error("Uso: node scripts/build-portfolio-fixture.mjs <raw> <YYYY-MM-DD>");
  process.exit(1);
}
const OUT_DIR = join("fixtures", "portfolio-progetti-digiduu");
const load = (f) => JSON.parse(readFileSync(join(raw, f), "utf-8"));
const recs = (f) => load(f).records;

const NO_PL = "Nessun PL assegnato";
const ROLE_LABEL = {
  Developer: "SVILUPPO",
  "Solution Specialist": "APP SPECIALIST",
  "Project Leader": "PL",
  "Business Analyst": "BUSINESS ANALYST",
};
const ASSISTENZA_TAG_ID = 71;
const NON_AGGIORNARE_TAG_ID = 66;

// projects.json è già scaricato con domain company_id = 6
const projects = recs("projects.json");
const order = new Map(projects.map((p, i) => [p.id, i]));
const soLinks = new Map(recs("projects_so.json").map((p) => [p.id, p]));
const analytic = new Map(recs("analytic.json").map((a) => [a.id, a]));
const extraOrders = existsSync(join(raw, "so_extra.json")) ? recs("so_extra.json") : [];
const saleOrders = new Map([...recs("sale_orders.json"), ...extraOrders].map((s) => [s.id, s]));
const moves = new Map([...recs("moves.json"), ...(existsSync(join(raw, "moves_extra.json")) ? recs("moves_extra.json") : [])].map((m) => [m.id, m]));
const slots = recs("planning.json");
const milestones = recs("milestones.json");
const tasks = recs("tasks.json");
const tagNames = new Map(recs("tags.json").map((t) => [t.id, t.name]));
const tsMonthly = load("ts_monthly.json").groups;
const tsNota = load("ts_nota.json").groups;
// Facoltativi (se mancano i campi relativi restano vuoti):
// - project_status.json: project.project [company_id=6, active in
//   (true,false)], campi id, last_update_status (stato di avanzamento Odoo:
//   on_track / at_risk / off_track / on_hold / to_define / done).
// - ts_employee_month.json: aggregate account.analytic.line
//   [project_id.company_id=6, date >= 1° del mese di generazione,
//   project_id != false], groupby [project_id, employee_id, date:month],
//   aggregates [unit_amount:sum] — giornate spese per persona nel mese,
//   da confrontare con la pianificazione della stessa persona.
const optional = (f) => (existsSync(join(raw, f)) ? load(f) : null);
const statusById = new Map((optional("project_status.json")?.records || []).map((p) => [p.id, p.last_update_status || null]));
const tsEmployee = optional("ts_employee_month.json")?.groups || [];

const m2oName = (v) => (v ? v[1] : null);
// Nome persona per Planning e fogli ore: la stessa persona può comparire come
// due dipendenti/risorse (es. "Erika Pettenuzzo" e "Erika Pettenuzzo
// Digiduu", una per azienda). Senza il suffisso " Digiduu" le due righe si
// uniscono in una sola.
const personName = (v) => (v ? v[1].replace(/\s+Digiduu$/i, "").trim() : null);
// Project Leader = "Responsabile progetto" del progetto (user_id), dal
// 01/12/2026. Prima si usava il Project Leader del contatto cliente
// (partner_project_leader_id, campo correlato del cliente), che assegnava
// al PL del cliente anche progetti seguiti da altri (es. le assistenze).
const projectLeader = (p) => m2oName(p.user_id) || NO_PL;
// "2026-11-01 07:00:00" (UTC) -> "2026-11-01" nel fuso di Roma
const romeDate = (utc) => new Date(utc.replace(" ", "T") + "Z").toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
const asciiSort = (arr) => [...arr].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

// Fuori dal Portfolio (dal 01/12/2026, su richiesta): progetti interni di
// Odoo (is_internal_project, es. "Interno NON USARE (SOLO PER FERIE)"),
// progetti con "non usare" nel nome e "Servizio clienti" (id 471).
const EXCLUDED_IDS = new Set([471]);
const inScope = (p) =>
  !p.is_template &&
  p.stage_id?.[1] !== "Non aggiornare" &&
  !p.is_internal_project &&
  !/non usare/i.test(p.name || "") &&
  !EXCLUDED_IDS.has(p.id);

// --- Gruppi per Progetto Padre -------------------------------------------
const buckets = new Map();
for (const p of projects.filter(inScope)) {
  const padre = p.account_id ? analytic.get(p.account_id[0])?.x_studio_progetto_padre : null;
  const key = padre || `__self__${p.id}`;
  if (!buckets.has(key)) buckets.set(key, { padre: padre || null, members: [] });
  buckets.get(key).members.push(p);
}

// Documenti SAL/Certificato dall'ultima generazione precedente
const prevFile = readdirSync(OUT_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f < `${dataAsOf}.json`).sort().pop();
const prevDocs = new Map();
if (prevFile) {
  for (const pl of JSON.parse(readFileSync(join(OUT_DIR, prevFile), "utf-8"))) {
    for (const g of pl.groups) prevDocs.set(g.id, { sal_docs: g.sal_docs || [], cert_docs: g.cert_docs || [] });
  }
}

const sum = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);
const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

// Ordini di vendita di un gruppo: sale_order_id + reinvoiced_sale_order_id dei membri
const soIdsOf = (members) => {
  const soIds = [];
  for (const m of members) {
    const l = soLinks.get(m.id) || m;
    for (const f of ["sale_order_id", "reinvoiced_sale_order_id"]) {
      if (l[f] && !soIds.includes(l[f][0])) soIds.push(l[f][0]);
    }
  }
  return soIds;
};

const bucketList = [...buckets.values()].map(({ padre, members }) => {
  members.sort((a, b) => order.get(a.id) - order.get(b.id));
  return { padre, members, ids: members.map((m) => m.id), soIds: soIdsOf(members) };
});

// --- Assistenza agganciata (dal 04/12/2026) -------------------------------
// Un progetto di Assistenza (nome con "Assistenza") nello stesso gruppo di
// altri progetti (stesso Progetto Padre, es. "Penta - Assistenza" sotto
// "Penta - Affiancamento alla crescita") resta nella scheda, ma le sue ore,
// i suoi turni di Planning e le sue "Ore previste" non contano nel progetto,
// e nemmeno le righe di fattura "Canone / Assistenza" degli ordini del gruppo
// (invoice_lines.json, facoltativo: account.move.line [sale_line_ids.order_id
// in <tutti gli ordini del portfolio>, parent_state != cancel,
// price_subtotal != 0, product_id.name ilike "canone" | "assistenza"], campi
// id, move_id, product_id, price_subtotal). Si seguono nel Report Assistenza.
// Dal 04/12/2026 i canoni sono esclusi dai ricavi di OGNI scheda di progetto
// (anche senza progetto di Assistenza agganciato, es. IMA, AMG, Service43) e
// restano solo nelle schede di sola assistenza.
const isAssistenza = (p) => /assistenza/i.test(p.name || "");
const assProj = new Set();
for (const b of bucketList) {
  b.mixed = b.members.some(isAssistenza) && b.members.some((m) => !isAssistenza(m));
  if (b.mixed) for (const m of b.members) if (isAssistenza(m)) assProj.add(m.id);
}
const assDays = bucketList.map(() => 0);
// Dettaglio per mese e per persona: serve al pulsante "Includi ore di
// assistenza" della pagina, che le rimette nei totali.
const assMonthly = bucketList.map(() => ({}));
const assByRes = bucketList.map(() => ({}));
const CANONE = /canone|assistenza/i;
const canoneByMove = new Map();
for (const l of optional("invoice_lines.json")?.records || []) {
  if (!CANONE.test(l.product_id?.[1] || "") || !l.move_id) continue;
  canoneByMove.set(l.move_id[0], (canoneByMove.get(l.move_id[0]) || 0) + (l.price_subtotal || 0));
}

// --- Dettaglio ricavi per voce d'ordine (dal 04/12/2026, facoltativo) ------
// Per il pulsante "Esplodi dettaglio ricavi": per ogni riga degli ordini della
// scheda, fatturato (confermato / in bozza) e ore a foglio ore registrate su
// quella riga (account.analytic.line.so_line), quindi il ricavo medio/gg.
// File (tutti sugli ordini del portfolio):
// - so_line_detail.json: sale.order.line [order_id in ordini, display_type = false],
//   campi order_id, name, price_subtotal, untaxed_amount_invoiced, product_uom_qty, is_downpayment
// - so_invoice_lines.json: account.move.line [sale_line_ids.order_id in ordini,
//   parent_state in (posted, draft), display_type = product], campi
//   sale_line_ids, price_subtotal, parent_state, date, move_name, move_type
// - ts_so_line_month.json: aggregate account.analytic.line [so_line.order_id in
//   ordini, project_id != false] per so_line, date:month, somma unit_amount
const soLineRecs = optional("so_line_detail.json")?.records || null;
const soLinesByOrder = new Map();
if (soLineRecs) {
  const invBySoLine = new Map();
  for (const l of optional("so_invoice_lines.json")?.records || []) {
    const sign = l.move_type === "out_refund" ? -1 : 1;
    for (const id of l.sale_line_ids || []) {
      const list = invBySoLine.get(id) || [];
      list.push({ number: l.move_name || null, date: l.date || null, state: l.parent_state, amount: round(sign * (l.price_subtotal || 0), 2) });
      invBySoLine.set(id, list);
    }
  }
  const hoursBySoLine = new Map();
  for (const g of optional("ts_so_line_month.json")?.groups || []) {
    if (!g.so_line) continue;
    hoursBySoLine.set(g.so_line[0], (hoursBySoLine.get(g.so_line[0]) || 0) + (g["unit_amount:sum"] || 0));
  }
  for (const l of [...soLineRecs].sort((a, b) => a.id - b.id)) {
    const inv = (invBySoLine.get(l.id) || []).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
    const posted = inv.filter((i) => i.state === "posted");
    const hours = hoursBySoLine.get(l.id) || 0;
    const row = {
      _id: l.id,
      order: l.order_id?.[1] || null,
      name: (l.name || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).join(" · ").slice(0, 160),
      ordered: round(l.price_subtotal || 0, 2),
      invoiced: round(sum(posted, (i) => i.amount), 2),
      draft: round(sum(inv.filter((i) => i.state === "draft"), (i) => i.amount), 2),
      days: round(hours / 8, 4),
      canone: CANONE.test(l.name || ""),
      invoices: inv.map(({ number, date, state, amount }) => ({ number, date, state, amount })),
    };
    if (!row.ordered && !row.invoiced && !row.draft && !row.days) continue;
    const key = l.order_id?.[0];
    if (!soLinesByOrder.has(key)) soLinesByOrder.set(key, []);
    soLinesByOrder.get(key).push(row);
  }
}
// Dettaglio ricavi per ordine e voce, dal punto di vista del PROGETTO (dal
// 10/12/2026): un progetto (es. Arky, Brombal) può comprendere più ordini di
// vendita, collegati attraverso la voce d'ordine dei suoi lavori. Per ogni
// scheda: tutti gli ordini delle voci dei suoi lavori (e delle voci su cui ha
// ore), con baseline, fatture per voce e ore spese dal progetto su ciascuna
// voce, confrontate con quelle spese da altri progetti sulla stessa voce.
// ts_so_line_project.json (facoltativo): aggregate account.analytic.line
// [so_line.order_id in <ordini del portfolio>, project_id != false] per
// so_line, project_id, date:month, somma unit_amount.
const lineProjRaw = optional("ts_so_line_project.json")?.groups || null;
const lineOrderAll = new Map((soLineRecs || []).map((l) => [l.id, l.order_id?.[0]]));
const hoursByLineProject = new Map(); // line -> project -> { h, m: { YYYY-MM: h } }
for (const g of lineProjRaw || []) {
  const line = g.so_line?.[0];
  const pid = g.project_id?.[0];
  if (!line || !pid) continue;
  const byP = hoursByLineProject.get(line) || new Map();
  const e = byP.get(pid) || { h: 0, m: {} };
  const h = g["unit_amount:sum"] || 0;
  const month = (g["date:month"]?.[0] || "").slice(0, 7);
  e.h += h;
  if (month) e.m[month] = (e.m[month] || 0) + h;
  byP.set(pid, e);
  hoursByLineProject.set(line, byP);
}
const stripRow = ({ _id, ...r }) => r;
const soDetailFor = (ids, soIds, ownSoIds) => {
  if (!soLineRecs) return null;
  if (!lineProjRaw) return ownSoIds.flatMap((id) => (soLinesByOrder.get(id) || []).map(stripRow));
  const idSet = new Set(ids);
  const orders = [...soIds];
  const add = (o) => {
    if (o && !orders.includes(o)) orders.push(o);
  };
  for (const t of tasksSaleLine?.records || []) if (idSet.has(t.project_id?.[0]) && t.sale_line_id) add(lineOrderAll.get(t.sale_line_id[0]));
  for (const [line, byP] of hoursByLineProject) for (const pid of byP.keys()) if (idSet.has(pid)) add(lineOrderAll.get(line));
  const toDays = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, round(v / 8, 4)]));
  const lines = [];
  for (const o of orders) {
    for (const r of soLinesByOrder.get(o) || []) {
      let here = 0;
      let all = 0;
      const hereM = {};
      const allM = {};
      for (const [pid, e] of hoursByLineProject.get(r._id) || []) {
        all += e.h;
        for (const [k, v] of Object.entries(e.m)) allM[k] = (allM[k] || 0) + v;
        if (idSet.has(pid)) {
          here += e.h;
          for (const [k, v] of Object.entries(e.m)) hereM[k] = (hereM[k] || 0) + v;
        }
      }
      const { days, ...rest } = stripRow(r);
      lines.push({ ...rest, days_here: round(here / 8, 4), days_other: round((all - here) / 8, 4), here_m: toDays(hereM), all_m: toDays(allM) });
    }
  }
  // Valori "estesi" della scheda (dal 10/12/2026, solo pagina nuova): la
  // scheda di un progetto mostra TUTTE le fatture degli ordini collegati
  // (proprio ordine + ordini delle voci d'ordine dei suoi lavori), parte
  // non-canone per intero anche se l'ordine è condiviso con altre schede; la
  // baseline di tutti quegli ordini; le giornate degli altri progetti sulle
  // voci non-canone di quegli ordini (per un ricavo medio coerente). La
  // pagina toglie i doppi nei KPI in alto (stessa fattura / giornata / ordine
  // in più schede visibili). Le colonne della scheda restano quelle di prima.
  const seenMv = new Set();
  const extInvoices = [];
  for (const o of orders) {
    for (const id of saleOrders.get(o)?.invoice_ids || []) {
      const m = moves.get(id);
      if (!m || m.state === "cancel" || seenMv.has(id)) continue;
      seenMv.add(id);
      const can = Math.min(canoneByMove.get(id) || 0, m.amount_untaxed || 0);
      const proj = round((m.amount_untaxed || 0) - can, 2);
      if (!proj && can) continue; // solo canone: resta alle schede di assistenza
      const is_credit_note = m.move_type === "out_refund";
      const due = m.invoice_date_due || null;
      extInvoices.push({
        id,
        order: saleOrders.get(o)?.name || null,
        date: m.invoice_date || null,
        due_date: due,
        state: m.state,
        amount: m.amount_untaxed,
        number: m.state === "posted" ? m.name : null,
        payment_state: m.payment_state,
        is_credit_note,
        is_overdue: m.state === "posted" && !is_credit_note && ["not_paid", "partial"].includes(m.payment_state) && !!due && due < dataAsOf,
        ...(Math.abs(proj - (m.amount_untaxed || 0)) > 0.005 ? { share: proj } : {}),
      });
    }
  }
  extInvoices.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const otherDays = {}; // progetto -> YYYY-MM -> giornate
  for (const o of orders) {
    for (const r of soLinesByOrder.get(o) || []) {
      if (r.canone) continue;
      for (const [pid, e] of hoursByLineProject.get(r._id) || []) {
        if (idSet.has(pid) || assProj.has(pid)) continue;
        const gi = projGroup.get(pid);
        if (gi != null && isAssGroup(bucketList[gi])) continue;
        const byM = (otherDays[pid] = otherDays[pid] || {});
        for (const [k, v] of Object.entries(e.m)) byM[k] = round((byM[k] || 0) + v / 8, 4);
      }
    }
  }
  const liveOrders = orders.filter((o) => soProp.get(o)?.state !== "cancel");
  const ext = {
    invoices: extInvoices,
    other_days: otherDays,
    prop_price: round(sum(liveOrders, (o) => soProp.get(o)?.x_studio_prezzo_indicato_in_proposta || 0), 2),
    prop_days: round(sum(liveOrders, (o) => soProp.get(o)?.x_studio_quantit_totale_giornate || 0)),
  };
  return {
    ext,
    orders: orders.map((o) => {
      const p = soProp.get(o);
      return {
        id: o,
        live: p?.state !== "cancel",
        name: p?.name || saleOrders.get(o)?.name || String(o),
        baseline: p?.x_studio_prezzo_indicato_in_proposta || 0,
        baseline_days: p?.x_studio_quantit_totale_giornate || 0,
        amount: p?.amount_untaxed ?? saleOrders.get(o)?.amount_untaxed ?? 0,
        // ordine i cui valori (baseline, fatture) contano nei totali di questa scheda
        counted: ownSoIds.includes(o),
      };
    }),
    lines,
  };
};

// --- Logica "per ordine di vendita" (attiva se ci sono i file facoltativi) ---
// - Baseline: x_studio_prezzo_indicato_in_proposta ("Prezzo indicato in
//   proposta") e x_studio_quantit_totale_giornate ("Quantità totale
//   giornate") degli ordini del gruppo, ognuno contato una volta.
// - Ricavi actual / in bozza: fatture (confermate / bozza) degli stessi ordini.
// - Giornate spese: ore a foglio ore attribuite all'ordine indicato nella voce
//   ordine di vendita del task (task.sale_line_id). Se l'ordine appartiene a
//   più gruppi vince quello del progetto dell'ora; ore senza task, task senza
//   voce d'ordine o ordini fuori portfolio restano al gruppo del progetto.
// File: so_proposta.json (sale.order id in <ordini del portfolio>, campi id,
// name, x_studio_prezzo_indicato_in_proposta, x_studio_quantit_totale_giornate,
// amount_untaxed, state); tasks_sale_line.json (project.task
// [project_id.company_id=6, sale_line_id != false, active in (true,false)],
// campi id, project_id, sale_line_id); sale_lines.json (sale.order.line id in
// <sale_line_id dei task>, campi id, order_id); ts_task_month.json (aggregate
// account.analytic.line [project_id.company_id=6, project_id != false],
// groupby [project_id, task_id, date:month]); ts_task_employee_month.json
// (stesso, date >= 1° del mese, groupby [project_id, task_id, employee_id,
// date:month]).
const soProposta = optional("so_proposta.json");
const tasksSaleLine = optional("tasks_sale_line.json");
const saleLinesRaw = optional("sale_lines.json");
const tsTaskMonth = optional("ts_task_month.json")?.groups;
const tsTaskEmployee = optional("ts_task_employee_month.json")?.groups || [];
// ts_task_employee_draft.json (facoltativo, dal 15/12/2026): stessa query di
// ts_task_employee_month.json ma con date >= 1° del mese di generazione e
// validated = false (ore non ancora convalidate). Per persona, giornate del
// mese corrente in bozza: bollino rosso/verde nella tabella di pianificazione.
const tsTaskEmployeeDraft = optional("ts_task_employee_draft.json")?.groups || null;
const BY_ORDER = !!(soProposta && tasksSaleLine && saleLinesRaw && tsTaskMonth);
const soProp = new Map([...(soProposta?.records || []), ...extraOrders].map((s) => [s.id, s]));
// sale_lines_planning.json (facoltativo): voci d'ordine usate solo nei turni
// di Planning (planning.slot.sale_line_id), stesso formato di sale_lines.json.
const lineOrder = new Map(
  [...(saleLinesRaw?.records || []), ...(optional("sale_lines_planning.json")?.records || [])].map((l) => [l.id, l.order_id?.[0]])
);
const taskOrder = new Map((tasksSaleLine?.records || []).map((t) => [t.id, lineOrder.get(t.sale_line_id?.[0])]));
const projGroup = new Map();
bucketList.forEach((b, i) => {
  for (const id of b.ids) projGroup.set(id, i);
});
// Ordini "orfani": non collegati a nessun progetto in Odoo (es. un secondo
// ordine dello stesso cliente gestito nel progetto del primo) ma usati nella
// voce d'ordine di task o turni di Planning di un progetto del portfolio:
// entrano nel gruppo di quel progetto. Dati in so_extra.json (sale.order,
// stessi campi di sale_orders.json + i due campi della proposta) e
// moves_extra.json (account.move [line_ids.sale_line_ids.order_id in <ordini>],
// stessi campi di moves.json).
if (BY_ORDER) {
  const linked = new Set(bucketList.flatMap((b) => b.soIds));
  const uses = [
    ...(tasksSaleLine?.records || []).map((t) => [t.project_id?.[0], t.sale_line_id?.[0]]),
    ...slots.map((s) => [s.project_id?.[0], s.sale_line_id?.[0]]),
  ];
  for (const [pid, line] of uses) {
    const so = line ? lineOrder.get(line) : undefined;
    const i = projGroup.get(pid);
    if (!so || linked.has(so) || i == null || !saleOrders.has(so)) continue;
    bucketList[i].soIds.push(so);
    linked.add(so);
  }
}
const orderGroups = new Map();
bucketList.forEach((b, i) => {
  for (const so of b.soIds) orderGroups.set(so, [...(orderGroups.get(so) || []), i]);
});
// Gruppo a cui va un'ora o un turno: quello dell'ordine di vendita indicato
// (voce d'ordine del task, o del turno di Planning); se manca, il progetto.
// Ordine condiviso da più schede di progetto (es. Brombal DD10013: la vecchia
// "Affiancamento Digital" e, dal 01/12/2026, "Affiancamento alla crescita"):
// un'ora, un turno o una fattura a importo fisso che non appartiene già a una
// di quelle schede va alla scheda di progetto in corso a quella data (l'ultima
// iniziata entro la data; prima di tutte, la più vecchia).
const groupStart = bucketList.map((b) => b.members.map((m) => m.date_start).filter(Boolean).sort()[0] || "0000-00-00");
const pickByDate = (list, date) => {
  const proj = list.filter((i) => !bucketList[i].members.every(isAssistenza));
  const cand = (proj.length ? proj : list).slice().sort((a, b) => groupStart[a].localeCompare(groupStart[b]));
  let pick = cand[0];
  if (date) for (const i of cand) if (groupStart[i] <= date) pick = i;
  return pick;
};
const targetGroup = (projectId, taskId, date) => targetGroupBySo(projectId, taskId ? taskOrder.get(taskId) : undefined, date);
const targetGroupBySo = (projectId, so, date) => {
  const own = projGroup.get(projectId);
  const owners = so ? orderGroups.get(so) : undefined;
  if (owners?.length) return owners.includes(own) ? own : owners.length === 1 ? owners[0] : pickByDate(owners, date);
  return own;
};
// Turni di Planning per gruppo: con BY_ORDER seguono la voce d'ordine del
// turno (planning.slot.sale_line_id, da scaricare in planning.json).
const slotsByGroup = bucketList.map(() => []);
for (const s of slots) {
  const pid = s.project_id?.[0];
  if (assProj.has(pid)) continue;
  const i = BY_ORDER ? targetGroupBySo(pid, s.sale_line_id ? lineOrder.get(s.sale_line_id[0]) : undefined, s.start_datetime ? new Date(Date.parse(s.start_datetime.replace(" ", "T") + "Z") + 2 * 3600e3).toISOString().slice(0, 10) : null) : projGroup.get(pid);
  if (i != null) slotsByGroup[i].push(s);
}
// piano_consuntivi.json (facoltativo): x_piano_fatturazione_d
// [x_studio_kanban_state = "Consuntivi", x_studio_company_id = 6], campi id,
// x_name, x_studio_date, x_studio_value, x_studio_kanban_state,
// x_studio_many2one_field_WPfGn (ordine). Previsioni di fattura a consuntivo
// non ancora fatturate: entrano nei Ricavi forecast del gruppo dell'ordine
// e vengono segnalate in pagina (asterisco giallo).
const consuntiviBySo = new Map();
for (const r of optional("piano_consuntivi.json")?.records || []) {
  const so = r.x_studio_many2one_field_WPfGn?.[0];
  if (!so || r.x_studio_kanban_state !== "Consuntivi") continue;
  consuntiviBySo.set(so, [...(consuntiviBySo.get(so) || []), { date: r.x_studio_date || null, name: r.x_name || "", amount: r.x_studio_value || 0 }]);
}

const curMonth = dataAsOf.slice(0, 7);
const planToDo = (plan, monthlyDays) => {
  let planned = 0;
  let future = 0;
  for (const r of plan.by_resource) {
    for (const [m, d] of Object.entries(r.days)) {
      if (m === curMonth) planned += d;
      else if (m > curMonth) future += d;
    }
  }
  return round(Math.max(0, planned - (monthlyDays[curMonth] || 0)) + future);
};
const orderMonthly = bucketList.map(() => ({}));
const orderSpentByRes = bucketList.map(() => ({}));
let movedHours = 0;
if (BY_ORDER) {
  for (const r of tsTaskMonth) {
    const pid = r.project_id?.[0];
    if (assProj.has(pid)) {
      const j = projGroup.get(pid);
      if (j != null) {
        assDays[j] += r["unit_amount:sum"] / 8;
        const month = r["date:month"][0].slice(0, 7);
        assMonthly[j][month] = round((assMonthly[j][month] || 0) + r["unit_amount:sum"] / 8);
      }
      continue;
    }
    const i = targetGroup(pid, r.task_id?.[0], r["date:month"][0]);
    if (i == null) continue;
    if (i !== projGroup.get(pid)) movedHours += r["unit_amount:sum"];
    const month = r["date:month"][0].slice(0, 7);
    orderMonthly[i][month] = (orderMonthly[i][month] || 0) + r["unit_amount:sum"] / 8;
  }
  for (const r of tsTaskEmployee) {
    if (assProj.has(r.project_id?.[0])) {
      const j = projGroup.get(r.project_id[0]);
      if (j != null && r.employee_id) {
        const month = r["date:month"][0].slice(0, 7);
        const res = (assByRes[j][personName(r.employee_id)] ||= {});
        res[month] = round((res[month] || 0) + r["unit_amount:sum"] / 8);
      }
      continue;
    }
    const i = targetGroup(r.project_id?.[0], r.task_id?.[0], r["date:month"][0]);
    const month = r["date:month"][0].slice(0, 7);
    if (i == null || !r.employee_id) continue;
    const res = (orderSpentByRes[i][personName(r.employee_id)] ||= {});
    res[month] = round((res[month] || 0) + r["unit_amount:sum"] / 8);
  }
}
// Giornate in bozza del mese corrente per persona, nello stesso gruppo delle
// giornate spese (stessa regola per ordine di vendita)
const draftByRes = bucketList.map(() => (tsTaskEmployeeDraft ? {} : null));
for (const r of tsTaskEmployeeDraft || []) {
  const pid = r.project_id?.[0];
  if (assProj.has(pid) || !r.employee_id) continue;
  if (r["date:month"][0].slice(0, 7) !== dataAsOf.slice(0, 7)) continue;
  const i = BY_ORDER ? targetGroup(pid, r.task_id?.[0], r["date:month"][0]) : projGroup.get(pid);
  if (i == null) continue;
  const name = personName(r.employee_id);
  draftByRes[i][name] = round((draftByRes[i][name] || 0) + r["unit_amount:sum"] / 8);
}

// Ordine collegato a più schede (es. Brombal DD10013 su "Affiancamento" e
// "Assistenza", GMA DD10118 anche su una scheda archiviata): valori economici
// (fatture, baseline, consuntivi) in UNA sola scheda, la "proprietaria":
// prima una scheda di progetto attiva, poi di progetto, poi attiva. Le righe
// di canone vanno invece alla scheda di sola assistenza, se c'è.
const isAssGroup = (b) => b.members.every(isAssistenza);
const soOwner = new Map();
const soAssOwner = new Map();
for (const [so, list] of orderGroups) {
  if (list.length < 2) continue;
  const pick = (fn) => list.find((i) => fn(bucketList[i]));
  const proj = (b) => !isAssGroup(b);
  const act = (b) => b.members.some((m) => m.active);
  soOwner.set(so, pick((b) => proj(b) && act(b)) ?? pick(proj) ?? pick(act) ?? list[0]);
  const a = pick((b) => isAssGroup(b) && act(b)) ?? pick(isAssGroup);
  if (a != null) soAssOwner.set(so, a);
}
const ownsSo = (bi, so) => !soOwner.has(so) || soOwner.get(so) === bi;
// Ordine condiviso da più schede di PROGETTO (es. Brombal DD10013 su
// "Affiancamento Digital" e, dal 12/2026, "Affiancamento alla crescita"):
// la parte non-canone di ogni fattura si divide tra quelle schede in
// proporzione alle ore che la fattura ha fatturato da ciascuna
// (account.analytic.line.timesheet_invoice_id). Le fatture senza ore
// collegate (importi fissi) restano alla scheda proprietaria.
// ts_invoice.json (facoltativo): aggregate account.analytic.line
// [timesheet_invoice_id != false, so_line.order_id in <ordini del portfolio>]
// per timesheet_invoice_id, project_id, somma unit_amount.
const tsHoursByMove = new Map(); // move id -> Map(group index -> ore)
for (const g of optional("ts_invoice.json")?.groups || []) {
  const mv = g.timesheet_invoice_id?.[0];
  const gi = projGroup.get(g.project_id?.[0]);
  if (!mv || gi == null || assProj.has(g.project_id?.[0])) continue;
  const byG = tsHoursByMove.get(mv) || new Map();
  byG.set(gi, (byG.get(gi) || 0) + (g["unit_amount:sum"] || 0));
  tsHoursByMove.set(mv, byG);
}
const projShareOf = (bi, so, moveId) => {
  const list = (orderGroups.get(so) || []).filter((i) => !isAssGroup(bucketList[i]));
  if (list.length < 2) return ownsSo(bi, so) ? 1 : 0;
  const byG = tsHoursByMove.get(moveId);
  const tot = byG ? list.reduce((a, i) => a + (byG.get(i) || 0), 0) : 0;
  if (!tot) return pickByDate(list, moves.get(moveId)?.invoice_date || null) === bi ? 1 : 0;
  return (byG.get(bi) || 0) / tot;
};

const groups = [];
for (const [bi, { padre, members, ids, soIds }] of bucketList.entries()) {
  const assGroup = isAssGroup(bucketList[bi]);
  const canon = (padre && members.find((m) => m.name === padre)) || members[0];
  const idSet = new Set(ids);

  // Baseline una sola volta per ordine di vendita
  const seenSo = new Set();
  const base = [];
  const excluded = [];
  for (const m of members) {
    const so = m.reinvoiced_sale_order_id?.[0];
    if (so && seenSo.has(so)) excluded.push(m);
    else {
      base.push(m);
      if (so) seenSo.add(so);
    }
  }

  // Ordini e fatture
  const sale_orders = soIds.map((id) => {
    const s = saleOrders.get(id);
    return { id, name: s?.name ?? null, date_start: s?.date_order ? s.date_order.slice(0, 10) : null, date_end: s?.x_studio_data_fine_progetto || null };
  });
  // Quota di ogni fattura che conta nei ricavi di questa scheda, e canoni
  // esclusi (solo la scheda proprietaria li segnala, per non duplicarli).
  const shareOf = new Map();
  const canoneOut = new Map();
  for (const so of soIds) {
    for (const id of saleOrders.get(so)?.invoice_ids || []) {
      const m = moves.get(id);
      if (!m || shareOf.has(id)) continue;
      const can = Math.min(canoneByMove.get(id) || 0, m.amount_untaxed || 0);
      const proj = (m.amount_untaxed || 0) - can;
      const owner = ownsSo(bi, so);
      const canHere = assGroup && (!soAssOwner.has(so) || soAssOwner.get(so) === bi);
      const projPart = assGroup ? (owner ? proj : 0) : proj * projShareOf(bi, so, id);
      const share = projPart + (canHere ? can : 0);
      // Elencata solo nella scheda a cui spetta (o, con quota zero, in quella che
      // ne segnala il canone escluso)
      if (!share && !(owner && !assGroup && can)) continue;
      shareOf.set(id, round(share, 2));
      if (owner && !assGroup && can) canoneOut.set(id, round(can, 2));
    }
  }
  const invoices = [...shareOf.keys()]
    .map((id) => moves.get(id))
    .filter((m) => m && m.state !== "cancel")
    .map((m) => {
      const is_credit_note = m.move_type === "out_refund";
      const due = m.invoice_date_due || null;
      return {
        _id: m.id,
        date: m.invoice_date || null,
        due_date: due,
        state: m.state,
        amount: m.amount_untaxed,
        number: m.state === "posted" ? m.name : null,
        payment_state: m.payment_state,
        is_credit_note,
        is_overdue: m.state === "posted" && !is_credit_note && ["not_paid", "partial"].includes(m.payment_state) && !!due && due < dataAsOf,
        // Quota che conta nei ricavi di questa scheda (solo se diversa
        // dall'imponibile: canoni esclusi, ordine condiviso) e canone escluso
        // segnalato da questa scheda: servono al filtro anno della pagina.
        ...(Math.abs((shareOf.get(m.id) ?? m.amount_untaxed) - m.amount_untaxed) > 0.005 ? { share: shareOf.get(m.id) } : {}),
        ...(canoneOut.get(m.id) ? { canone_out: canoneOut.get(m.id) } : {}),
      };
    })
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const signed = (i) => (i.is_credit_note ? -i.amount : i.amount);
  const posted = invoices.filter((i) => i.state === "posted");
  const overdue = invoices.filter((i) => i.is_overdue);
  // Incassato: fatture pagate/in pagamento meno le note di credito, ma una
  // nota di credito che storna una fattura "reversed" si compensa con essa
  // (nessuna delle due conta).
  const sumAmt = (arr) => sum(arr, (i) => i.amount);
  const paidInv = sumAmt(posted.filter((i) => !i.is_credit_note && ["paid", "in_payment"].includes(i.payment_state)));
  const reversedInv = sumAmt(posted.filter((i) => !i.is_credit_note && i.payment_state === "reversed"));
  const creditNotes = sumAmt(posted.filter((i) => i.is_credit_note));

  // Pianificazione dal 1° del mese corrente (date Odoo in UTC → giorno di Roma)
  const future = slotsByGroup[bi]
    .filter((s) => s.start_datetime)
    .map((s) => ({ ...s, start_datetime: romeDate(s.start_datetime) }))
    .filter((s) => s.start_datetime.slice(0, 7) >= dataAsOf.slice(0, 7));
  const byRes = new Map();
  for (const s of future) {
    const resource = personName(s.resource_id) || "Non assegnato";
    const role = ROLE_LABEL[m2oName(s.role_id)] || (m2oName(s.role_id) || "").toUpperCase() || null;
    // Una riga per persona: se è pianificata con più ruoli sullo stesso
    // progetto (es. Business Analyst e App Specialist) i ruoli si uniscono
    // nell'etichetta ("BUSINESS ANALYST / APP SPECIALIST").
    if (!byRes.has(resource)) byRes.set(resource, { resource, role, days: {}, total: 0 });
    const r = byRes.get(resource);
    if (role && r.role !== role && !(r.role || "").split(" / ").includes(role)) r.role = r.role ? `${r.role} / ${role}` : role;
    const month = s.start_datetime.slice(0, 7);
    const days = (s.allocated_hours || 0) / 8;
    r.days[month] = round((r.days[month] || 0) + days);
    r.total = round(r.total + days);
  }
  const by_resource = [...byRes.values()];
  const planning_future = {
    months: asciiSort([...new Set(future.map((s) => s.start_datetime.slice(0, 7)))]),
    by_resource,
    total_days: round(sum(by_resource, (r) => r.total)),
    slot_count: future.length,
  };
  // Turni dei mesi passati (solo per il confronto pianificate / spese)
  const past = slotsByGroup[bi]
    .filter((s) => s.start_datetime)
    .map((s) => ({ ...s, month: romeDate(s.start_datetime).slice(0, 7) }))
    .filter((s) => s.month < dataAsOf.slice(0, 7));
  const pastByRes = new Map();
  for (const s of past) {
    const resource = personName(s.resource_id) || "Non assegnato";
    const role = ROLE_LABEL[m2oName(s.role_id)] || (m2oName(s.role_id) || "").toUpperCase() || null;
    if (!pastByRes.has(resource)) pastByRes.set(resource, { resource, role: role || "", days: {}, total: 0 });
    const r = pastByRes.get(resource);
    const days = (s.allocated_hours || 0) / 8;
    r.days[s.month] = round((r.days[s.month] || 0) + days);
    r.total = round(r.total + days);
  }
  const planning_past = { months: asciiSort([...new Set(past.map((s) => s.month))]), by_resource: [...pastByRes.values()] };

  // Milestone, fasi dei lavori, ore
  const ms = milestones
    .filter((x) => idSet.has(x.project_id?.[0]))
    .sort((a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999") || a.sequence - b.sequence || a.id - b.id)
    .map((x) => ({ name: x.name, deadline: x.deadline || null, is_reached: !!x.is_reached, reached_date: x.reached_date || null, source: x.project_id[1] }));
  const stageCount = new Map();
  for (const t of tasks) {
    if (!idSet.has(t.project_id?.[0]) || !t.stage_id) continue;
    const [sid, sname] = t.stage_id;
    const cur = stageCount.get(sname) || { sid, count: 0 };
    cur.sid = Math.min(cur.sid, sid);
    cur.count++;
    stageCount.set(sname, cur);
  }
  const task_stages = [...stageCount.entries()].sort((a, b) => a[1].sid - b[1].sid).map(([stage, v]) => ({ stage, count: v.count }));
  let monthlyDays = {};
  for (const r of tsMonthly) {
    if (!idSet.has(r.project_id?.[0])) continue;
    const month = r["date:month"][0].slice(0, 7);
    monthlyDays[month] = (monthlyDays[month] || 0) + r["unit_amount:sum"] / 8;
  }
  if (BY_ORDER) monthlyDays = orderMonthly[bi];
  // Giornate spese per persona dal mese corrente (nome dipendente = nome
  // risorsa del Planning, così le righe si affiancano)
  let spentByResource = {};
  if (BY_ORDER) spentByResource = orderSpentByRes[bi];
  else for (const r of tsEmployee) {
    if (!idSet.has(r.project_id?.[0]) || !r.employee_id) continue;
    const month = r["date:month"][0].slice(0, 7);
    const name = personName(r.employee_id);
    spentByResource[name] = spentByResource[name] || {};
    spentByResource[name][month] = round((spentByResource[name][month] || 0) + r["unit_amount:sum"] / 8);
  }
  const notaDays = (kind) => sum(tsNota.filter((r) => idSet.has(r.project_id?.[0]) && r.x_studio_nota === kind), (r) => r["unit_amount:sum"]) / 8;

  const starts = members.map((m) => m.date_start).filter(Boolean).sort();
  const ends = members.map((m) => m.date).filter(Boolean).sort();
  const docs = prevDocs.get(canon.id) || { sal_docs: [], cert_docs: [] };

  // Valori economici: per ordine di vendita (BY_ORDER) o, come prima, dai
  // campi pf_* dei progetti
  const ownSoIds = soIds.filter((so) => ownsSo(bi, so));
  const liveSo = ownSoIds.map((id) => soProp.get(id)).filter((s) => s && s.state !== "cancel");
  const invoicedTotal = round(sum(posted, signed), 2);
  const draftTotal = round(sum(invoices.filter((i) => i.state === "draft"), signed), 2);
  const consuntivi = BY_ORDER
    ? ownSoIds
        .flatMap((id) => (consuntiviBySo.get(id) || []).map((c) => ({ ...c, order: soProp.get(id)?.name || saleOrders.get(id)?.name || null })))
        .sort((a, b) => (a.date || "").localeCompare(b.date || ""))
    : [];
  const consuntiviTotal = round(sum(consuntivi, (c) => c.amount), 2);
  // Ricavi della scheda = quote delle fatture che le spettano; canoni esclusi
  const sgn = (i) => (i.is_credit_note ? -1 : 1);
  const shareSigned = (i) => (shareOf.get(i._id) || 0) * sgn(i);
  const assSigned = (i) => (canoneOut.get(i._id) || 0) * sgn(i);
  const drafts = invoices.filter((i) => i.state === "draft");
  const shareRev = round(sum(posted, shareSigned), 2);
  const shareDraft = round(sum(drafts, shareSigned), 2);
  const assRev = round(sum(posted, assSigned), 2);
  const assDraft = round(sum(drafts, assSigned), 2);
  const projMembers = members.filter((m) => !assProj.has(m.id));
  const eco = BY_ORDER
    ? {
        // Giornate ordinate: "Quantità totale giornate" degli ordini; se è vuota
        // su tutti gli ordini del gruppo, le "Ore previste" dei progetti
        // (allocated_hours) / 8 (dal 01/12/2026, es. IMA DD10353: 480 h = 60 gg);
        // sotto le 8 ore (es. 1 h segnaposto) restano 0.
        prop_days: round(sum(liveSo, (s) => s.x_studio_quantit_totale_giornate) || (sum(projMembers, (m) => m.allocated_hours) >= 8 ? sum(projMembers, (m) => m.allocated_hours) / 8 : 0)),
        prop_price: round(sum(liveSo, (s) => s.x_studio_prezzo_indicato_in_proposta), 2),
        act_days: round(sum(Object.values(monthlyDays), (d) => d)),
        act_rev: shareRev,
        draft_rev: shareDraft,
        // Forecast = fatture confermate + bozze + previsioni a consuntivo
        fc_rev: round(shareRev + shareDraft + consuntiviTotal, 2),
        baseline_excluded: [],
        // ordini senza "Prezzo indicato in proposta" (baseline a zero per quell'ordine)
        baseline_missing: liveSo.filter((s) => !s.x_studio_prezzo_indicato_in_proposta).map((s) => s.name),
      }
    : {
        prop_days: round(sum(base, (m) => m.pf_proposal_days)),
        prop_price: round(sum(base, (m) => m.pf_proposal_price), 2),
        act_days: round(sum(members, (m) => m.pf_actual_days)),
        act_rev: round(sum(members, (m) => m.pf_actual_revenue), 2),
        draft_rev: round(sum(members, (m) => m.pf_draft_revenue), 2),
        fc_rev: round(sum(members, (m) => m.pf_forecast_revenue), 2),
        baseline_excluded: excluded.map((m) => m.name),
        baseline_missing: [],
      };

  groups.push({
    pl_name: projectLeader(canon),
    group: {
      id: canon.id,
      ids,
      name: padre || canon.name,
      partner: m2oName(canon.partner_id),
      active: members.some((m) => m.active),
      stage: m2oName(canon.stage_id),
      update_status: statusById.get(canon.id) ?? null,
      spent_by_resource: spentByResource,
      spent_draft_by_resource: draftByRes[bi],
      date_start: starts[0] || null,
      date_end: ends[ends.length - 1] || null,
      chiusura: canon.x_studio_data_chiusura_progetto || null,
      prop_days: eco.prop_days,
      prop_price: eco.prop_price,
      act_days: eco.act_days,
      act_rev: eco.act_rev,
      draft_rev: eco.draft_rev,
      // Giornate pianificate = ancora da fare: nel mese corrente le pianificate
      // meno quelle già spese (mai sotto zero), più tutti i mesi futuri.
      // Giornate forecast = spese + queste.
      plan_days: BY_ORDER ? planToDo(planning_future, monthlyDays) : round(sum(members, (m) => m.pf_planned_days)),
      fc_rev: eco.fc_rev,
      days_to_plan: round(sum(members, (m) => m.pf_days_to_plan)),
      members: members.map((m) => m.name),
      member_count: members.length,
      baseline_excluded: eco.baseline_excluded,
      baseline_missing: eco.baseline_missing,
      fc_consuntivi: consuntiviTotal,
      fc_consuntivi_lines: consuntivi,
      sale_orders,
      invoices: invoices.map(({ _id, ...i }) => i),
      invoiced_total: invoicedTotal,
      draft_total: draftTotal,
      paid_total: round(paidInv - Math.max(0, creditNotes - reversedInv), 2),
      planning_future,
      planning_past,
      tags: asciiSort(new Set(members.flatMap((m) => (m.tag_ids || []).map((t) => tagNames.get(t)).filter(Boolean)))),
      milestones: ms,
      task_stages,
      task_total: sum(task_stages, (s) => s.count),
      sal_docs: docs.sal_docs,
      cert_docs: docs.cert_docs,
      overdue_total: round(sum(overdue, (i) => i.amount), 2),
      overdue_count: overdue.length,
      monthlyDays,
      assistenza_excluded: bucketList[bi].mixed || assRev || assDraft
        ? { projects: members.filter((m) => assProj.has(m.id)).map((m) => m.name), days: round(assDays[bi]), revenue: assRev, draft: assDraft, monthly: assMonthly[bi], by_resource: assByRes[bi] }
        : null,
      omaggio_days: notaDays("Omaggio"),
      sospese_days: notaDays("Sospese"),
      so_lines: soDetailFor(ids, soIds, ownSoIds),
    },
  });
}

// --- Documenti SAL / Certificato da SharePoint (dal 04/12/2026) ------------
// sharepoint_docs.json (facoltativo) = risultati di due ricerche fatte a ogni
// aggiornamento con il connettore Microsoft 365 (sharepoint_search, tutte le
// pagine), salvati come { docs: [{ kind: "sal"|"certificato", name, url, date }] }:
// - SAL:         query  filename:SAL
// - Certificato: query  "regolarmente eseguiti in conformità al Contratto"
//   (frase del modello Digiduu di certificato)
// Abbinamento a una scheda, in quest'ordine: nome cliente nel nome del file,
// codice DDxxxxx nel nome/percorso, nome del sito SharePoint del cliente.
// Esclusi: modelli, appunti OneNote, offerte, file più vecchi del 2025, file
// in OneDrive personali senza il nome del cliente nel nome. I documenti già
// presenti nella generazione precedente restano (non si perdono quelli
// abbinati a mano); per scheda si tengono al massimo i 5 più recenti per tipo.
const spDocs = optional("sharepoint_docs.json")?.docs || null;
if (spDocs) {
  const norm = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const STOP = new Set(["srl", "spa", "sas", "snc", "s", "r", "l", "group", "gruppo", "italia", "service", "servizi", "sistemi", "engineering", "impianti", "consulting", "solutions", "automation", "societa", "benefit", "machine", "care", "unipersonale", "serramenti", "pavimenti", "legno", "holding", "international", "cooperativa", "sociale", "giocattoli", "soluzioni", "pietra", "trasporti", "digital", "system", "officine", "termoidraulica", "roberto", "per", "and", "the", "di", "del", "della", "digiduu", "oriens", "htf", "progetto", "progetti"]);
  const clientKeys = (partner) => {
    const words = norm((partner || "").split(",")[0]).split(" ").filter(Boolean);
    const keys = new Set(words.filter((w) => w.length >= 3 && !STOP.has(w)));
    const LEGAL = ["srl", "spa", "sas", "snc", "s", "r", "l", "unipersonale"];
    const core = words.filter((w) => !LEGAL.includes(w));
    const joined = (core.every((w) => w.length === 1) || core.length <= 3 && core.some((w) => w.length === 1) ? core : core.slice(0, 2)).join("");
    if (joined.length >= 3 && !STOP.has(core[0])) keys.add(joined);
    return [...keys];
  };
  const codesOf = (s) => {
    const out = new Set();
    for (const m of (s || "").matchAll(/DD ?(\d{5}|\d{3})(?!\d)/gi)) out.add("DD" + (m[1].length === 3 ? "10" + m[1] : m[1]));
    return out;
  };
  const all = groups.map(({ group: g }) => ({
    g,
    keys: clientKeys(g.partner),
    codes: new Set([...codesOf(g.name), ...g.sale_orders.flatMap((s) => [...codesOf(s.name)])]),
  }));
  const fileWords = (name) => norm(name.replace(/\.[a-z0-9]+$/i, "")).split(" ");
  const hasKey = (words, keys) => keys.some((k) => words.some((w) => w === k || (k.length >= 5 && w.startsWith(k))));
  const found = new Map(); // group id -> { sal: [], certificato: [] }
  for (const d of spDocs) {
    const url = decodeURI(d.url || "");
    if (!d.date || d.date < "2025-01-01") continue;
    if (/modell|template|nonusare|DD00000/i.test(d.name + " " + url)) continue;
    if (/\.one$|\/SiteAssets\//i.test(url)) continue;
    if (/\/Offerte\//i.test(url) && !/\/SAL\//i.test(url)) continue;
    const personal = /-my\.sharepoint\.com\/personal\//i.test(url);
    const site = (url.match(/\/sites\/([^/]+)/i) || [])[1] || "";
    const siteKey = norm(site).replace(/ /g, "").replace(/digiduu/g, "").replace(/^team/, "");
    const words = fileWords(d.name);
    const docCodes = codesOf(d.name + " " + url);
    let hit = all.filter((x) => hasKey(words, x.keys));
    if (!hit.length) hit = all.filter((x) => [...docCodes].some((c) => x.codes.has(c)));
    if (!hit.length && !personal && siteKey.length >= 3) hit = all.filter((x) => x.keys.some((k) => siteKey === k || siteKey.startsWith(k)));
    if (!hit.length) continue;
    // Dentro lo stesso cliente, se il codice indica una scheda precisa si usa quella
    const byCode = hit.filter((x) => [...docCodes].some((c) => x.codes.has(c)));
    if (byCode.length) hit = byCode;
    const parts = url.split("/");
    const folders = personal
      ? "OneDrive"
      : `SharePoint · sito ${site} / ${parts.slice(parts.findIndex((p) => /^sites$/i.test(p)) + 2, -1).filter((p) => !/^Documenti condivisi$|^Shared Documents$/i.test(p)).join(" / ")}`;
    const doc = { name: d.name, location: folders.replace(/ \/ $/, ""), date: d.date, url: d.url };
    for (const x of hit) {
      const e = found.get(x.g.id) || { sal: [], certificato: [] };
      e[d.kind === "certificato" ? "certificato" : "sal"].push(doc);
      found.set(x.g.id, e);
    }
  }
  const merge = (prev, add) => {
    const seen = new Set();
    return [...add, ...prev]
      .filter((d) => {
        const k = `${d.name}|${d.location}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
      .slice(0, 5);
  };
  let nSal = 0;
  let nCert = 0;
  for (const { group: g } of groups) {
    const e = found.get(g.id);
    if (!e) continue;
    g.sal_docs = merge(g.sal_docs, e.sal);
    g.cert_docs = merge(g.cert_docs, e.certificato);
    nSal += e.sal.length ? 1 : 0;
    nCert += e.certificato.length ? 1 : 0;
  }
  console.log(`ℹ SharePoint: SAL trovati per ${nSal} schede, certificati per ${nCert} schede`);
}

// Raggruppa per Project Leader (stessa forma delle generazioni precedenti)
const byPl = new Map();
for (const { pl_name, group } of groups) {
  if (!byPl.has(pl_name)) byPl.set(pl_name, { pl_name, groups: [], notes: [] });
  byPl.get(pl_name).groups.push(group);
}
const report = [...byPl.values()];
for (const pl of report) pl.groups.sort((a, b) => a.name.localeCompare(b.name, "it"));
writeFileSync(join(OUT_DIR, `${dataAsOf}.json`), JSON.stringify(report, null, 1) + "\n", "utf-8");

// Progetti attivi per fase (Recap globale): singoli progetti, non gruppi
const active = projects
  .filter((p) => p.active && !p.is_template && ["Da fare", "In corso"].includes(p.stage_id?.[1]) && !(p.tag_ids || []).includes(NON_AGGIORNARE_TAG_ID))
  .map((p) => ({
    id: p.id,
    pl_name: projectLeader(p),
    project_name: p.name,
    stage: p.stage_id[1],
    is_assistenza: (p.tag_ids || []).includes(ASSISTENZA_TAG_ID),
  }));
writeFileSync(join(OUT_DIR, `active-projects-by-phase-${dataAsOf}.json`), JSON.stringify(active, null, 2) + "\n", "utf-8");

console.log(`✅ ${groups.length} gruppi, ${report.length} Project Leader → ${join(OUT_DIR, `${dataAsOf}.json`)}`);
console.log(
  BY_ORDER
    ? `ℹ Logica per ordine di vendita: ${round(movedHours / 8, 1)} gg spese spostate su un altro gruppo seguendo la voce d'ordine del task`
    : "ℹ Logica per progetto (campi pf_*): mancano i file per la logica per ordine di vendita"
);
console.log(`✅ ${active.length} progetti attivi (${active.filter((p) => p.stage === "Da fare").length} Da fare / ${active.filter((p) => p.stage === "In corso").length} In corso, ${active.filter((p) => p.is_assistenza).length} con etichetta Assistenza)`);
