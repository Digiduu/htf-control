"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Fragment } from "react";
import type { Group } from "../lib/types";
import type { SoDetail } from "../../report-progetti/lib/types";
import {
  buildMonthlyCalendarForGroup,
  computeYearScopedMetrics,
  clientNameOf,
  daysBarInfo,
  fmtDate,
  fmtDays,
  fmtEUR,
  fmtMonth,
  getAlerts,
  getDataChecks,
  LOW_REVENUE_THRESHOLD,
  odooProjectUrl,
  overdueMilestones,
  UPDATE_STATUS,
} from "../lib/logic";
import { GroupDetail } from "../../report-progetti/components/GroupRow";
import MonthCell from "./MonthCell";

export interface PortfolioRow {
  group: Group;
  plName: string;
  monthlyDays: Record<string, number>;
}

// I progetti di assistenza sono quelli con Debora come Project Leader.
const isAssistenzaPl = (pl: string) => /^debora\b/i.test(pl.trim());
// Progetti con tag "Progetti Interni": esclusi da questa pagina.
const isInternal = (g: Group) => (g.tags || []).some((t) => t.trim().toLowerCase() === "progetti interni");

function addMonths(a: Record<string, number> = {}, b: Record<string, number> = {}) {
  const out = { ...a };
  for (const [m, d] of Object.entries(b)) out[m] = (out[m] || 0) + d;
  return out;
}

type Light = "green" | "amber" | "red" | "gray";
const LIGHT_DOT: Record<Light, string> = {
  green: "bg-emerald-500",
  amber: "bg-amber-400",
  red: "bg-rose-600",
  gray: "bg-gray-300",
};

interface Metrics {
  fcDays: number;
  fcAvg: number | null;
  overdue: number;
  alertCount: number;
  milestoneLight: Light;
  daysLight: Light;
  valueLight: Light;
  valueText: string;
  valueTitle: string;
  rateLight: Light;
}

const DAY_MS = 86_400_000;
const daysBetween = (fromISO: string, toISO: string) =>
  Math.round((Date.parse(toISO + "T00:00:00Z") - Date.parse(fromISO + "T00:00:00Z")) / DAY_MS);

// Semaforo "Valore": stato delle fatture emesse (non le bozze, non le note di
// credito). Rosso: una fattura non pagata scaduta da più di 5 giorni.
// Arancione: una fattura non pagata scaduta da 5 giorni o meno, oppure in
// scadenza nei prossimi 10 giorni. Verde: tutte pagate / in pagamento o con
// scadenza più lontana. Grigio: nessuna fattura emessa.
function invoiceLight(g: Group, todayISO: string): { light: Light; text: string; title: string } {
  const posted = (g.invoices || []).filter((i) => i.state === "posted" && !i.is_credit_note && i.amount > 0);
  if (!posted.length) return { light: "gray", text: "—", title: "Nessuna fattura emessa" };
  const open = posted.filter((i) => i.payment_state === "not_paid" || i.payment_state === "partial");
  let red = 0;
  let amber = 0;
  for (const i of open) {
    if (!i.due_date) continue;
    const late = daysBetween(i.due_date, todayISO); // >0 = giorni di ritardo
    if (late > 5) red += i.amount;
    else if (late >= -10) amber += i.amount;
  }
  if (red) return { light: "red", text: fmtEUR(red), title: `Fatture scadute da più di 5 giorni: ${fmtEUR(red)}` };
  if (amber) return { light: "amber", text: fmtEUR(amber), title: `Fatture scadute da max 5 giorni o in scadenza entro 10 giorni: ${fmtEUR(amber)}` };
  return { light: "green", text: open.length ? "in regola" : "pagate", title: open.length ? "Fatture non ancora in scadenza" : "Tutte le fatture pagate o in pagamento" };
}

function metricsOf(g: Group, todayISO: string): Metrics {
  const fcDays = (g.act_days || 0) + (g.plan_days || 0);
  const fcAvg = fcDays ? g.fc_rev / fcDays : null;
  const overdue = overdueMilestones(g, todayISO).length;
  const bar = daysBarInfo(g);
  const hasMilestones = (g.milestones || []).some((x) => !!x.deadline);
  const inv = invoiceLight(g, todayISO);
  return {
    fcDays,
    fcAvg,
    overdue,
    alertCount: getAlerts(g).length + (overdue > 0 ? 1 : 0),
    milestoneLight: overdue > 0 ? "red" : hasMilestones ? "green" : "gray",
    daysLight: bar.className === "good" ? "green" : bar.className === "warning" ? "amber" : bar.className === "critical" ? "red" : "gray",
    valueLight: inv.light,
    valueText: inv.text,
    valueTitle: inv.title,
    rateLight: fcAvg == null ? "gray" : fcAvg < LOW_REVENUE_THRESHOLD ? "red" : "green",
  };
}

type Row = PortfolioRow & { extended?: boolean };

// Valori della scheda estesi a tutti gli ordini collegati (dati dal
// 10/12/2026). Le schede di assistenza (PL Debora) restano come sono.
function extendRow(r: PortfolioRow): Row {
  const det = r.group.so_lines;
  const ext = det && !Array.isArray(det) ? det.ext : undefined;
  if (!ext || isAssistenzaPl(r.plName)) return r;
  const g = r.group;
  const val = (i: Group["invoices"][number]) => (i.share ?? i.amount) * (i.is_credit_note ? -1 : 1);
  const posted = ext.invoices.filter((i) => i.state === "posted");
  const drafts = ext.invoices.filter((i) => i.state === "draft");
  const act = posted.reduce((a, i) => a + val(i), 0);
  const draft = drafts.reduce((a, i) => a + val(i), 0);
  let monthly = r.monthlyDays;
  let other = 0;
  for (const byM of Object.values(ext.other_days)) {
    monthly = addMonths(monthly, byM);
    other += Object.values(byM).reduce((a, d) => a + d, 0);
  }
  const sumAmt = (list: Group["invoices"]) => list.reduce((a, i) => a + (i.is_credit_note ? -i.amount : i.amount), 0);
  const overdue = ext.invoices.filter((i) => i.is_overdue);
  return {
    ...r,
    extended: true,
    monthlyDays: monthly,
    group: {
      ...g,
      invoices: ext.invoices,
      invoiced_total: sumAmt(posted),
      draft_total: sumAmt(drafts),
      paid_total: sumAmt(posted.filter((i) => i.is_credit_note || ["paid", "in_payment"].includes(i.payment_state))),
      overdue_total: overdue.reduce((a, i) => a + i.amount, 0),
      overdue_count: overdue.length,
      act_rev: act,
      draft_rev: draft,
      act_days: g.act_days + other,
      prop_price: ext.prop_price || g.prop_price,
      prop_days: ext.prop_days || g.prop_days,
      fc_rev: act + draft + (g.fc_consuntivi || 0),
    },
  };
}

