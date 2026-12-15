"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { Doc, Group, Invoice, Milestone } from "../lib/types";
import {
  daysBarInfo,
  fmtDate,
  fmtDays,
  fmtEUR,
  fmtEUR2,
  fmtMonth,
  getAlerts,
  PAYMENT_STATE_LABELS,
} from "../lib/report-progetti-logic";

export default function GroupRow({ group }: { group: Group }) {
  const [open, setOpen] = useState(false);
  const bar = daysBarInfo(group);
  const alerts = getAlerts(group);
  const barColor =
    bar.className === "good" ? "bg-emerald-600" : bar.className === "warning" ? "bg-amber-500" : bar.className === "critical" ? "bg-red-600" : "bg-gray-300";

  return (
    <>
      <tr className="cursor-pointer border-t border-gray-100 hover:bg-gray-50" onClick={() => setOpen((v) => !v)}>
        <td className="w-6 px-3.5 py-3 align-top">
          <button
            type="button"
            aria-expanded={open}
            aria-label="Espandi dettaglio"
            className="flex h-6 w-6 items-center justify-center rounded-md border border-gray-300 text-xs text-gray-500 hover:border-violet-400 hover:text-violet-700"
          >
            {open ? "−" : "+"}
          </button>
        </td>
        <td className="px-3.5 py-3 align-top">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-gray-900">{group.name}</span>
            {group.member_count > 1 && (
              <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">
                {group.member_count} conti uniti
              </span>
            )}
          </div>
          <div className="mt-0.5 text-xs text-gray-500">{group.partner}</div>
          {group.tags.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {group.tags.map((t) => (
                <span key={t} className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] font-medium text-gray-500">
                  {t}
                </span>
              ))}
            </div>
          )}
          {alerts.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {alerts.map((a) => (
                <span
                  key={a.key}
                  title={a.detail}
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                    a.key === "sforamento" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"
                  }`}
                >
                  ⚠ {a.label}
                </span>
              ))}
            </div>
          )}
        </td>
        <td className="px-3.5 py-3 align-top">
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${group.stage === "Completato" ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>
            {group.stage}
          </span>
          {!group.active && (
            <span className="ml-1.5 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-500">Archiviato</span>
          )}
        </td>
        <td className="min-w-[150px] px-3.5 py-3 align-top">
          <div className="h-1.5 overflow-hidden rounded-full bg-gray-200">
            <div className={`h-full rounded-full ${barColor}`} style={{ width: `${bar.widthPct}%` }} />
          </div>
          <div className="mt-1 font-mono text-[11px] text-gray-500">
            {fmtDays(group.act_days)} / {group.prop_days ? fmtDays(group.prop_days) : "—"} gg
            {bar.ratio != null ? ` (${Math.round(bar.ratio * 100)}%)` : ""}
          </div>
        </td>
        <td className="px-3.5 py-3 text-right align-top font-mono tabular-nums text-gray-700">{fmtEUR(group.prop_price)}</td>
        <td className="px-3.5 py-3 text-right align-top font-mono tabular-nums text-gray-700">{fmtEUR(group.act_rev)}</td>
      </tr>
      {open && (
        <tr className="border-t border-gray-100 bg-gray-50">
          <td colSpan={6} className="px-4 py-4">
            <GroupDetail group={group} />
          </td>
        </tr>
      )}
    </>
  );
}

// Soglia del ricavo medio giornaliero (stessa di LOW_REVENUE_THRESHOLD del Portfolio).
const LOW_RATE = 700;
type Tone = "good" | "bad";

// Le quattro schede economiche (venduto / actual / bozze / forecast).
// Esportate a parte perché Portfolio Progetti Digiduu le usa anche per il
// recap di un cliente, con i valori sommati di tutti i suoi progetti.
// toDoLabel (Portfolio): plan_days sono le giornate ancora da fare (nel mese
// corrente pianificate meno spese, più i mesi futuri) — cambia solo l'etichetta.
export type CashflowValues = Pick<Group, "prop_price" | "prop_days" | "act_rev" | "act_days" | "draft_rev" | "plan_days" | "fc_rev" | "fc_consuntivi"> & {
  toDoLabel?: boolean;
};

// dark (Portfolio): intestazione viola scura come le tabelle delle sezioni numerate.
export function CashflowCards({ values: g, highlightKpis = false, dark = false }: { values: CashflowValues; highlightKpis?: boolean; dark?: boolean }) {
  const forecastDays = g.act_days + g.plan_days;
  const baselineAvg = g.prop_days ? fmtEUR2(g.prop_price / g.prop_days) : "—";
  const actAvg = g.act_days ? fmtEUR2(g.act_rev / g.act_days) : "—";
  const fcAvgValue = forecastDays ? g.fc_rev / forecastDays : null;
  const fcAvg = fcAvgValue != null ? fmtEUR2(fcAvgValue) : "—";
  // Con highlightKpis il ricavo medio/gg forecast ha il colore della soglia
  // (sotto 700 €/gg rosso, sopra verde), come nel calendario del Portfolio.
  const fcTone: Tone | undefined = highlightKpis && fcAvgValue != null ? (fcAvgValue < LOW_RATE ? "bad" : "good") : undefined;
  const consNote = g.fc_consuntivi
    ? `Include ${fmtEUR(g.fc_consuntivi)} di previsioni di fattura da consuntivi (piano di fatturazione), non ancora fatturate`
    : undefined;
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
      <CashflowCard
        dark={dark}
        title="Come è stato venduto"
        rows={[
          ["Ricavi baseline", fmtEUR(g.prop_price)],
          ["Giornate ordinate", `${fmtDays(g.prop_days)} gg`],
          ["Ricavo medio/gg baseline", baselineAvg],
        ]}
      />
      <CashflowCard
        dark={dark}
        title="Come sta andando (Actual)"
        rows={[
          ["Ricavi actual", fmtEUR(g.act_rev)],
          ["Giornate spese", `${fmtDays(g.act_days)} gg`],
          ["Ricavo medio/gg actual", actAvg],
        ]}
      />
      <CashflowCard
        dark={dark}
        title="Cosa manca (Bozze)"
        rows={[
          ["Ricavi in bozza", fmtEUR(g.draft_rev)],
          [g.toDoLabel ? "Giornate pianificate da fare" : "Giornate pianificate", `${fmtDays(g.plan_days)} gg`, highlightKpis],
        ]}
      />
      <CashflowCard
        dark={dark}
        title="Come finirà (Forecast)"
        rows={[
          ["Ricavi forecast", fmtEUR(g.fc_rev), false, undefined, consNote],
          ...((g.fc_consuntivi
            ? [["di cui previsioni da consuntivi", fmtEUR(g.fc_consuntivi), false, undefined, consNote]]
            : []) as CashflowRow[]),
          ["Giornate forecast", `${fmtDays(forecastDays)} gg`],
          ["Ricavo medio/gg forecast", fcAvg, highlightKpis, fcTone, consNote],
        ]}
      />
    </div>
  );
}

// Esportata (oltre a essere usata internamente da GroupRow sopra) perché
// Portfolio Progetti Digiduu la riusa identica per la propria pagina di
// dettaglio progetto, invece di duplicare ~300 righe di JSX quasi identico —
// modifica puramente additiva, nessun cambiamento di comportamento qui.
// `highlightKpis` (solo Portfolio Progetti Digiduu): mette in evidenza le
// giornate pianificate e il ricavo medio/gg forecast, i KPI che i PL guardano
// per primi. `planningFromMonthStart`: nel Portfolio la pianificazione parte
// dal 1° del mese corrente (non da oggi), per confrontarla con le giornate
// spese del mese: con `spentByMonth` + `currentMonth` la tabella Planning
// aggiunge le righe "Totale pianificato" e "Spese / pianificate".
export function GroupDetail({
  group: g,
  highlightKpis = false,
  planningFromMonthStart = false,
  spentByMonth,
  currentMonth,
  milestonesFirst = false,
  todayISO,
  numberedSections = false,
  cashflowReplacement,
  hideNotes = false,
  afterCashflow,
  collapsibleInvoices = false,
}: {
  group: Group;
  highlightKpis?: boolean;
  planningFromMonthStart?: boolean;
  spentByMonth?: Record<string, number>;
  currentMonth?: string;
  // Portfolio: le milestone vanno in alto, prima delle fatture.
  milestonesFirst?: boolean;
  todayISO?: string;
  // Portfolio: sezioni con occhiello numerato e tabelle a intestazione viola.
  numberedSections?: boolean;
  // Portfolio: al posto delle quattro schede economiche (es. "vedi sopra"
  // quando coincidono con il recap del cliente, che ha un solo progetto).
  cashflowReplacement?: ReactNode;
  // Nuovo portfolio: le note/alert sono raggruppati dalla pagina in un unico
  // riquadro in alto, qui non vanno ripetuti.
  hideNotes?: boolean;
  // Nuovo portfolio: contenuto subito sotto le schede economiche.
  afterCashflow?: ReactNode;
  // Nuovo portfolio: tabella fatture chiusa, si apre con "Esplodi fatture".
  collapsibleInvoices?: boolean;
}) {
  const sforamento = getAlerts(g).find((a) => a.key === "sforamento");
  const zeroRevFlag = g.act_rev === 0 && g.act_days > 0;
  // Numerazione delle sezioni nell'ordine in cui compaiono
  const order = milestonesFirst
    ? ["milestone", "fatture", "planning", "lavori", "sal", "cert"]
    : ["fatture", "planning", "milestone", "lavori", "sal", "cert"];
  const n = (k: string) => order.indexOf(k) + 1;

  return (
    <NumberedSections.Provider value={numberedSections}>
    <div className={`space-y-4 ${numberedSections ? NUMBERED_TABLES : ""}`}>
      {cashflowReplacement ?? (
        <CashflowCards
          values={planningFromMonthStart ? { ...g, toDoLabel: true } : g}
          highlightKpis={highlightKpis}
          dark={numberedSections}
        />
      )}

      {afterCashflow}

      {!hideNotes && (<>
      {!!g.fc_consuntivi && (
        <div className="rounded-md border-l-4 border-amber-400 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          <b>
            <span className="text-amber-500">*</span> Ricavi forecast con previsioni da consuntivi: {fmtEUR(g.fc_consuntivi)}
          </b>{" "}
          — {(g.fc_consuntivi_lines || []).map((c) => `${fmtDate(c.date)} ${fmtEUR(c.amount)}${c.order ? ` (${c.order}${c.name ? `, ${c.name}` : ""})` : ""}`).join(" · ")}
        </div>
      )}
      {g.assistenza_excluded && (
        <div className="rounded-md border-l-4 border-violet-300 bg-violet-50 px-3.5 py-2.5 text-xs text-violet-900">
          <b>{g.assistenza_excluded.included ? "Assistenza inclusa nei totali del progetto:" : "Assistenza esclusa dai totali del progetto:"}</b>{" "}
          {fmtDays(g.assistenza_excluded.days)} gg spese
          {g.assistenza_excluded.revenue || g.assistenza_excluded.draft ? (
            <>
              {" "}
              · canoni {fmtEUR(g.assistenza_excluded.revenue)} fatturati
              {g.assistenza_excluded.draft ? ` + ${fmtEUR(g.assistenza_excluded.draft)} in bozza` : ""}
            </>
          ) : null}{" "}
          — {g.assistenza_excluded.projects.length ? g.assistenza_excluded.projects.join(", ") : "canone di assistenza nell’ordine del progetto"}.{" "}
          {g.assistenza_excluded.included
            ? "Incluse con il pulsante “Includi ore di assistenza”."
            : "Si seguono nel Report Assistenza; le fatture qui sotto restano tutte elencate."}
        </div>
      )}
      {sforamento && (
        <div className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">⚠ {sforamento.detail}</div>
      )}
      {zeroRevFlag && (
        <div className="rounded-md bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700">
          ⚠ Giornate registrate ma nessun ricavo actual ancora confermato
        </div>
      )}
      {g.baseline_excluded.length > 0 && (
        <div className="rounded-md bg-blue-50 px-3 py-2 text-xs text-blue-700">
          Ricavi baseline/giornate ordinate contati una sola volta — {g.baseline_excluded.join(", ")} condivide lo
          stesso ordine di vendita di un altro conto del gruppo
        </div>
      )}
      {(g.omaggio_days > 0 || g.sospese_days > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {g.omaggio_days > 0 && (
            <span
              title="Giornate a foglio ore con nota Odoo &quot;Omaggio&quot; — totale sull'intera vita del progetto"
              className="rounded-full bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-700"
            >
              🎁 {fmtDays(g.omaggio_days)} gg omaggio
            </span>
          )}
          {g.sospese_days > 0 && (
            <span
              title="Giornate a foglio ore con nota Odoo &quot;Sospese&quot; — totale sull'intera vita del progetto"
              className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700"
            >
              ⏸ {fmtDays(g.sospese_days)} gg sospese
            </span>
          )}
        </div>
      )}
      </>)}

      <div className="flex flex-wrap gap-x-6 gap-y-1.5 border-t border-dashed border-gray-300 pt-3 text-xs text-gray-500">
        <span>
          <b className="text-gray-700">Cliente:</b> {g.partner}
        </span>
        <span>
          <b className="text-gray-700">Periodo progetto:</b> {fmtDate(g.date_start)} – {fmtDate(g.date_end)}
        </span>
        {g.chiusura && (
          <span>
            <b className="text-gray-700">Data chiusura:</b> {fmtDate(g.chiusura)}
          </span>
        )}
        <span>
          <b className="text-gray-700">{g.sale_orders.length > 1 ? "Ordini di vendita" : "Ordine di vendita"}:</b>{" "}
          {g.sale_orders.length
            ? g.sale_orders.map((o) => `${o.name} (${fmtDate(o.date_start)} – ${fmtDate(o.date_end)})`).join(" · ")
            : "nessuno collegato"}
        </span>
        {g.member_count > 1 && (
          <span>
            <b className="text-gray-700">Conti analitici raggruppati ({g.member_count}):</b> {g.members.join(" · ")}
          </span>
        )}
      </div>

      {milestonesFirst && <MilestonesTable milestones={g.milestones} todayISO={todayISO} index={n("milestone")} />}
      <InvoiceTable group={g} index={n("fatture")} collapsible={collapsibleInvoices} />
      <PlanningTable group={g} fromMonthStart={planningFromMonthStart} spentByMonth={spentByMonth} currentMonth={currentMonth} index={n("planning")} />
      {!milestonesFirst && <MilestonesTable milestones={g.milestones} todayISO={todayISO} index={n("milestone")} />}
      <TaskStagesSummary group={g} index={n("lavori")} />
      <DocSection title="SAL / Stato avanzamento lavori (Teams/SharePoint)" docs={g.sal_docs} emptyIcon="📄" index={n("sal")} />
      <DocSection title="Certificato (Teams/SharePoint)" docs={g.cert_docs} emptyIcon="📜" index={n("cert")} />
    </div>
    </NumberedSections.Provider>
  );
}

// Riga: [etichetta, valore, in evidenza?, colore?, nota asterisco giallo?]
type CashflowRow = [string, string, boolean?, Tone?, string?];

// Asterisco giallo: il valore include previsioni da consuntivi (nota nel title).
export function ConsuntiviMark({ note }: { note: string }) {
  return (
    <span className="ml-0.5 cursor-help font-bold text-amber-500" title={note} aria-label={note}>
      *
    </span>
  );
}

function CashflowCard({ title, rows, dark = false }: { title: string; rows: CashflowRow[]; dark?: boolean }) {
  const toneClass = (t?: Tone) =>
    t === "bad" ? { row: "bg-red-50", value: "text-red-700" } : t === "good" ? { row: "bg-emerald-50", value: "text-emerald-700" } : { row: "bg-violet-50", value: "text-violet-800" };
  if (dark) {
    // Stile delle tabelle delle sezioni numerate (es. Milestone e date):
    // intestazione viola scura, righe separate da una linea viola chiara.
    return (
      <div className="overflow-hidden rounded-md border border-violet-100 bg-white">
        <h4 className="bg-violet-900 px-3 py-2.5 text-xs font-semibold text-white">{title}</h4>
        <div className="px-3 py-1">
          {rows.map(([label, value, highlight, tone, mark]) => (
            <div
              key={label}
              className={`-mx-3 flex justify-between border-b border-violet-100 px-3 py-2 last:border-b-0 ${highlight ? `text-[13px] font-bold text-gray-900 ${toneClass(tone).row}` : "text-[13px] text-gray-700"}`}
            >
              <span>
                {label}
                {mark && <ConsuntiviMark note={mark} />}
              </span>
              <b className={`font-mono tabular-nums ${highlight ? toneClass(tone).value : "text-gray-900"}`}>{value}</b>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3">
      <h4 className="mb-2 text-[10.5px] font-semibold uppercase tracking-wide text-gray-500">{title}</h4>
      {rows.map(([label, value, highlight, tone, mark]) =>
        highlight ? (
          <div key={label} className={`-mx-1.5 my-0.5 flex justify-between rounded-md px-1.5 py-1 text-[13px] font-bold text-gray-900 ${toneClass(tone).row}`}>
            <span>
              {label}
              {mark && <ConsuntiviMark note={mark} />}
            </span>
            <span className={`font-mono tabular-nums ${toneClass(tone).value}`}>{value}</span>
          </div>
        ) : (
          <div key={label} className="flex justify-between py-0.5 text-xs text-gray-600">
            <span>
              {label}
              {mark && <ConsuntiviMark note={mark} />}
            </span>
            <b className="font-mono tabular-nums text-gray-900">{value}</b>
          </div>
        )
      )}
    </div>
  );
}

// Stile "a sezioni numerate" (solo Portfolio Progetti Digiduu): occhiello
// viola "01 / TITOLO", titolo grande e tabelle con intestazione viola scura.
// Attivato da GroupDetail con numberedSections; Report Progetti resta com'è.
const NumberedSections = createContext(false);
const NUMBERED_TABLES =
  "[&_thead_tr]:bg-violet-900 [&_thead_tr]:text-white [&_thead_th]:border-0 [&_thead_th]:px-3 [&_thead_th]:py-2.5 [&_thead_th]:text-xs [&_thead_th]:normal-case [&_thead_th]:tracking-normal [&_thead_th.bg-violet-50]:bg-violet-700 [&_thead_th.bg-violet-50]:text-white [&_tbody_td]:border-violet-100 [&_tbody_td]:px-3 [&_tbody_td]:py-2.5 [&_tbody_td]:text-[13px] [&_table]:overflow-hidden [&_table]:rounded-md";

function SectionHeader({ title, totals, index }: { title: string; totals?: string; index?: number }) {
  const numbered = useContext(NumberedSections);
  if (numbered) {
    return (
      <div className="mb-3">
        <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-violet-700">
          {index != null ? `${String(index).padStart(2, "0")} / ` : ""}
          {title}
        </div>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3">
          <h3 className="text-xl font-bold text-gray-900">{title}</h3>
          {totals && <span className="font-mono text-xs text-gray-500">{totals}</span>}
        </div>
      </div>
    );
  }
  return (
    <h4 className="mb-2 flex flex-wrap items-center gap-2.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
      {title}
      {totals && <span className="font-mono text-[11px] font-medium normal-case tracking-normal text-gray-600">{totals}</span>}
    </h4>
  );
}

function InvoiceTable({ group: g, index, collapsible = false }: { group: Group; index?: number; collapsible?: boolean }) {
  const rows: Invoice[] = g.invoices || [];
  const [expanded, setExpanded] = useState(!collapsible);
  let totalsTxt = `Emesse ${fmtEUR(g.invoiced_total)} · Pagate ${fmtEUR(g.paid_total)} · In bozza ${fmtEUR(g.draft_total)}`;
  if (g.overdue_total > 0) totalsTxt += ` · Scadute ${fmtEUR(g.overdue_total)}`;

  return (
    <div className="border-t border-dashed border-gray-300 pt-3">
      <SectionHeader title="Fatture" totals={totalsTxt} index={index} />
      {collapsible && rows.length > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className={`mb-2 rounded-full px-4 py-1.5 text-xs font-bold shadow-sm ${expanded ? "bg-fuchsia-600 text-white" : "bg-gradient-to-r from-violet-600 to-pink-500 text-white hover:opacity-90"}`}
        >
          {expanded ? "▾ Chiudi fatture" : `▸ Esplodi fatture (${rows.length})`}
        </button>
      )}
      {!expanded ? null : !rows.length ? (
        <p className="text-xs italic text-gray-500">Nessuna fattura collegata all&apos;ordine di vendita.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-xs">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wide text-gray-500">
                <th className="border-b border-gray-200 px-2 py-1.5">Data</th>
                <th className="border-b border-gray-200 px-2 py-1.5">Numero</th>
                <th className="border-b border-gray-200 px-2 py-1.5">Scadenza</th>
                <th className="border-b border-gray-200 px-2 py-1.5">Stato</th>
                <th className="border-b border-gray-200 px-2 py-1.5">Pagamento</th>
                <th className="border-b border-gray-200 px-2 py-1.5 text-right">Imponibile</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={r.is_overdue ? "bg-red-50" : ""}>
                  <td className="border-b border-gray-100 px-2 py-1.5 text-gray-600">{fmtDate(r.date)}</td>
                  <td className="border-b border-gray-100 px-2 py-1.5 text-gray-600">
                    {r.number || "—"}
                    {r.is_credit_note && <span className="ml-1 text-red-600">(nota di credito)</span>}
                  </td>
                  <td className="border-b border-gray-100 px-2 py-1.5 text-gray-600">
                    {r.due_date ? fmtDate(r.due_date) : "—"}
                    {r.is_overdue && (
                      <span className="ml-1 rounded-full border border-red-300 bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                        Scaduta
                      </span>
                    )}
                  </td>
                  <td className="border-b border-gray-100 px-2 py-1.5">
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        r.state === "posted" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {r.state === "posted" ? "Emessa" : "Bozza"}
                    </span>
                  </td>
                  <td className="border-b border-gray-100 px-2 py-1.5">
                    {r.state === "posted" ? (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                          r.payment_state === "paid" || r.payment_state === "in_payment"
                            ? "bg-emerald-50 text-emerald-700"
                            : r.payment_state === "reversed" || r.payment_state === "blocked"
                              ? "bg-red-50 text-red-700"
                              : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {PAYMENT_STATE_LABELS[r.payment_state] ?? "—"}
                      </span>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  <td className="border-b border-gray-100 px-2 py-1.5 text-right font-mono tabular-nums text-gray-700">
                    {fmtEUR2(r.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PlanningTable({
  group: g,
  fromMonthStart = false,
  spentByMonth,
  currentMonth,
  index,
}: {
  group: Group;
  fromMonthStart?: boolean;
  spentByMonth?: Record<string, number>;
  currentMonth?: string;
  index?: number;
}) {
  const plan = g.planning_future;
  // Confronto (Portfolio): nel mese corrente ogni cella mostra "pianificate /
  // spese" della persona; le spese sono verdi entro il pianificato, rosse
  // oltre. Chi ha speso giornate senza essere pianificato ha una riga in più.
  const showSpent = !!spentByMonth && !!currentMonth;
  const cur = currentMonth || "";
  const spentByRes = showSpent ? g.spent_by_resource : undefined;
  const hasResSpent = !!spentByRes;
  const spentOf = (name: string, m: string = cur) => spentByRes?.[name]?.[m] || 0;
  const spentIn = (m: string) => (showSpent ? spentByMonth![m] || 0 : 0);
  const spentNow = spentIn(cur);
  const planned = plan?.by_resource || [];
  // Mesi passati (dal 01/12/2026): turni di planning_past e giornate spese per
  // persona prima del mese corrente, mostrati come "pianificate / spese".
  const pastPlan = showSpent ? g.planning_past?.by_resource || [] : [];
  const pastPlanOf = (name: string, m: string) => pastPlan.find((r) => r.resource === name)?.days[m] || 0;
  const pastMonths = showSpent
    ? [
        ...new Set([
          ...(g.planning_past?.months || []),
          ...Object.values(spentByRes || {}).flatMap((byMonth) => Object.keys(byMonth).filter((m) => m < cur && byMonth[m] > 0)),
        ]),
      ]
        .filter((m) => m < cur)
        .sort()
    : [];
  const plannedNames = new Set(planned.map((r) => r.resource));
  const pastOnly = pastPlan
    .filter((r) => !plannedNames.has(r.resource))
    .map((r) => ({ resource: r.resource, role: r.role as string | null, days: {} as Record<string, number>, total: 0, unplanned: false }));
  const known = new Set([...plannedNames, ...pastOnly.map((r) => r.resource)]);
  const unplanned = hasResSpent
    ? Object.keys(spentByRes!)
        .filter((n) => !known.has(n) && [cur, ...pastMonths].some((m) => spentOf(n, m) > 0))
        .sort()
        .map((n) => ({ resource: n, role: null as string | null, days: {} as Record<string, number>, total: 0, unplanned: true }))
    : [];
  // Una persona con più ruoli ha più righe: i mesi passati vanno solo sulla prima
  const firstRowOf = new Set<string>();
  const rows = [...planned.map((r) => ({ ...r, unplanned: false })), ...pastOnly, ...unplanned].map((r) => {
    const first = !firstRowOf.has(r.resource);
    firstRowOf.add(r.resource);
    return { ...r, first };
  });
  const months = [...new Set([...pastMonths, ...(plan?.months || []), ...(showSpent && spentNow > 0 ? [cur] : [])])].sort();
  // Totale speso: somma delle giornate spese nei mesi mostrati (passati + corrente).
  const spentMonths = months.filter((m) => m <= cur);
  const rowSpentTotal = (r: { resource: string; first: boolean }) => (r.first ? spentMonths.reduce((a, m) => a + spentOf(r.resource, m), 0) : 0);
  // Pianificato negli stessi mesi, per colorare il totale speso (verde entro, rosso oltre)
  const rowPlannedSoFar = (r: { resource: string; first: boolean; days: Record<string, number> }) =>
    spentMonths.reduce((a, m) => a + (m < cur ? (r.first ? pastPlanOf(r.resource, m) : 0) : r.days[m] || 0), 0);
  const plannedIn = (m: string) => (m < cur ? pastPlan.reduce((a, r) => a + (r.days[m] || 0), 0) : planned.reduce((a, r) => a + (r.days[m] || 0), 0));
  const title = fromMonthStart ? "Pianificazione dal mese corrente (Planning)" : "Pianificazione residua (Planning)";
  const unit = fromMonthStart ? "gg pianificate" : "gg residue";
  return (
    <div className="border-t border-dashed border-gray-300 pt-3">
      <SectionHeader
        title={title}
        index={index}
        totals={plan?.months?.length ? `${fmtDays(plan.total_days)} ${unit}${plan.slot_count ? ` · ${plan.slot_count} turni` : ""}` : undefined}
      />
      {!months.length ? (
        <p className="text-xs italic text-gray-500">Nessun turno futuro pianificato nel modulo Planning.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-xs">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wide text-gray-500">
                <th className="border-b border-gray-200 px-2 py-1.5">Risorsa</th>
                {months.map((m) => (
                  <th key={m} className={`border-b border-gray-200 px-2 py-1.5 text-right ${showSpent && m === cur ? "bg-violet-50 text-violet-700" : ""}`}>
                    {fmtMonth(m)}
                    {showSpent && m === cur && <div className="normal-case tracking-normal">in corso · pian. / spese</div>}
                    {showSpent && m < cur && <div className="normal-case tracking-normal opacity-80">pian. / spese</div>}
                  </th>
                ))}
                <th className="border-b border-gray-200 px-2 py-1.5 text-right">Totale pian.</th>
                {showSpent && <th className="border-b border-gray-200 px-2 py-1.5 text-right">Totale speso</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.resource}>
                  <td className="border-b border-gray-100 px-2 py-1.5 text-gray-700">
                    {r.resource}
                    {r.unplanned ? (
                      <div className="text-[10.5px] font-semibold text-red-600">non pianificato</div>
                    ) : (
                      <div className="text-[10.5px] text-gray-400">{r.role}</div>
                    )}
                  </td>
                  {months.map((m) => (
                    <td
                      key={m}
                      className={`border-b border-gray-100 px-2 py-1.5 text-right font-mono tabular-nums text-gray-600 ${showSpent && m === cur ? "bg-violet-50/60" : ""}`}
                    >
                      {hasResSpent && m < cur ? (
                        r.first && (pastPlanOf(r.resource, m) || spentOf(r.resource, m)) ? (
                          <PlanSpent planned={pastPlanOf(r.resource, m)} spent={spentOf(r.resource, m)} />
                        ) : (
                          "—"
                        )
                      ) : hasResSpent && m === cur ? (
                        <PlanSpent
                          planned={r.days[m] || 0}
                          spent={spentOf(r.resource)}
                          draft={r.first && g.spent_draft_by_resource ? g.spent_draft_by_resource[r.resource] || 0 : undefined}
                        />
                      ) : r.days[m] ? (
                        <b className="text-gray-900">{fmtDays(r.days[m])}</b>
                      ) : (
                        "—"
                      )}
                    </td>
                  ))}
                  <td className="border-b border-gray-100 px-2 py-1.5 text-right font-mono font-semibold tabular-nums text-gray-900">
                    {r.total ? fmtDays(r.total) : "—"}
                  </td>
                  {showSpent && (
                    <td className="border-b border-gray-100 px-2 py-1.5 text-right font-mono font-semibold tabular-nums text-gray-900">
                      {hasResSpent && (rowSpentTotal(r) || rowPlannedSoFar(r)) ? <SpentOnly planned={rowPlannedSoFar(r)} spent={rowSpentTotal(r)} /> : "—"}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            {showSpent && (
              <tfoot>
                <tr className="font-semibold text-gray-900">
                  <td className="border-t border-gray-300 px-2 py-1.5">Totale</td>
                  {months.map((m) => (
                    <td
                      key={m}
                      className={`border-t border-gray-300 px-2 py-1.5 text-right font-mono font-bold tabular-nums ${m === cur ? "bg-violet-50/60" : ""}`}
                    >
                      {m <= cur ? <PlanSpent planned={plannedIn(m)} spent={spentIn(m)} /> : plannedIn(m) ? fmtDays(plannedIn(m)) : "—"}
                    </td>
                  ))}
                  <td className="border-t border-gray-300 px-2 py-1.5 text-right font-mono font-bold tabular-nums">{fmtDays(plan?.total_days || 0)}</td>
                  <td className="border-t border-gray-300 px-2 py-1.5 text-right font-mono font-bold tabular-nums">
                    <SpentOnly planned={spentMonths.reduce((a, m) => a + plannedIn(m), 0)} spent={spentMonths.reduce((a, m) => a + spentIn(m), 0)} />
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}

// "pianificate / spese" di un mese in una cella: le spese in verde se entro
// le pianificate, in rosso se le superano.
// Solo le giornate spese, colorate come in PlanSpent rispetto al pianificato.
function SpentOnly({ planned, spent }: { planned: number; spent: number }) {
  const over = spent > planned;
  return (
    <b
      className={`font-mono tabular-nums ${over ? "text-red-600" : "text-emerald-600"}`}
      title={`${fmtDays(spent)} gg spese su ${fmtDays(planned)} gg pianificate negli stessi mesi${over ? " (oltre il pianificato)" : ""}`}
    >
      {spent ? fmtDays(spent) : "0"}
    </b>
  );
}

// draft (mese corrente, Portfolio): giornate a foglio ore non ancora
// convalidate. Bollino rosso se ce ne sono, verde se tutte convalidate.
function PlanSpent({ planned, spent, draft }: { planned: number; spent: number; draft?: number }) {
  const over = spent > planned;
  const showDot = draft != null && (spent > 0.001 || draft > 0.001);
  const inDraft = (draft || 0) > 0.001;
  return (
    <span
      className="whitespace-nowrap font-mono tabular-nums"
      title={`${fmtDays(planned)} gg pianificate, ${fmtDays(spent)} gg spese${over ? " (oltre il pianificato)" : ""}`}
    >
      <b className="text-gray-900">{planned ? fmtDays(planned) : "0"}</b>
      <span className="text-gray-400"> / </span>
      <b className={over ? "text-red-600" : "text-emerald-600"}>{spent ? fmtDays(spent) : "0"}</b>
      {showDot && (
        <span
          className={`ml-1 inline-block h-2 w-2 rounded-full align-middle ${inDraft ? "bg-red-500" : "bg-emerald-500"}`}
          title={inDraft ? `${fmtDays(draft!)} gg ancora in bozza (da convalidare)` : "Ore tutte convalidate"}
          aria-label={inDraft ? "Ore in bozza" : "Ore convalidate"}
        />
      )}
    </span>
  );
}

function MilestonesTable({ milestones, todayISO, index }: { milestones: Milestone[]; todayISO?: string; index?: number }) {
  const numbered = useContext(NumberedSections);
  const rows = milestones || [];
  const today = todayISO || new Date().toISOString().slice(0, 10);
  const isOverdue = (m: Milestone) => !m.is_reached && !!m.deadline && m.deadline < today;
  const reached = rows.filter((m) => m.is_reached).length;
  const showSource = rows.some((m) => m.source);
  return (
    <div className="border-t border-dashed border-gray-300 pt-3">
      <SectionHeader title={numbered ? "Milestone e date" : "Milestone"} index={index} totals={rows.length ? `${reached}/${rows.length} raggiunte` : undefined} />
      {!rows.length ? (
        <p className="text-xs italic text-gray-500">Nessuna milestone definita per questo progetto.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-xs">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wide text-gray-500">
                <th className="border-b border-gray-200 px-2 py-1.5">Milestone</th>
                {showSource && <th className="border-b border-gray-200 px-2 py-1.5">Conto</th>}
                <th className="border-b border-gray-200 px-2 py-1.5">Scadenza</th>
                <th className="border-b border-gray-200 px-2 py-1.5">Stato</th>
                {!numbered && <th className="border-b border-gray-200 px-2 py-1.5">Raggiunta il</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((m, i) => (
                <tr key={i}>
                  <td className="border-b border-gray-100 px-2 py-1.5 text-gray-700">
                    {m.name}
                    {/* Stile numerato: la data di raggiungimento va sotto il nome, con "in ritardo" se oltre la scadenza */}
                    {numbered && m.is_reached && m.reached_date && (
                      <div className="text-xs text-gray-500">
                        raggiunta il {fmtDate(m.reached_date)}
                        {m.deadline && m.reached_date > m.deadline ? " (in ritardo)" : ""}
                      </div>
                    )}
                  </td>
                  {showSource && <td className="border-b border-gray-100 px-2 py-1.5 text-gray-500">{m.source || "—"}</td>}
                  <td className={`border-b border-gray-100 px-2 py-1.5 ${isOverdue(m) ? "font-semibold text-red-700" : "text-gray-600"}`}>{fmtDate(m.deadline)}</td>
                  <td className="border-b border-gray-100 px-2 py-1.5">
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        m.is_reached ? "bg-emerald-50 text-emerald-700" : isOverdue(m) ? "bg-red-100 text-red-700" : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {m.is_reached ? (numbered ? "Fatta" : "Raggiunta") : isOverdue(m) ? "Scaduta" : "Da raggiungere"}
                    </span>
                  </td>
                  {!numbered && <td className="border-b border-gray-100 px-2 py-1.5 text-gray-600">{fmtDate(m.reached_date)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TaskStagesSummary({ group: g, index }: { group: Group; index?: number }) {
  const stages = g.task_stages || [];
  return (
    <div className="border-t border-dashed border-gray-300 pt-3">
      <SectionHeader title="Lavori per fase" index={index} totals={stages.length ? `${g.task_total} lavori totali` : undefined} />
      {!stages.length ? (
        <p className="text-xs italic text-gray-500">Nessun lavoro registrato per questo progetto.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {stages.map((s) => (
            <div key={s.stage} className="flex items-baseline gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 py-1.5">
              <span className="font-mono text-sm font-bold tabular-nums text-gray-900">{s.count}</span>
              <span className="text-[11px] text-gray-500">{s.stage}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function DocSection({ title, docs, emptyIcon, index }: { title: string; docs: Doc[]; emptyIcon: string; index?: number }) {
  return (
    <div className="border-t border-dashed border-gray-300 pt-3">
      <SectionHeader title={title} index={index} totals={docs.length ? `${docs.length} document${docs.length > 1 ? "i" : "o"}` : undefined} />
      {!docs.length ? (
        <div className="flex items-center gap-1.5 rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
          {emptyIcon} Nessun documento trovato nei Team/SharePoint collegati per questo cliente
        </div>
      ) : (
        <div className="divide-y divide-gray-100">
          {docs.map((d, i) => (
            <div key={i} className="py-1.5">
              <div className="text-xs font-semibold text-gray-900">
                {d.url ? (
                  <a href={d.url} target="_blank" rel="noopener noreferrer" className="hover:text-violet-700 hover:underline">
                    {d.name} ↗
                  </a>
                ) : (
                  d.name
                )}
              </div>
              <div className="text-[11px] text-gray-500">
                {d.location}
                {d.date ? ` · ${fmtDate(d.date)}` : ""}
              </div>
              {d.note && <div className="mt-1 inline-block rounded-md bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700">⚠ {d.note}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
