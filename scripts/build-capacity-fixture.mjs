#!/usr/bin/env node
// Costruisce il fixture di Capacity Digiduu a partire dagli scarichi grezzi di
// Odoo fatti via MCP in una sessione Claude (solo letture, salvati su disco
// così come restituiti):
//   fixtures/capacity-digiduu/<data>.json
// che poi va caricato con scripts/load-odoo-sync.mjs --capacity <data>.
//
// File attesi in <raw>:
// - planning.json: aggregate_records su planning.slot, domain
//   [company_id=6, start_datetime >= 1° del mese corrente 00:00 Roma in UTC],
//   groupby [resource_id, project_id, start_datetime:month, state,
//   x_studio_competenza], aggregates [allocated_hours:sum]. La competenza
//   ("ambito", dal 18/12/2026) è un many2many: un turno con più competenze
//   finirebbe in più gruppi, contato più volte (oggi nessuno ne ha più di una:
//   verificare che la somma delle ore coincida con quella senza competenza).
//   Il raggruppamento per mese lo fa Odoo nel fuso dell'utente (Europe/Rome), esattamente come la pivot del
//   Planning: conta solo il mese di inizio dello slot, senza spezzarlo sui
//   giorni (il Planning Digiduu usa "bucket" mensili di slot da 1 giorno).
// - employees.json: hr.employee company_id=6, campi name, resource_id,
//   job_title, job_id, default_planning_role_id ("Ruolo predefinito" del
//   Planning), x_studio_obiettivo_giornate ("Obiettivo mensile gg").
// - projects.json: project.project company_id=6 attivi e archiviati, campi
//   name, date_start, date, allocated_hours, effective_hours.
//
// Regole:
// - 12 mesi dal mese della data di generazione, più i PAST_MONTHS mesi
//   precedenti (dal 17/12/2026: consuntivo pianificate / spese), giorni
//   lavorativi lun–ven (festività ignorate). Il domain di planning.json e di
//   timesheet.json deve quindi partire dal 1° del primo mese passato.
// - Giornate = ore allocate / 8. Slot senza risorsa scartati.
// - Ruolo = default_planning_role_id del dipendente. Dipendenti senza ruolo
//   predefinito e risorse di Planning senza dipendente sono esclusi, con i
//   loro slot (dal 16/12/2026; prima il ruolo era la mansione job_id), così
//   come i ruoli Delivery Manager, Sales Manager e Sales Specialist.
// - Slot su progetti con "Ferie" nel nome: non sono giornate assegnate, si
//   sottraggono all'obiettivo della persona in quel mese.
// - Obiettivo/disponibili = max(0, obiettivo mensile − ferie); obiettivo 0 o
//   vuoto = "non compilato" (null).
// - Chiave progetto "DD10340 · AMG" (codice · cliente), titolo = resto del
//   nome; i nomi che non iniziano con "DD" restano interi.
// - Budget per codice, solo progetti senza "Assistenza" nel nome: ordinate =
//   ore allocate/8 dei soli progetti con più di 16h (sotto è un segnaposto,
//   null se nessuno supera la soglia), registrate = ore effettive/8.
// - Fine per chiave = data fine più lontana tra i progetti con slot.
// - timesheet.json (facoltativo, dal 17/12/2026): aggregate_records su
//   account.analytic.line, domain [company_id=6, project_id!=false,
//   employee_id!=false, date dal 1° del primo mese mostrato a fine mese corrente], groupby [employee_id,
//   project_id, date:month], aggregates [unit_amount:sum]. Giornate spese =
//   ore / 8 per persona e chiave progetto, solo dei dipendenti in Capacity;
//   le ore sui progetti "Ferie" sono escluse (già sottratte dall'obiettivo
//   tramite il Planning).
//
// Uso: node scripts/build-capacity-fixture.mjs <raw> <YYYY-MM-DD>

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [raw, dataAsOf] = process.argv.slice(2);
if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(dataAsOf || "")) {
  console.error("Uso: node scripts/build-capacity-fixture.mjs <raw> <YYYY-MM-DD>");
  process.exit(1);
}
const OUT_DIR = join("fixtures", "capacity-digiduu");
const load = (f) => JSON.parse(readFileSync(join(raw, f), "utf-8"));

const r1 = (n) => Math.round(n * 1000) / 1000;
const displayName = (s) => s.replace(/ Digiduu$/, "");
const isGeneric = (s) => /^(Da assegnare|Risorsa )/i.test(s);

// --- Mesi e giorni lavorativi ---------------------------------------------
const [y0, m0] = dataAsOf.split("-").map(Number);
const months = [];
const wd = [];
const PAST_MONTHS = 2;
for (let i = -PAST_MONTHS; i < 12; i++) {
  const d = new Date(Date.UTC(y0, m0 - 1 + i, 1));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  months.push(`${y}-${String(m + 1).padStart(2, "0")}`);
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  let n = 0;
  for (let g = 1; g <= days; g++) {
    const dow = new Date(Date.UTC(y, m, g)).getUTCDay();
    if (dow !== 0 && dow !== 6) n++;
  }
  wd.push(n);
}
const monthIdx = new Map(months.map((m, i) => [m, i]));

// Il gruppo mese di Odoo arriva come ["2026-09-30 22:00:00", "ottobre 2026"]:
// il primo valore è la mezzanotte di Roma del 1° del mese espressa in UTC,
// quindi basta riportarla a Roma (+1h/+2h) per ottenere il mese giusto.
function monthOfGroup(v) {
  const utc = new Date(`${v[0].replace(" ", "T")}Z`);
  const rome = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit" }).format(utc);
  return rome.slice(0, 7);
}