// Quanto contato due volte sommando le schede visibili: fatture uguali in più
// schede estese, giornate di altri progetti già contate (nella loro scheda o
// in un'altra scheda estesa), ordini la cui baseline è in più schede.
function duplicatesOf(rows: Row[], year: number | null) {
  const y = year ? String(year) : null;
  const out = { posted: 0, draft: 0, days: 0, propPrice: 0, propDays: 0 };
  const shownIds = new Set(rows.flatMap((r) => r.group.ids || [r.group.id]));
  const seenInv = new Set<number>();
  const seenDay = new Set<string>();
  const seenOrder = new Set<number>();
  for (const r of rows) {
    if (!r.extended) continue;
    const det = r.group.so_lines as SoDetail;
    const ext = det.ext!;
    for (const i of r.group.invoices) {
      if (i.id == null) continue;
      if (seenInv.has(i.id)) {
        const v = (i.share ?? i.amount) * (i.is_credit_note ? -1 : 1);
        if (i.state === "posted") out.posted += v;
        else out.draft += v;
      } else seenInv.add(i.id);
    }
    for (const [pid, byM] of Object.entries(ext.other_days)) {
      const counted = shownIds.has(Number(pid));
      for (const [m, d] of Object.entries(byM)) {
        if (y && !m.startsWith(y)) continue;
        const k = pid + "|" + m;
        if (counted || seenDay.has(k)) out.days += d;
        else seenDay.add(k);
      }
    }
    // baseline: con un anno scelto la scheda la ripartisce in proporzione
    const f = ext.prop_price ? r.group.prop_price / ext.prop_price : 1;
    const fd = ext.prop_days ? r.group.prop_days / ext.prop_days : 1;
    for (const o of det.orders) {
      if (o.id == null || o.live === false) continue;
      if (seenOrder.has(o.id)) {
        out.propPrice += o.baseline * f;
        out.propDays += o.baseline_days * fd;
      } else seenOrder.add(o.id);
    }
  }
  return out;
}

