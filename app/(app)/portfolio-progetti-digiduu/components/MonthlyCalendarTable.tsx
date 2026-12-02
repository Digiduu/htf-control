"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Group } from "../lib/types";
import {
  aggregateDaysBarFromScoped,
  aggregateDaysBarInfo,
  buildMonthlyCalendarForClient,
  buildMonthlyCalendarForGroup,
  clientCriticality,
  computeSharedStartMonth,
  computeYearScopedMetrics,
  daysBarInfo,
  fmtDate,
  fmtDays,
  fmtEUR,
  fmtMonth,
  getAlerts,
  getDataChecks,
  groupAndSortByClient,
  isBeforeNormalWindow,
  odooProjectUrl,
  overdueMilestones,
  stageBadgeClass,
  UPDATE_STATUS,
} from "../lib/logic";
import { CashflowCards, ConsuntiviMark, GroupDetail } from "../../report-progetti/components/GroupRow";
import MonthCell from "./MonthCell";

const COLUMN_WIDTH = 112;
const FROZEN_WIDTH = 660;

// Tabella unica del portfolio (prompt di handoff §5.3/§6.1): una riga di
// totale per cliente, sotto i suoi progetti, con i mesi come colonne che
// scorrono in orizzontale e le colonne di sintesi fisse a sinistra. Il
// dettaglio di un progetto si apre in linea (riga espandibile), non su una
// pagina separata: contiene già tutto quello che serve (controlli sui dati,
// nota di analisi, schede economiche, fatture, milestone, documenti).
export default function MonthlyCalendarTable({
  groups: allGroups,
  monthlyDaysByGroupId,
  todayISO,
  analysisNoteByGroupId,
  yearFilter,
  onYearFilterChange,
}: {
  groups: Group[];
  monthlyDaysByGroupId: Record<number, Record<string, number>>;
  todayISO: string;
  analysisNoteByGroupId: Record<number, string>;
  // null = finestra scorrevole di sempre (ultimi 12 mesi + futuro); un anno
  // specifico sostituisce la finestra con Gennaio-Dicembre di quell'anno, e
  // ricalcola anche le colonne di sintesi (vedi computeYearScopedMetrics) —
  // stato tenuto dal genitore (PortfolioClient) perché serve anche ai KPI.
  yearFilter: number | null;
  onYearFilterChange: (year: number | null) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  // Filtro cliente: "" = tutti, altrimenti si vede solo la scheda di quel cliente
  const [clientFilter, setClientFilter] = useState("");

  // Quali progetti mostrare (aperti / completati / archiviati) lo decide il
  // genitore (PortfolioClient) con i suoi pulsanti: qui arrivano già filtrati.
  const groups = allGroups;

  const { startMonth, extended } = computeSharedStartMonth(groups, todayISO);
  const calendarOptions = yearFilter ? { yearFilter } : { forcedStartMonth: startMonth };
  // Clienti più critici in alto (milestone scadute, €/gg forecast sotto
  // soglia, mese corrente oltre il pianificato); a parità resta l'ordine per
  // forecast di groupAndSortByClient (il sort è stabile).
  const clientGroups = groupAndSortByClient(groups)
    .map((c) => ({ ...c, criticality: clientCriticality(c.groups, monthlyDaysByGroupId, todayISO) }))
    .sort((a, b) => b.criticality.score - a.criticality.score);
  const clientOptions = clientGroups.map((c) => c.clientName).sort((a, b) => a.localeCompare(b, "it"));
  // Un cliente scelto che non c'è più (es. cambio filtro) non nasconde tutto
  const activeClient = clientFilter && clientOptions.includes(clientFilter) ? clientFilter : "";
  const shownClients = activeClient ? clientGroups.filter((c) => c.clientName === activeClient) : clientGroups;

  const currentYear = Number(todayISO.slice(0, 4));
  const earliestYear = groups.reduce((min, g) => {
    const y = g.date_start ? Number(g.date_start.slice(0, 4)) : currentYear;
    return y < min ? y : min;
  }, currentYear);
  const availableYears: number[] = [];
  for (let y = currentYear; y >= earliestYear; y--) availableYears.push(y);

  // Intestazioni mese: calcolate una sola volta da un calendario "modello"
  // (qualunque riga va bene, le colonne sono le stesse per costruzione).
  const headerColumns = buildMonthlyCalendarForClient(groups, monthlyDaysByGroupId, todayISO, calendarOptions).columns;

  // Il mese corrente deve essere la prima colonna visibile (a sinistra i mesi
  // successivi/futuri, a destra i precedenti): con o senza filtro anno, le
  // colonne sono ordinate dal più recente al più vecchio, quindi basta
  // scorrere fino all'indice del mese "in corso" (se nell'anno filtrato non
  // c'è un mese corrente, es. un anno passato, si resta all'inizio dell'array,
  // cioè dicembre di quell'anno).
  const currentMonthIndex = headerColumns.findIndex((c) => c.isCurrent);
  const currentMonthScrollLeft = currentMonthIndex >= 0 ? currentMonthIndex * COLUMN_WIDTH : 0;

  const scrollToStart = () => scrollRef.current?.scrollTo({ left: currentMonthScrollLeft, behavior: "smooth" });
  const scrollBack = () => scrollRef.current?.scrollBy({ left: COLUMN_WIDTH * 3, behavior: "smooth" });

  useEffect(() => {
    scrollRef.current?.scrollTo({ left: currentMonthScrollLeft });
  }, [yearFilter, currentMonthScrollLeft]);

  // Dopo tutti gli hook (regola degli hook di React: nessun return prima).
  if (!allGroups.length) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-10 text-center text-sm text-gray-500 shadow-sm">
        Nessun progetto da mostrare con questo filtro.
      </div>
    );
  }


  return (
    <div>
      <Legend />

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold text-gray-500">Anno:</span>
        <button
          type="button"
          onClick={() => onYearFilterChange(null)}
          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            yearFilter === null ? "bg-violet-600 text-white" : "border border-gray-300 bg-white text-gray-600 hover:border-violet-400 hover:text-violet-700"
          }`}
        >
          Tutti (ultimi 12 mesi)
        </button>
        {availableYears.map((y) => (
          <button
            key={y}
            type="button"
            onClick={() => onYearFilterChange(y)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              yearFilter === y ? "bg-violet-600 text-white" : "border border-gray-300 bg-white text-gray-600 hover:border-violet-400 hover:text-violet-700"
            }`}
          >
            {y}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-gray-300" aria-hidden />
        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500">
          Cliente:
          <select
            value={activeClient}
            onChange={(e) => setClientFilter(e.target.value)}
            className={`max-w-[260px] rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              activeClient ? "border-violet-600 bg-violet-600 text-white" : "border-gray-300 bg-white text-gray-600 hover:border-violet-400"
            }`}
          >
            <option value="">Tutti i clienti ({clientOptions.length})</option>
            {clientOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        {activeClient && (
          <button type="button" onClick={() => setClientFilter("")} className="text-[11px] font-semibold text-violet-700 hover:underline">
            × Mostra tutti
          </button>
        )}
      </div>

      {!groups.length && (
        <div className="mb-2 rounded-lg border border-gray-200 bg-white p-6 text-center text-sm text-gray-500">
          Nessun progetto da fare o in corso: usa i pulsanti Completati / Archiviati per vedere gli altri.
        </div>
      )}

      {yearFilter === null && (
        <div className="mb-2 flex items-center gap-2">
          <button
            type="button"
            onClick={scrollToStart}
            className="rounded-full border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-600 hover:border-violet-400 hover:text-violet-700"
          >
            ● Mese corrente
          </button>
          <button
            type="button"
            onClick={scrollBack}
            className="rounded-full border border-gray-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-600 hover:border-violet-400 hover:text-violet-700"
          >
            Indietro nel tempo →
          </button>
          {extended && <span className="text-[11px] text-amber-700">Calendario esteso all&apos;inizio del progetto più vecchio mostrato (mesi in arancio)</span>}
        </div>
      )}

      {/* Contenitore senza bordo: intestazione e ogni cliente sono riquadri separati da uno spazio vuoto */}
      <div className="@container overflow-x-auto pb-1" ref={scrollRef}>
        <div className="min-w-max">
          {/* Intestazione */}
          <div className="flex rounded-lg border border-gray-200 bg-gray-50 text-[10.5px] font-semibold uppercase tracking-wide text-gray-500 shadow-sm">
            <div className="sticky left-0 z-10 flex shrink-0 bg-gray-50" style={{ width: FROZEN_WIDTH }}>
              <div className="w-6 px-1 py-2" />
              <div className="flex-1 px-2 py-2">Cliente / Progetto</div>
              <div className="w-[70px] px-2 py-2">Stato</div>
              <div className="w-[150px] px-2 py-2">Giornate spese/ord.</div>
              <div className="w-[150px] px-2 py-2">Ricavo medio a finire</div>
            </div>
            {headerColumns.map((c) => (
              <div
                key={c.month}
                className={`w-28 shrink-0 border-l border-gray-200 px-1.5 py-2 ${
                  yearFilter === null && isBeforeNormalWindow(c.month, todayISO) ? "text-amber-700" : c.isCurrent ? "text-violet-700" : ""
                }`}
              >
                {c.isFutureBucket ? `DA ${fmtMonth(c.month).toUpperCase()}` : fmtMonth(c.month).toUpperCase()}
                {c.isCurrent && <div className="normal-case text-violet-600">in corso</div>}
              </div>
            ))}
          </div>

          {shownClients.map(({ clientName, groups: clientProjects, criticality }) => {
            const clientCalendar = buildMonthlyCalendarForClient(clientProjects, monthlyDaysByGroupId, todayISO, calendarOptions);
            const clientYearScoped = yearFilter
              ? clientProjects.map((g) => computeYearScopedMetrics(g, monthlyDaysByGroupId[g.id] || {}, yearFilter))
              : null;
            const bar = clientYearScoped
              ? aggregateDaysBarFromScoped(clientYearScoped)
              : aggregateDaysBarInfo(clientProjects);
            const propDays = clientYearScoped
              ? clientYearScoped.reduce((a, s) => a + s.propDays, 0)
              : clientProjects.reduce((a, g) => a + (g.prop_days || 0), 0);
            const propPrice = clientYearScoped
              ? clientYearScoped.reduce((a, s) => a + s.propPrice, 0)
              : clientProjects.reduce((a, g) => a + (g.prop_price || 0), 0);
            const actDays = clientYearScoped
              ? clientYearScoped.reduce((a, s) => a + s.actDays, 0)
              : clientProjects.reduce((a, g) => a + (g.act_days || 0), 0);
            const actRev = clientYearScoped
              ? clientYearScoped.reduce((a, s) => a + s.actRev, 0)
              : clientProjects.reduce((a, g) => a + (g.act_rev || 0), 0);
            const fcRev = clientYearScoped
              ? clientYearScoped.reduce((a, s) => a + s.fcRev, 0)
              : clientProjects.reduce((a, g) => a + (g.fc_rev || 0), 0);
            const draftRev = clientYearScoped
              ? clientYearScoped.reduce((a, s) => a + s.draftRev, 0)
              : clientProjects.reduce((a, g) => a + (g.draft_rev || 0), 0);
            const planDays = clientYearScoped
              ? clientYearScoped.reduce((a, s) => a + s.planDays, 0)
              : clientProjects.reduce((a, g) => a + (g.plan_days || 0), 0);
            const clientConsuntivi = clientProjects.reduce((a, g) => a + (g.fc_consuntivi || 0), 0);

            return (
              <div key={clientName} className="mt-5 rounded-lg border-2 border-violet-800 bg-white shadow-sm">
                {/* Riga di totale cliente */}
                <div className="flex bg-violet-50">
                  <div className="sticky left-0 z-10 flex shrink-0 items-center bg-violet-50" style={{ width: FROZEN_WIDTH }}>
                    <div className="w-6" />
                    <div className="flex-1 px-2 py-2.5">
                      <span className="font-semibold text-gray-900">{clientName}</span>
                      <span className="ml-1.5 text-[11px] text-gray-500">{clientProjects.length} progett{clientProjects.length === 1 ? "o" : "i"}</span>
                      <div className="mt-1 flex flex-wrap gap-1 empty:hidden">
                        {criticality.overdueMilestones > 0 && (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10.5px] font-bold text-red-700">
                            ⚠ {criticality.overdueMilestones} milestone scadut{criticality.overdueMilestones === 1 ? "a" : "e"}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="w-[70px] px-2 py-2.5" />
                    <div className="w-[150px] px-2 py-2">
                      <DaysKpi act={actDays} prop={propDays} bar={bar} />
                    </div>
                    <div className="w-[150px] px-2 py-2">
                      <RateKpi fcRev={fcRev} fcDays={actDays + planDays} consuntivi={clientConsuntivi} />
                    </div>
                  </div>
                  {clientCalendar.columns.map((c) => (
                    <MonthCell key={c.month} column={c} />
                  ))}
                </div>
                {/* Recap cliente: sempre visibile, somma dei progetti mostrati */}
                <div className="sticky left-0 z-10 w-[100cqw] border-t border-violet-200 bg-violet-50 shadow-sm">
                  <div className="border-b border-violet-200 bg-violet-100 px-4 py-2.5">
                    <span className="text-sm font-semibold text-gray-900">
                      Recap cliente · {clientName}
                      <span className="ml-1.5 text-xs font-normal text-gray-500">somma di {clientProjects.length} progett{clientProjects.length === 1 ? "o" : "i"}</span>
                    </span>
                  </div>
                  <div className="space-y-3 px-4 py-4">
                    <CashflowCards
                      values={{
                        prop_price: propPrice,
                        prop_days: propDays,
                        act_rev: actRev,
                        act_days: actDays,
                        draft_rev: draftRev,
                        plan_days: planDays,
                        fc_rev: fcRev,
                        toDoLabel: true,
                        fc_consuntivi: clientConsuntivi,
                      }}
                      highlightKpis
                      dark
                    />
                    <p className="text-xs text-gray-500">
                      Progetti inclusi: {clientProjects.map((p) => p.name).join(" · ")}
                    </p>
                  </div>
                </div>

                {/* Progetti del cliente */}
                {clientProjects.map((g) => {
                  const calendar = buildMonthlyCalendarForGroup(g, monthlyDaysByGroupId[g.id] || {}, todayISO, calendarOptions);
                  // Con un anno selezionato, le colonne di sintesi (barra,
                  // Baseline/Actual/Forecast) e la scheda di dettaglio sotto
                  // mostrano i valori ripartiti per quell'anno invece di
                  // quelli sull'intera vita del progetto — vedi
                  // computeYearScopedMetrics per come vengono ricalcolati.
                  const yearScoped = yearFilter ? computeYearScopedMetrics(g, monthlyDaysByGroupId[g.id] || {}, yearFilter) : null;
                  const displayGroup: Group = yearScoped
                    ? {
                        ...g,
                        prop_days: yearScoped.propDays,
                        prop_price: yearScoped.propPrice,
                        act_days: yearScoped.actDays,
                        act_rev: yearScoped.actRev,
                        draft_rev: yearScoped.draftRev,
                        plan_days: yearScoped.planDays,
                        fc_rev: yearScoped.fcRev,
                      }
                    : g;
                  const gBar = daysBarInfo(displayGroup);
                  const alerts = getAlerts(g);
                  const open = expandedId === g.id;

                  return (
                    <div key={g.id} className={open ? "bg-violet-50/40" : undefined}>
                      <div className="flex cursor-pointer border-t border-gray-100 hover:bg-gray-50" onClick={() => setExpandedId(open ? null : g.id)}>
                        <div className="sticky left-0 z-10 flex shrink-0 items-start bg-white" style={{ width: FROZEN_WIDTH }}>
                          <div className="w-6 px-1 py-3">
                            <button
                              type="button"
                              aria-expanded={open}
                              aria-label="Espandi dettaglio"
                              className="flex h-5 w-5 items-center justify-center rounded-md border border-gray-300 text-xs text-gray-500 hover:border-violet-400 hover:text-violet-700"
                            >
                              {open ? "−" : "+"}
                            </button>
                          </div>
                          <div className="flex-1 px-2 py-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <StatusDot status={g.update_status} />
                              <span className="font-medium text-gray-900">{g.name}</span>
                              <a
                                href={odooProjectUrl(g.id)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title="Apri il progetto in Odoo"
                                className="text-gray-400 hover:text-violet-600"
                              >
                                ↗
                              </a>
                              {g.member_count > 1 && (
                                <span className="rounded-full bg-violet-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-violet-700">{g.member_count} conti</span>
                              )}
                            </div>
                            {alerts.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {alerts.map((a) => (
                                  <span
                                    key={a.key}
                                    title={a.detail}
                                    className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold ${a.key === "sforamento" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}
                                  >
                                    ⚠ {a.label}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="w-[70px] px-2 py-3">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${stageBadgeClass(g.stage)}`}>
                              {g.stage}
                            </span>
                            {!g.active && <div className="mt-1 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-500">Archiviato</div>}
                          </div>
                          <div className="w-[150px] px-2 py-2">
                            <DaysKpi act={displayGroup.act_days} prop={displayGroup.prop_days} bar={gBar} />
                          </div>
                          <div className="w-[150px] px-2 py-2">
                            <RateKpi
                              fcRev={displayGroup.fc_rev}
                              fcDays={(displayGroup.act_days || 0) + (displayGroup.plan_days || 0)}
                              consuntivi={g.fc_consuntivi || 0}
                            />
                          </div>
                        </div>
                        {calendar.columns.map((c) => (
                          <MonthCell key={c.month} column={c} />
                        ))}
                      </div>
                      {open && (
                        <div className="sticky left-0 z-10 w-[100cqw] border-t border-violet-200 bg-white shadow-sm">
                          <div className="flex items-center justify-between border-b border-gray-100 bg-violet-50/60 px-4 py-2.5">
                            <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-gray-900">
                              <StatusDot status={g.update_status} />
                              {g.name}
                              <a
                                href={odooProjectUrl(g.id)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Apri il progetto in Odoo"
                                className="text-xs font-normal text-gray-400 hover:text-violet-600"
                              >
                                ↗ Odoo
                              </a>
                              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${stageBadgeClass(g.stage)}`} title="Fase del progetto in Odoo">
                                {g.stage}
                              </span>
                              {g.update_status && UPDATE_STATUS[g.update_status] && (
                                <span className="rounded-full border border-gray-200 bg-white px-2 py-0.5">
                                  <StatusDot status={g.update_status} withLabel />
                                </span>
                              )}
                              {!g.active && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-500">Archiviato</span>}
                              {(() => {
                                const overdue = overdueMilestones(g, todayISO);
                                return overdue.length > 0 ? (
                                  <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                                    ⚠ {overdue.length} milestone scadut{overdue.length === 1 ? "a" : "e"}
                                  </span>
                                ) : (
                                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">Nessuna milestone scaduta</span>
                                );
                              })()}
                            </span>
                            <button
                              type="button"
                              onClick={() => setExpandedId(null)}
                              className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-600 hover:border-violet-400 hover:text-violet-700"
                            >
                              × Chiudi
                            </button>
                          </div>
                          <div className="space-y-3 px-4 py-4">
                            {(() => {
                              // Le milestone scadute hanno il loro riquadro rosso qui sotto
                              // (e il badge nell'intestazione): niente chip "ⓘ" doppio.
                              const checks = getDataChecks(g, todayISO).filter((c) => c.key !== "milestone-scadute");
                              const overdue = overdueMilestones(g, todayISO);
                              const note = analysisNoteByGroupId[g.id];
                              return (
                                <>
                                  {overdue.length > 0 && (
                                    <div className="rounded-md border-l-4 border-red-500 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
                                      <b>Milestone scadute:</b>{" "}
                                      {overdue.map((m) => `${m.name} (${fmtDate(m.deadline)})`).join(" · ")}
                                    </div>
                                  )}
                                  {checks.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {checks.map((c) => (
                                        <span key={c.key} className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs text-blue-700">
                                          ⓘ {c.label}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {note && (
                                    <div className="rounded-md border-l-4 border-orange-400 bg-orange-50 px-3.5 py-2.5 text-sm text-orange-900">
                                      <b>Nota di analisi:</b> {note}
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                            {yearFilter && (
                              <p className="rounded-md bg-violet-50 px-3 py-2 text-xs text-violet-700">
                                Schede economiche ricalcolate per il {yearFilter}: giornate ordinate, baseline e
                                forecast sono ripartite in proporzione allo sforzo di quell&apos;anno (sono valori
                                sull&apos;intera vita del progetto, non hanno una data mese per mese).
                              </p>
                            )}
                            <GroupDetail
                              group={displayGroup}
                              highlightKpis
                              planningFromMonthStart
                              spentByMonth={monthlyDaysByGroupId[g.id] || {}}
                              currentMonth={todayISO.slice(0, 7)}
                              milestonesFirst
                              todayISO={todayISO}
                              numberedSections
                              cashflowReplacement={
                                clientProjects.length === 1 ? (
                                  <div className="rounded-md border border-dashed border-violet-300 bg-violet-50/60 px-3.5 py-2.5 text-sm text-violet-900">
                                    <b>Schede economiche: vedi sopra</b> nel Recap cliente. Il cliente ha un solo progetto, quindi i valori coincidono.
                                  </div>
                                ) : undefined
                              }
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Riquadro KPI delle colonne di sintesi: valore grande colorato, etichetta sotto.
function KpiBox({ value, sub, tone, title }: { value: ReactNode; sub: string; tone: "good" | "warn" | "bad" | "neutral"; title?: string }) {
  const color = tone === "good" ? "text-emerald-700" : tone === "warn" ? "text-amber-600" : tone === "bad" ? "text-red-700" : "text-violet-800";
  return (
    <div className="rounded-md border-t-2 border-violet-600 bg-white px-2 py-1.5 shadow-sm" title={title}>
      <div className={`whitespace-nowrap text-[16px] font-extrabold leading-tight tabular-nums ${color}`}>{value}</div>
      <div className="text-[10px] leading-snug text-gray-500">{sub}</div>
    </div>
  );
}

// Giornate spese / ordinate: colore della barra di avanzamento (verde entro,
// arancio vicino, rosso oltre le ordinate).
function DaysKpi({ act, prop, bar }: { act: number; prop: number; bar: { className: string; ratio: number | null } }) {
  const tone = bar.className === "good" ? "good" : bar.className === "warning" ? "warn" : bar.className === "critical" ? "bad" : "neutral";
  return (
    <KpiBox
      value={`${fmtDays(act)} / ${prop ? fmtDays(prop) : "—"} gg`}
      sub={`giornate spese / ordinate${bar.ratio != null ? ` · ${Math.round(bar.ratio * 100)}%` : ""}`}
      tone={tone}
    />
  );
}

// Ricavo medio a finire = ricavi forecast / giornate forecast (spese +
// pianificate da fare), cioè il ricavo medio/gg forecast delle schede.
// Sotto i 700 €/gg rosso, sopra verde; €/h su giornate da 8 ore.
function RateKpi({ fcRev, fcDays, consuntivi }: { fcRev: number; fcDays: number; consuntivi: number }) {
  const rate = fcDays ? fcRev / fcDays : null;
  if (rate == null) return <KpiBox value="—" sub="ricavo medio a finire" tone="neutral" />;
  const eur = (v: number, d = 0) => v.toLocaleString("it-IT", { maximumFractionDigits: d });
  return (
    <KpiBox
      value={
        <>
          {eur(rate)} €/gg
          {consuntivi > 0 && <ConsuntiviMark note={`Include ${fmtEUR(consuntivi)} di previsioni da consuntivi`} />}
        </>
      }
      sub={`ricavo medio a finire · ${eur(rate / 8, 1)} €/h`}
      tone={rate < 700 ? "bad" : "good"}
      title={`Ricavi forecast ${fmtEUR(fcRev)} / ${fmtDays(fcDays)} gg forecast`}
    />
  );
}

// Bollino dello stato di avanzamento Odoo davanti al nome del progetto.
export function StatusDot({ status, withLabel = false }: { status?: string | null; withLabel?: boolean }) {
  const s = status ? UPDATE_STATUS[status] : null;
  if (!s) return null;
  return (
    <span className="inline-flex items-center gap-1" title={`Stato Odoo: ${s.label}`}>
      <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${s.dot}`} aria-label={s.label} />
      {withLabel && <span className="text-xs font-medium text-gray-600">{s.label}</span>}
    </span>
  );
}

function Legend() {
  const items: { swatch: string; label: string }[] = [
    { swatch: "bg-emerald-600", label: "Fatturato confermato" },
    { swatch: "bg-blue-500", label: "Bozza" },
    { swatch: "bg-red-600", label: "< 700 €/gg" },
    { swatch: "bg-amber-400", label: "Fine progetto" },
    { swatch: "bg-violet-600", label: "Milestone futura" },
    { swatch: "bg-red-700", label: "Milestone scaduta" },
    { swatch: "bg-gray-400", label: "Giornate pianificate" },
    ...["on_track", "at_risk", "off_track", "on_hold"].map((k) => ({ swatch: UPDATE_STATUS[k].dot, label: `Stato: ${UPDATE_STATUS[k].label}` })),
  ];
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-gray-500">
      <span className="font-semibold text-gray-600">Legenda:</span>
      {items.map((it) => (
        <span key={it.label} className="flex items-center gap-1">
          <span className={`inline-block h-2 w-2 rounded-full ${it.swatch}`} />
          {it.label}
        </span>
      ))}
      <span>ⓘ milestone senza data</span>
    </div>
  );
}