// --- Chiavi progetto -------------------------------------------------------
function splitProjectName(name) {
  const parts = name.split(" - ").map((s) => s.trim());
  if (/^DD/.test(name) && parts.length >= 2) {
    return { code: parts[0], client: parts[1], key: `${parts[0]} · ${parts[1]}`, title: parts.slice(2).join(" - ") };
  }
  return { code: null, client: null, key: name.trim(), title: "" };
}

// --- Dipendenti ------------------------------------------------------------
const employees = load("employees.json").records;
const personByResource = new Map();
const personByEmployee = new Map();
const people = [];
const noRole = [];
// Ruoli fuori dalla Capacity (decisione del 16/12/2026): non fanno delivery.
const EXCLUDED_ROLES = new Set(["Delivery Manager", "Sales Manager", "Sales Specialist"]);
for (const e of employees) {
  if (!e.resource_id) continue;
  const name = displayName(e.name);
  // Ruolo = "Ruolo predefinito" del Planning (default_planning_role_id).
  // Chi non lo ha (utenti tecnici, direzione, fornitori…) resta fuori dalla
  // Capacity, insieme ai suoi slot.
  const role = e.default_planning_role_id ? e.default_planning_role_id[1] : null;
  if (!role || EXCLUDED_ROLES.has(role)) {
    noRole.push(displayName(e.name));
    continue;
  }
  const goal = e.x_studio_obiettivo_giornate || null;
  const p = { name, ggsett: goal, roles: [role], avail: [], ferie: months.map(() => 0), generic: isGeneric(e.name) };
  personByResource.set(e.resource_id[0], p);
  personByEmployee.set(e.id, p);
  people.push(p);
}

// --- Planning --------------------------------------------------------------
const groups = load("planning.json").groups;
const items = [];
const titles = {};
const keysWithSlots = new Set();
const projectIdsWithSlots = new Set();
let skippedNoResource = 0;
const skippedNoRole = new Set();
for (const g of groups) {
  if (!g.resource_id) {
    skippedNoResource++;
    continue;
  }
  const month = monthOfGroup(g["start_datetime:month"]);
  const mi = monthIdx.get(month);
  if (mi === undefined) continue;
  const days = g["allocated_hours:sum"] / 8;
  const person = personByResource.get(g.resource_id[0]);
  if (!person) {
    // Risorsa senza ruolo predefinito (o senza dipendente Digiduu): esclusa.
    skippedNoRole.add(displayName(g.resource_id[1]));
    continue;
  }
  const projName = g.project_id ? g.project_id[1] : "Senza progetto";
  if (/Ferie/i.test(projName)) {
    person.ferie[mi] += days;
    continue;
  }
  const { key, title } = splitProjectName(projName);
  titles[key] = title;
  keysWithSlots.add(key);
  if (g.project_id) projectIdsWithSlots.add(g.project_id[0]);
  // Ambito = "Competenza" del turno (x_studio_competenza, dal 18/12/2026),
  // "" se non indicata.
  const ambito = g.x_studio_competenza ? g.x_studio_competenza[1].replace(/\s+/g, " ").trim() : "";
  items.push([person.name, month, projName, g.state === "published" ? "p" : "s", r1(days), key, title, ambito]);
}
for (const p of people) {
  p.ferie = p.ferie.map(r1);
  p.avail = p.ferie.map((f) => (p.ggsett ? r1(Math.max(0, p.ggsett - f)) : null));
}

// --- Budget e date di fine -------------------------------------------------
const projects = load("projects.json").records;
const budget = {};
const ends = {};
for (const pr of projects) {
  const { code, client, key, title } = splitProjectName(pr.name);
  if (projectIdsWithSlots.has(pr.id) && pr.date && (!ends[key] || pr.date > ends[key])) ends[key] = pr.date;
  if (!code || /Assistenza/i.test(pr.name)) continue;
  const b = (budget[code] ||= { ord: null, reg: 0, client, title });
  if (pr.allocated_hours > 16) b.ord = r1((b.ord || 0) + pr.allocated_hours / 8);
  b.reg = r1(b.reg + (pr.effective_hours || 0) / 8);
}

// --- Giornate spese (fogli ore) ------------------------------------------
// [persona, mese, chiave progetto, giornate]
let spent = null;
try {
  const ts = load("timesheet.json").groups;
  const acc = new Map();
  for (const g of ts) {
    const person = g.employee_id && personByEmployee.get(g.employee_id[0]);
    if (!person || !g.project_id || /Ferie/i.test(g.project_id[1])) continue;
    const month = g["date:month"][0].slice(0, 7);
    if (!monthIdx.has(month)) continue;
    const { key, title } = splitProjectName(g.project_id[1]);
    if (!(key in titles)) titles[key] = title;
    const k = `${person.name}|${month}|${key}`;
    acc.set(k, (acc.get(k) || 0) + g["unit_amount:sum"] / 8);
  }
  spent = [...acc].map(([k, d]) => [...k.split("|"), r1(d)]);
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}

const [yy, mm, dd] = dataAsOf.split("-");
const out = { months, wd, people, items, titles, budget, ends, asof: `${dd}/${mm}/${yy}`, ...(spent ? { spent } : {}) };
mkdirSync(OUT_DIR, { recursive: true });
const file = join(OUT_DIR, `${dataAsOf}.json`);
writeFileSync(file, JSON.stringify(out, null, 1));
console.log(`Scritto ${file}: ${people.length} persone, ${items.length} righe, ${Object.keys(budget).length} codici budget, ${skippedNoResource} gruppi senza risorsa scartati.`);
console.log(`Esclusi (senza ruolo predefinito o ruolo escluso): ${noRole.join(", ") || "nessuno"}`);
console.log(`Risorse con slot escluse (senza ruolo o non dipendenti): ${[...skippedNoRole].join(", ") || "nessuna"}`);