export default function NewPortfolioClient({
  rows,
  canPickAnyPl,
  initialPl,
  todayISO,
  analysisNoteByGroupId,
}: {
  rows: PortfolioRow[];
  canPickAnyPl: boolean;
  initialPl: string;
  todayISO: string;
  analysisNoteByGroupId: Record<number, string>;
}) {
  // Più Project Leader e più clienti insieme; lista vuota = tutti
  const [pls, setPls] = useState<string[]>(initialPl ? [initialPl] : []);
  const [clients, setClients] = useState<string[]>([]);
  const [showActive, setShowActive] = useState(true);
  const [showCompleted, setShowCompleted] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [withAssistenza, setWithAssistenza] = useState(false);
  // null = intera vita dei progetti; un anno = ore e ricavi di quell'anno
  const [year, setYear] = useState<number | null>(null);
  const [open, setOpen] = useState<Set<number>>(new Set());

  // Ogni scheda (non di assistenza) comprende tutti gli ordini collegati alle
  // voci d'ordine dei suoi lavori: tutte le loro fatture, la loro baseline e
  // anche le giornate spese da altri progetti su quelle voci.
  const base = useMemo(() => rows.filter((r) => !isInternal(r.group)).map(extendRow), [rows]);

  const plOptions = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of base) if (r.group.active && r.group.stage !== "Completato") m.set(r.plName, (m.get(r.plName) || 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "it"));
  }, [base]);

  const stageOk = (g: Group) =>
    g.active ? (g.stage === "Completato" ? showCompleted : showActive) : showArchived;

  // Perimetro PL (+ assistenza) e fase: da qui si ricavano i clienti
  const scoped = useMemo(
    () =>
      base.filter((r) => {
        if (pls.length) {
          if (!pls.includes(r.plName)) return false;
        } else if (!withAssistenza && isAssistenzaPl(r.plName)) return false;
        return stageOk(r.group);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base, pls, withAssistenza, showActive, showCompleted, showArchived]
  );

  const clientOptions = useMemo(
    () => [...new Set(scoped.map((r) => clientNameOf(r.group.partner) || "—"))].sort((a, b) => a.localeCompare(b, "it")),
    [scoped]
  );
  const activeClients = useMemo(() => clients.filter((c) => clientOptions.includes(c)), [clients, clientOptions]);

  // Con "Con ore assistenza" si rimettono nelle schede ore e canoni dei
  // progetti di assistenza agganciati; i canoni no se lo stesso ordine è già
  // contato in una scheda di assistenza mostrata (evita il doppio conteggio).
  const visible = useMemo(() => {
    const list = scoped.filter((r) => !activeClients.length || activeClients.includes(clientNameOf(r.group.partner) || "—"));
    if (!withAssistenza) return list;
    const assOrders = new Set(list.filter((r) => isAssistenzaPl(r.plName)).flatMap((r) => r.group.sale_orders.map((s) => s.name)));
    return list.map((r) => {
      const x = r.group.assistenza_excluded;
      if (!x || x.included) return r;
      const g = r.group;
      const revCounted = g.sale_orders.some((s) => assOrders.has(s.name)) && !isAssistenzaPl(r.plName);
      const rev = revCounted ? 0 : x.revenue;
      const draft = revCounted ? 0 : x.draft;
      const spent = { ...(g.spent_by_resource || {}) };
      for (const [name, byMonth] of Object.entries(x.by_resource || {})) spent[name] = addMonths(spent[name], byMonth);
      return {
        ...r,
        monthlyDays: addMonths(r.monthlyDays, x.monthly),
        group: {
          ...g,
          act_days: g.act_days + x.days,
          act_rev: g.act_rev + rev,
          draft_rev: (g.draft_rev || 0) + draft,
          fc_rev: g.fc_rev + rev + draft,
          spent_by_resource: spent,
          assistenza_excluded: { ...x, included: true },
        },
      };
    });
  }, [scoped, activeClients, withAssistenza]);

  // Anni selezionabili: dall'inizio del progetto più vecchio all'anno in corso
  const currentYear = Number(todayISO.slice(0, 4));
  const years = useMemo(() => {
    const first = base.reduce((min, r) => {
      const y = r.group.date_start ? Number(r.group.date_start.slice(0, 4)) : currentYear;
      return Math.min(min, y);
    }, currentYear);
    const out: number[] = [];
    for (let y = currentYear; y >= Math.max(first, currentYear - 5); y--) out.push(y);
    return out;
  }, [base, currentYear]);

  // Con un anno scelto: giornate spese e ricavi actual/bozza esatti di
  // quell'anno (foglio ore mensile e fatture, con la quota della scheda);
  // giornate ordinate, baseline e forecast ripartiti in proporzione alle
  // giornate spese nell'anno (non hanno una data). Restano solo i progetti
  // con giornate, fatture o pianificazione in quell'anno.
  const shown = useMemo(() => {
    if (!year) return visible;
    const inYear = (d: string | null) => !!d && d.slice(0, 4) === String(year);
    return visible
      .map((r) => {
        const m = computeYearScopedMetrics(r.group, r.monthlyDays, year);
        const invoices = (r.group.invoices || []).filter((i) => inYear(i.date));
        return {
          ...r,
          group: {
            ...r.group,
            prop_days: m.propDays,
            prop_price: m.propPrice,
            act_days: m.actDays,
            act_rev: m.actRev,
            draft_rev: m.draftRev,
            plan_days: m.planDays,
            fc_rev: m.fcRev,
            invoices,
          },
        };
      })
      .filter((r) => r.group.act_days > 0.01 || r.group.invoices.length > 0 || r.group.plan_days > 0.01);
  }, [visible, year]);

  const enriched = useMemo(
    () =>
      shown
        .map((r) => ({ ...r, m: metricsOf(r.group, todayISO) }))
        .sort((a, b) => b.m.alertCount - a.m.alertCount || (b.group.fc_rev || 0) - (a.group.fc_rev || 0)),
    [shown, todayISO]
  );

  const totals = useMemo(() => {
    const s = (f: (g: Group) => number) => shown.reduce((a, r) => a + (f(r.group) || 0), 0);
    // La stessa fattura, giornata o ordine può stare in più schede visibili:
    // nei KPI in alto conta una volta sola.
    const dup = duplicatesOf(shown, year);
    const propDays = s((g) => g.prop_days) - dup.propDays;
    const propPrice = s((g) => g.prop_price) - dup.propPrice;
    const actDays = s((g) => g.act_days) - dup.days;
    const actRev = s((g) => g.act_rev) - dup.posted;
    const fcRev = s((g) => g.fc_rev) - dup.posted - dup.draft;
    const fcDays = s((g) => g.act_days + g.plan_days) - dup.days;
    return {
      propDays,
      propPrice,
      actDays,
      actRev,
      fcRev,
      fcDays,
      omaggio: s((g) => g.omaggio_days),
      sospese: s((g) => g.sospese_days),
      alertProjects: enriched.filter((r) => r.m.alertCount > 0).length,
    };
  }, [shown, enriched, year]);

  const counts = useMemo(() => {
    const inPl = base.filter((r) => (pls.length ? pls.includes(r.plName) : withAssistenza || !isAssistenzaPl(r.plName)));
    return {
      active: inPl.filter((r) => r.group.active && r.group.stage !== "Completato").length,
      completed: inPl.filter((r) => r.group.active && r.group.stage === "Completato").length,
      archived: inPl.filter((r) => !r.group.active).length,
      assistenza: base.filter((r) => isAssistenzaPl(r.plName) && stageOk(r.group)).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, pls, withAssistenza, showActive, showCompleted, showArchived]);

  const toggleOpen = (id: number, forceOpen = false) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id) && !forceOpen) next.delete(id);
      else next.add(id);
      return next;
    });
  const jumpTo = (id: number) => {
    toggleOpen(id, true);
    requestAnimationFrame(() => document.getElementById(`prj-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const avg = (rev: number, days: number) => (days ? rev / days : null);
  const fcAvg = avg(totals.fcRev, totals.fcDays);
  const daysRatio = totals.propDays ? totals.actDays / totals.propDays : null;

  return (
    <div className="min-w-0 rounded-2xl bg-[#faf6fc] p-3 text-[#1d1430] sm:p-4">
      {/* Intestazione */}
      <header className="rounded-2xl bg-gradient-to-r from-violet-800 via-fuchsia-700 to-pink-500 px-5 py-5 text-white shadow-lg shadow-fuchsia-200">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-pink-100">Digiduu</div>
            <h1 className="mt-1 text-2xl font-bold">Portfolio Progetti Digiduu</h1>
            <p className="mt-1 max-w-2xl text-sm text-pink-50/90">
              Progetti padre per Project Leader e cliente. Esclusi i progetti con tag &quot;Progetti Interni&quot;.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canPickAnyPl ? (
              <MultiSelect
                label="Project Leader"
                allLabel="Tutti i Project Leader"
                options={plOptions.map(([name, n]) => ({ value: name, label: `${name} (${n})${isAssistenzaPl(name) ? " · assistenza" : ""}` }))}
                selected={pls}
                onChange={setPls}
              />
            ) : (
              <span className="rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold">{pls[0] || "Il mio portfolio"}</span>
            )}
            <MultiSelect
              label="Cliente"
              allLabel={`Tutti i clienti (${clientOptions.length})`}
              options={clientOptions.map((c) => ({ value: c, label: c }))}
              selected={activeClients}
              onChange={setClients}
            />
          </div>
        </div>
      </header>

      {/* Filtri */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Chip on={showActive} onClick={() => setShowActive((v) => !v)}>
          Attivi · da fare e in corso ({counts.active})
        </Chip>
        <Chip on={showCompleted} onClick={() => setShowCompleted((v) => !v)}>
          Completati ({counts.completed})
        </Chip>
        <Chip on={showArchived} onClick={() => setShowArchived((v) => !v)}>
          Archiviati ({counts.archived})
        </Chip>
        <span className="mx-1 h-5 w-px bg-violet-200" aria-hidden />
        <Chip on={withAssistenza} onClick={() => setWithAssistenza((v) => !v)} pink>
          CON ORE ASSISTENZA
        </Chip>
        <span className="text-xs text-[#80779a]">
          {withAssistenza
            ? `inclusi i progetti di Debora (${counts.assistenza}) e le ore/canoni di assistenza nelle schede`
            : "senza i progetti di Debora e senza ore/canoni di assistenza nelle schede"}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold uppercase tracking-wide text-violet-700">Anno</span>
        <div className="inline-flex rounded-full border border-violet-200 bg-white p-0.5">
          {[null, ...years].map((y) => (
            <button
              key={y ?? "tutti"}
              type="button"
              onClick={() => setYear(y)}
              aria-pressed={year === y}
              className={`rounded-full px-3 py-1 text-xs font-bold ${year === y ? "bg-violet-700 text-white" : "text-violet-800 hover:text-pink-700"}`}
            >
              {y ?? "Tutti"}
            </button>
          ))}
        </div>
        {year && (
          <span className="text-xs text-[#80779a]">
            Dati del {year}: giornate spese e ricavi actual/bozza esatti; giornate ordinate, baseline e forecast ripartiti in
            proporzione alle giornate spese nell&apos;anno. Omaggio/sospese restano sull&apos;intera vita.
          </span>
        )}
      </div>

      {/* KPI + elenco compatto */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:col-span-7">
          <KpiCard label="Giornate spese / ordinate">
            <div className="text-2xl font-bold tabular-nums">
              {fmtDays(totals.actDays)} <span className="text-[#80779a]">/ {totals.propDays ? fmtDays(totals.propDays) : "—"} gg</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-violet-100">
              <div
                className={`h-full rounded-full ${daysRatio != null && daysRatio > 1 ? "bg-rose-600" : "bg-gradient-to-r from-violet-600 to-pink-500"}`}
                style={{ width: `${Math.min((daysRatio ?? 0) * 100, 100)}%` }}
              />
            </div>
            <div className={`mt-1 text-xs ${daysRatio != null && daysRatio > 1 ? "font-bold text-rose-700" : "text-[#80779a]"}`}>
              {daysRatio != null ? `${Math.round(daysRatio * 100)}% delle giornate ordinate` : "giornate ordinate non indicate"}
            </div>
          </KpiCard>
          <KpiCard label="Ricavi baseline">
            <Money value={totals.propPrice} />
            <AvgLine value={avg(totals.propPrice, totals.propDays)} />
          </KpiCard>
          <KpiCard label="Ricavi actual">
            <Money value={totals.actRev} />
            <AvgLine value={avg(totals.actRev, totals.actDays)} />
          </KpiCard>
          <KpiCard label="Ricavi forecast" highlight>
            <Money value={totals.fcRev} />
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className={`text-3xl font-bold tabular-nums ${fcAvg == null ? "text-[#80779a]" : fcAvg < LOW_REVENUE_THRESHOLD ? "text-rose-600" : "text-emerald-600"}`}
              >
                {fcAvg == null ? "—" : `${Math.round(fcAvg).toLocaleString("it-IT")} €/gg`}
              </span>
            </div>
            <div className="text-xs text-[#80779a]">ricavo medio a finire · soglia {LOW_REVENUE_THRESHOLD} €/gg</div>
          </KpiCard>
          <KpiCard label="Progetti con alert">
            <div className={`text-3xl font-bold tabular-nums ${totals.alertProjects ? "text-rose-600" : "text-emerald-600"}`}>
              {totals.alertProjects}
              <span className="ml-1 text-base font-semibold text-[#80779a]">su {shown.length}</span>
            </div>
            <div className="text-xs text-[#80779a]">giornate sforate · milestone scadute · SAL/certificato assenti</div>
          </KpiCard>
          <KpiCard label="Omaggio – sospese">
            <div className="text-2xl font-bold tabular-nums">
              {fmtDays(totals.omaggio)} <span className="text-[#80779a]">–</span> {fmtDays(totals.sospese)} <span className="text-base text-[#80779a]">gg</span>
            </div>
            <div className="text-xs text-[#80779a]">
              {fmtDays(totals.omaggio * 8)} ore omaggio – <b className="text-[#1d1430]">{fmtDays(totals.sospese * 8)} ore sospese</b>
            </div>
          </KpiCard>
        </div>

        <div className="overflow-hidden rounded-2xl border border-violet-100 bg-white shadow-sm xl:col-span-5">
          <div className="flex items-center justify-between bg-gradient-to-r from-violet-50 to-pink-50 px-4 py-2.5">
            <span className="text-sm font-bold">Progetti</span>
            <span className="text-xs text-[#80779a]">{enriched.length} · clic per aprire la scheda</span>
          </div>
          <div className="max-h-[430px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-white text-[10.5px] uppercase tracking-wide text-[#80779a]">
                <tr className="border-b border-violet-100">
                  <th className="px-3 py-2 text-left font-semibold">Progetto</th>
                  <th className="px-2 py-2 text-center font-semibold">Milestone</th>
                  <th className="px-2 py-2 text-center font-semibold">Valore</th>
                  <th className="px-2 py-2 text-center font-semibold">Ricavo medio</th>
                </tr>
              </thead>
              <tbody>
                {enriched.map(({ group: g, m }) => (
                  <tr key={g.id} onClick={() => jumpTo(g.id)} className="cursor-pointer border-b border-violet-50 hover:bg-pink-50/60">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5 font-semibold leading-tight">
                        <span className="line-clamp-1">{g.name}</span>
                        {m.alertCount > 0 && (
                          <span className="shrink-0 rounded-full bg-rose-100 px-1.5 text-[10px] font-bold text-rose-700" title="Alert">
                            ⚠ {m.alertCount}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#80779a]">{clientNameOf(g.partner) || "—"}</div>
                    </td>
                    <td className="px-2 py-2 text-center">
                      <Dot light={m.milestoneLight} title={m.overdue ? `${m.overdue} milestone scadute` : m.milestoneLight === "gray" ? "Nessuna milestone con data" : "Nessuna milestone scaduta"} />
                    </td>
                    <td className="px-2 py-2 text-center">
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs tabular-nums" title={m.valueTitle}>
                        <Dot light={m.valueLight} />
                        {m.valueText}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-center">
                      <span className="inline-flex items-center gap-1.5 text-xs tabular-nums" title="Ricavo medio a finire (forecast)">
                        <Dot light={m.rateLight} />
                        {m.fcAvg != null ? `${Math.round(m.fcAvg).toLocaleString("it-IT")} €` : "—"}
                      </span>
                    </td>
                  </tr>
                ))}
                {!enriched.length && (
                  <tr>
                    <td colSpan={4} className="px-3 py-8 text-center text-sm text-[#80779a]">
                      Nessun progetto con questi filtri.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-violet-50 px-4 py-2 text-[10.5px] text-[#80779a]">
            <span className="inline-flex items-center gap-1"><Dot light="green" /> ok / fatture pagate</span>
            <span className="inline-flex items-center gap-1"><Dot light="amber" /> fattura scaduta ≤ 5 gg o in scadenza entro 10 gg</span>
            <span className="inline-flex items-center gap-1"><Dot light="red" /> milestone scaduta · fattura scaduta &gt; 5 gg · &lt; 700 €/gg</span>
            <span className="inline-flex items-center gap-1"><Dot light="gray" /> dato assente</span>
          </div>
        </div>
      </div>

      {/* Schede progetto */}
      <div className="mt-6 space-y-3">
        {enriched.map(({ group: g, plName, monthlyDays, m }) => (
          <ProjectCard
            key={g.id}
            g={g}
            plName={plName}
            monthlyDays={monthlyDays}
            m={m}
            todayISO={todayISO}
            year={year}
            note={analysisNoteByGroupId[g.id]}
            open={open.has(g.id)}
            onToggle={() => toggleOpen(g.id)}
          />
        ))}
      </div>
    </div>
  );
}

function ProjectCard({
  g,
  plName,
  monthlyDays,
  m,
  todayISO,
  year,
  note,
  open,
  onToggle,
}: {
  g: Group;
  plName: string;
  monthlyDays: Record<string, number>;
  m: Metrics;
  todayISO: string;
  year: number | null;
  note?: string;
  open: boolean;
  onToggle: () => void;
}) {
  const [showMonths, setShowMonths] = useState(false);
  const [showRevenue, setShowRevenue] = useState(false);
  const status = g.update_status ? UPDATE_STATUS[g.update_status] : null;
  return (
    <section id={`prj-${g.id}`} className={`scroll-mt-4 overflow-hidden rounded-2xl border bg-white shadow-sm ${open ? "border-fuchsia-300 shadow-fuchsia-100" : "border-violet-100"}`}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-pink-50/40">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${open ? "bg-fuchsia-600 text-white" : "bg-violet-100 text-violet-700"}`}>
          {open ? "−" : "+"}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 font-bold">
            {status && <span className={`inline-block h-2.5 w-2.5 rounded-full ${status.dot}`} title={`Stato Odoo: ${status.label}`} />}
            {g.name}
            {m.alertCount > 0 && <span className="rounded-full bg-rose-100 px-2 text-[11px] font-bold text-rose-700">⚠ {m.alertCount}</span>}
          </div>
          <div className="text-xs text-[#80779a]">
            {clientNameOf(g.partner) || "—"} · PL {plName} · {g.stage}
            {!g.active ? " · archiviato" : ""}
          </div>
        </div>
        <MiniStat label="gg spese/ord." value={`${fmtDays(g.act_days)} / ${g.prop_days ? fmtDays(g.prop_days) : "—"}`} light={m.daysLight} />
        <MiniStat label="ricavo medio a finire" value={m.fcAvg != null ? `${Math.round(m.fcAvg).toLocaleString("it-IT")} €/gg` : "—"} light={m.rateLight} />
      </button>

      {open && (
        <div className="space-y-4 border-t border-violet-100 bg-[#fdfbfe] px-4 py-4">
          <AlertsBox g={g} todayISO={todayISO} note={note} />
          <GroupDetail
            group={g}
            highlightKpis
            planningFromMonthStart
            spentByMonth={monthlyDays}
            currentMonth={todayISO.slice(0, 7)}
            milestonesFirst
            todayISO={todayISO}
            numberedSections
            hideNotes
            collapsibleInvoices
            afterCashflow={
              <div>
                <div className="flex flex-wrap gap-2">
                  <ExplodeButton on={showMonths} onClick={() => setShowMonths((v) => !v)}>
                    {showMonths ? "▾ Chiudi andamento mensile" : "▸ Esplodi andamento mensile: ricavo medio / gg spese / cumulato"}
                  </ExplodeButton>
                  <ExplodeButton on={showRevenue} onClick={() => setShowRevenue((v) => !v)}>
                    {showRevenue ? "▾ Chiudi dettaglio ricavi" : "▸ Esplodi dettaglio ricavi"}
                  </ExplodeButton>
                </div>
                {showMonths && <MonthsStrip g={g} monthlyDays={monthlyDays} todayISO={todayISO} year={year} />}
                {showRevenue && <RevenueByLine g={g} year={year} />}
              </div>
            }
          />
        </div>
      )}
    </section>
  );
}

function ExplodeButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={on}
      className={`rounded-full px-4 py-2 text-xs font-bold shadow-sm ${on ? "bg-fuchsia-600 text-white" : "bg-gradient-to-r from-violet-600 to-pink-500 text-white hover:opacity-90"}`}
    >
      {children}
    </button>
  );
}

function RateValue({ value }: { value: number | null }) {
  if (value == null) return <span className="text-[#80779a]">—</span>;
  return (
    <span className={`font-bold ${value < LOW_REVENUE_THRESHOLD ? "text-rose-600" : "text-emerald-600"}`}>
      {Math.round(value).toLocaleString("it-IT")} €/gg
    </span>
  );
}

// Dettaglio ricavi per ordine e voce d'ordine, dal punto di vista del
// progetto: tutti gli ordini delle voci dei suoi lavori, con le fatture di
// ogni voce confrontate con le giornate spese dal progetto su quella voce
// (e da altri progetti sulla stessa voce). Con un anno scelto: fatture e
// giornate di quell'anno.
function RevenueByLine({ g, year }: { g: Group; year: number | null }) {
  const [openRow, setOpenRow] = useState<string | null>(null);
  const raw = g.so_lines;
  if (!raw)
    return (
      <p className="mt-3 rounded-xl border border-violet-100 bg-white px-4 py-3 text-sm text-[#80779a]">
        Dettaglio per voce d&apos;ordine non ancora disponibile per questi dati: arriva con il prossimo aggiornamento.
      </p>
    );
  // Dati vecchi (solo elenco di voci) o nuovi (ordini + voci con ore per progetto)
  const detail: SoDetail = Array.isArray(raw)
    ? { orders: [...new Set(raw.map((l) => l.order || "—"))].map((name) => ({ name, baseline: 0, baseline_days: 0, amount: 0, counted: true })), lines: raw }
    : raw;
  if (!detail.lines.length)
    return (
      <p className="mt-3 rounded-xl border border-violet-100 bg-white px-4 py-3 text-sm text-[#80779a]">
        Nessuna voce d&apos;ordine collegata ai lavori di questo progetto.
      </p>
    );
  const y = year ? String(year) : null;
  const inYear = (d: string | null) => !y || (!!d && d.startsWith(y));
  const daysIn = (m: Record<string, number> | undefined, fallback: number) =>
    !y ? fallback : Object.entries(m || {}).reduce((a, [k, v]) => (k.startsWith(y) ? a + v : a), 0);
  const rows = detail.lines.map((l) => {
    const inv = l.invoices.filter((i) => inYear(i.date));
    const invoiced = inv.filter((i) => i.state === "posted").reduce((a, i) => a + i.amount, 0);
    const draft = inv.filter((i) => i.state === "draft").reduce((a, i) => a + i.amount, 0);
    // Giornate spese sulla voce da tutti i progetti
    const all = l.days_here != null ? daysIn(l.all_m, l.days_here + (l.days_other || 0)) : y ? 0 : l.days || 0;
    return { l, inv, invoiced, draft, all };
  });
  const shown = rows.filter((r) => r.invoiced || r.draft || r.all > 0.01 || (!y && r.l.ordered));
  const rate = (rev: number, days: number) => (days > 0.01 ? rev / days : null);
  const sumOf = (list: typeof rows) =>
    list.reduce((a, r) => ({ ordered: a.ordered + r.l.ordered, invoiced: a.invoiced + r.invoiced, draft: a.draft + r.draft, all: a.all + r.all }), {
      ordered: 0,
      invoiced: 0,
      draft: 0,
      all: 0,
    });
  const tot = sumOf(shown);
  const num = "whitespace-nowrap px-2 py-1.5 text-right tabular-nums";
  return (
    <div className="mt-3 overflow-x-auto rounded-xl border border-violet-100 bg-white">
      <table className="w-full min-w-[860px] text-xs">
        <thead className="bg-gradient-to-r from-violet-50 to-pink-50 text-[10.5px] uppercase tracking-wide text-[#80779a]">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">Ordine / voce d&apos;ordine</th>
            <th className="px-2 py-2 text-right font-semibold">Ordinato</th>
            <th className="px-2 py-2 text-right font-semibold">Fatturato</th>
            <th className="px-2 py-2 text-right font-semibold">In bozza</th>
            <th className="px-2 py-2 text-right font-semibold" title="Giornate a foglio ore spese sulla voce da tutti i progetti">
              GG spese
            </th>
            <th className="px-2 py-2 text-right font-semibold" title="(Fatturato + bozza) ÷ tutte le giornate spese sulla voce">
              Ricavo medio
            </th>
            <th className="px-3 py-2 text-left font-semibold">Ultima fattura</th>
          </tr>
        </thead>
        <tbody>
          {detail.orders.map((o) => {
            const list = shown.filter((r) => (r.l.order || "—") === o.name);
            if (!list.length) return null;
            const t = sumOf(list);
            return (
              <Fragment key={o.name}>
                <tr className="border-t-2 border-violet-100 bg-violet-50/60 font-bold">
                  <td className="px-3 py-2">
                    {o.name}
                    {o.baseline ? <span className="ml-2 font-normal text-[#534a66]">baseline {fmtEUR(o.baseline)}</span> : null}
                    {o.baseline_days ? <span className="ml-1 font-normal text-[#534a66]">· {fmtDays(o.baseline_days)} gg</span> : null}
                  </td>
                  <td className={num}>{fmtEUR(t.ordered)}</td>
                  <td className={num}>{fmtEUR(t.invoiced)}</td>
                  <td className={`${num} text-sky-700`}>{t.draft ? fmtEUR(t.draft) : "—"}</td>
                  <td className={num}>{fmtDays(t.all)}</td>
                  <td className={num}>
                    <RateValue value={rate(t.invoiced + t.draft, t.all)} />
                  </td>
                  <td />
                </tr>
                {list.map((r) => {
                  const key = `${o.name}|${r.l.name}|${r.l.ordered}`;
                  const last = r.inv.length ? r.inv[r.inv.length - 1] : null;
                  const isOpen = openRow === key;
                  const clickable = r.inv.length > 0;
                  return (
                    <Fragment key={key}>
                      <tr
                        onClick={() => clickable && setOpenRow(isOpen ? null : key)}
                        className={`border-t border-violet-50 ${clickable ? "cursor-pointer hover:bg-pink-50/50" : ""} ${isOpen ? "bg-pink-50/60" : ""}`}
                      >
                        <td className="py-1.5 pl-6 pr-3">
                          {clickable && <span className="mr-1 text-[#80779a]">{isOpen ? "▾" : "▸"}</span>}
                          {r.l.name || "—"}
                          {r.l.canone && <span className="ml-1.5 rounded-full bg-violet-100 px-1.5 text-[10px] font-semibold text-violet-700">canone</span>}
                        </td>
                        <td className={num}>{fmtEUR(r.l.ordered)}</td>
                        <td className={`${num} font-semibold`}>{fmtEUR(r.invoiced)}</td>
                        <td className={`${num} text-sky-700`}>{r.draft ? fmtEUR(r.draft) : "—"}</td>
                        <td className={num}>{r.all > 0.01 ? fmtDays(r.all) : "—"}</td>
                        <td className={num}>
                          <RateValue value={rate(r.invoiced + r.draft, r.all)} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-[#534a66]">
                          {last ? `${last.number || "bozza"} · ${fmtDate(last.date)} · ${fmtEUR(last.amount)}` : "—"}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-pink-50/40">
                          <td colSpan={7} className="px-6 pb-2">
                            <div className="flex flex-wrap gap-1.5">
                              {r.inv.map((inv, k) => (
                                <span
                                  key={k}
                                  className={`rounded-full border px-2 py-0.5 tabular-nums ${
                                    inv.state === "draft"
                                      ? "border-sky-200 bg-sky-50 text-sky-700"
                                      : inv.amount < 0
                                        ? "border-rose-200 bg-rose-50 text-rose-700"
                                        : "border-violet-200 bg-white text-violet-800"
                                  }`}
                                >
                                  {inv.number || "bozza"} · {fmtDate(inv.date)} · {fmtEUR(inv.amount)}
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </Fragment>
            );
          })}
        </tbody>
        <tfoot className="border-t-2 border-violet-200 font-bold">
          <tr>
            <td className="px-3 py-2">Totale{y ? ` ${y}` : ""}</td>
            <td className={num}>{fmtEUR(tot.ordered)}</td>
            <td className={num}>{fmtEUR(tot.invoiced)}</td>
            <td className={`${num} text-sky-700`}>{tot.draft ? fmtEUR(tot.draft) : "—"}</td>
            <td className={num}>{fmtDays(tot.all)}</td>
            <td className={num}>
              <RateValue value={rate(tot.invoiced + tot.draft, tot.all)} />
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
      <p className="border-t border-violet-50 px-3 py-2 text-[11px] text-[#80779a]">
        Tutti gli ordini collegati alle voci d&apos;ordine dei lavori di questo progetto. GG spese = ore a foglio ore ÷ 8 registrate
        sulla voce da tutti i progetti; ricavo medio = (fatturato + bozza) ÷ GG spese.
        Tutti questi ordini entrano nei valori della scheda; nei KPI in alto ogni fattura, giornata e ordine conta una volta sola. Clic su
        una voce per vedere le sue fatture.
      </p>
    </div>
  );
}

// Andamento mese per mese del progetto (stesse celle della pagina attuale).
function MonthsStrip({ g, monthlyDays, todayISO, year }: { g: Group; monthlyDays: Record<string, number>; todayISO: string; year: number | null }) {
  const cal = buildMonthlyCalendarForGroup(g, monthlyDays, todayISO, year ? { yearFilter: year } : undefined);
  return (
    <div className="mt-3 overflow-x-auto rounded-xl border border-violet-100 bg-white p-2">
      <div className="flex min-w-max">
        {cal.columns.map((c) => (
          <div key={c.month} className="flex flex-col">
            <div className={`px-1.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wide ${c.isCurrent ? "text-fuchsia-700" : "text-[#80779a]"}`}>
              {c.isFutureBucket ? `da ${fmtMonth(c.month)}` : fmtMonth(c.month)}
              {c.isCurrent ? " · in corso" : ""}
            </div>
            <MonthCell column={c} />
          </div>
        ))}
      </div>
    </div>
  );
}

// Tutti gli alert e le note del progetto raggruppati in un unico riquadro.
function AlertsBox({ g, todayISO, note }: { g: Group; todayISO: string; note?: string }) {
  const items: { tone: "red" | "amber" | "blue" | "violet" | "orange"; text: ReactNode }[] = [];
  const overdue = overdueMilestones(g, todayISO);
  if (overdue.length)
    items.push({ tone: "red", text: <><b>Milestone scadute:</b> {overdue.map((x) => `${x.name} (${fmtDate(x.deadline)})`).join(" · ")}</> });
  for (const a of getAlerts(g)) items.push({ tone: a.key === "sforamento" ? "red" : "amber", text: <><b>{a.label}:</b> {a.detail}</> });
  if (g.act_rev === 0 && g.act_days > 0) items.push({ tone: "amber", text: "Giornate registrate ma nessun ricavo actual ancora confermato" });
  for (const c of getDataChecks(g, todayISO).filter((c) => c.key !== "milestone-scadute")) items.push({ tone: "blue", text: c.label });
  if (note) items.push({ tone: "orange", text: <><b>Nota di analisi:</b> {note}</> });
  const x = g.assistenza_excluded;
  if (x)
    items.push({
      tone: "violet",
      text: (
        <>
          <b>Assistenza {x.included ? "inclusa" : "esclusa"}:</b> {fmtDays(x.days)} gg
          {x.revenue || x.draft ? ` · canoni ${fmtEUR(x.revenue)} fatturati${x.draft ? ` + ${fmtEUR(x.draft)} in bozza` : ""}` : ""} —{" "}
          {x.projects.length ? x.projects.join(", ") : "canone nell’ordine del progetto"}
        </>
      ),
    });
  if (g.fc_consuntivi)
    items.push({ tone: "amber", text: <><b>Forecast con previsioni da consuntivi:</b> {fmtEUR(g.fc_consuntivi)}</> });
  if (g.baseline_excluded.length)
    items.push({ tone: "blue", text: `Baseline contata una sola volta: ${g.baseline_excluded.join(", ")} condivide l'ordine con un altro conto del gruppo` });
  if (g.omaggio_days || g.sospese_days)
    items.push({
      tone: "violet",
      text: (
        <>
          Omaggio – sospese: {fmtDays(g.omaggio_days)} gg ({fmtDays(g.omaggio_days * 8)} ore) – <b>{fmtDays(g.sospese_days)} gg ({fmtDays(g.sospese_days * 8)} ore sospese)</b>
        </>
      ),
    });

  if (!items.length)
    return <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-700">✓ Nessun alert su questo progetto</div>;

  const toneCls = {
    red: "bg-rose-500",
    amber: "bg-amber-400",
    blue: "bg-sky-400",
    violet: "bg-violet-500",
    orange: "bg-orange-400",
  };
  return (
    <div className="rounded-xl border border-rose-100 bg-white p-3 shadow-sm">
      <div className="mb-2 flex items-center gap-2 text-sm font-bold">
        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-700">⚠ Alert e note ({items.length})</span>
        <a href={odooProjectUrl(g.id)} target="_blank" rel="noopener noreferrer" className="ml-auto text-xs font-semibold text-violet-700 hover:underline">
          Apri in Odoo ↗
        </a>
      </div>
      <ul className="space-y-1.5 text-[13px]">
        {items.map((it, i) => (
          <li key={i} className="flex gap-2">
            <span className={`mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full ${toneCls[it.tone]}`} />
            <span>{it.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Menu a tendina con caselle: si possono scegliere più voci; nessuna = tutte.
function MultiSelect({
  label,
  allLabel,
  options,
  selected,
  onChange,
}: {
  label: string;
  allLabel: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const toggle = (v: string) => onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  const summary = !selected.length ? allLabel : selected.length === 1 ? selected[0] : `${selected.length} selezionati`;
  const shown = options.filter((o) => !query || o.label.toLowerCase().includes(query.toLowerCase()));
  return (
    <div ref={ref} className="relative flex flex-col gap-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-pink-100">
      {label}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-[260px] items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-left text-sm font-semibold normal-case tracking-normal text-violet-900 shadow-sm"
      >
        <span className="truncate">{summary}</span>
        <span className="text-xs text-violet-400">{open ? "▴" : "▾"}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-1 w-[300px] rounded-xl border border-violet-100 bg-white p-2 text-sm font-medium normal-case tracking-normal text-[#1d1430] shadow-xl">
          {options.length > 8 && (
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cerca…"
              className="mb-2 w-full rounded-lg border border-violet-200 px-2.5 py-1.5 text-sm outline-none focus:border-pink-400"
            />
          )}
          <div className="flex items-center justify-between px-1 pb-1.5 text-xs">
            <span className="text-[#80779a]">{selected.length ? `${selected.length} selezionati` : "nessuna scelta = tutti"}</span>
            {selected.length > 0 && (
              <button type="button" onClick={() => onChange([])} className="font-semibold text-pink-600 hover:underline">
                Azzera
              </button>
            )}
          </div>
          <div className="max-h-72 overflow-auto">
            {shown.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-pink-50">
                <input type="checkbox" checked={selected.includes(o.value)} onChange={() => toggle(o.value)} className="h-4 w-4 accent-fuchsia-600" />
                <span className="truncate">{o.label}</span>
              </label>
            ))}
            {!shown.length && <div className="px-2 py-2 text-xs text-[#80779a]">Nessun risultato</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function Chip({ on, onClick, children, pink = false }: { on: boolean; onClick: () => void; children: ReactNode; pink?: boolean }) {
  const onCls = pink ? "bg-pink-600 text-white shadow-pink-200" : "bg-violet-700 text-white shadow-violet-200";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`rounded-full px-3.5 py-1.5 text-xs font-bold shadow-sm ${on ? onCls : "border border-violet-200 bg-white text-violet-800 hover:border-pink-400 hover:text-pink-700"}`}
    >
      {on ? "✓ " : "+ "}
      {children}
    </button>
  );
}

function KpiCard({ label, children, highlight = false }: { label: string; children: ReactNode; highlight?: boolean }) {
  return (
    <div
      className={`rounded-2xl border bg-white p-4 shadow-sm ${highlight ? "border-pink-300 ring-2 ring-pink-100" : "border-violet-100"}`}
    >
      <div className={`mb-1 text-[11px] font-bold uppercase tracking-wide ${highlight ? "text-pink-600" : "text-violet-700"}`}>{label}</div>
      {children}
    </div>
  );
}

function Money({ value }: { value: number }) {
  return <div className="text-2xl font-bold tabular-nums">{fmtEUR(value)}</div>;
}

function AvgLine({ value }: { value: number | null }) {
  return (
    <div className="mt-1 text-sm text-[#534a66]">
      <b className="tabular-nums">{value == null ? "—" : `${Math.round(value).toLocaleString("it-IT")} €/gg`}</b> medio
    </div>
  );
}

function Dot({ light, title }: { light: Light; title?: string }) {
  return <span className={`inline-block h-3 w-3 rounded-full ${LIGHT_DOT[light]}`} title={title} aria-label={title} />;
}

function MiniStat({ label, value, light }: { label: string; value: string; light: Light }) {
  return (
    <div className="rounded-xl bg-violet-50/70 px-3 py-1.5 text-right">
      <div className="flex items-center justify-end gap-1.5 text-sm font-bold tabular-nums">
        <Dot light={light} />
        {value}
      </div>
      <div className="text-[10px] text-[#80779a]">{label}</div>
    </div>
  );
}
