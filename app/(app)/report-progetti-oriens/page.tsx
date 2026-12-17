import { redirect } from "next/navigation";
import { homePath, requireModuleAccess } from "../../lib/auth/dal";
import { createClient } from "../../lib/supabase/server";
import { createAdminClient } from "../../lib/supabase/admin";
import type { OriensReportDoc } from "./lib/types";
import { Kpi, KpiGrid } from "../report-progetti/components/Kpis";
import StrategistSection from "./components/StrategistSection";
import GiornateSection from "./components/GiornateSection";

// Report completo per chi ha visibilità "global" (vede entrambe le aziende) o
// è superadmin (lettura via RLS della tabella, vedi la migration). Un Project
// Leader con nome impostato vede invece solo i progetti di cui è
// responsabile (gruppo PM con il suo nome, o tutto il suo blocco se è lo
// Strategist): la RLS resta riservata ai global, quindi in quel caso il
// documento si legge con il client service role e si filtra qui, lato
// server, prima di arrivare al browser. Il confine di sicurezza reale è in
// questa pagina, non nella Sidebar, che nasconde la voce solo per comodità.
// requireModuleAccess copre anche chi ha visibilità globale ma "Accesso
// moduli" non Oriens (es. solo Digiduu).
//
// Server Component puro, niente "use client": l'espandi/collassa di ogni
// progetto usa <details> nativo e la navigazione per Strategist sono ancore
// #id native, nessuna interattività richiede JavaScript lato client.
export default async function ReportProgettiOriensPage() {
  const profile = await requireModuleAccess(["oriens"]);
  const isGlobal = profile.role === "superadmin" || profile.visibility_group === "global";
  const plName = profile.visibility_group === "project_leader" ? profile.project_leader_name?.trim() || null : null;
  if (!isGlobal && !plName) redirect(homePath(profile));

  const supabase = isGlobal ? await createClient() : createAdminClient();
  const { data: rows, error } = await supabase
    .from("report_progetti_oriens_generations")
    .select("date, data")
    .order("date", { ascending: false })
    .limit(1);

  const generatedAt = rows?.[0]?.date as string | undefined;
  const fullDoc = (rows?.[0]?.data as OriensReportDoc | undefined) ?? null;
  const doc = fullDoc && !isGlobal && plName ? onlyOwnProjects(fullDoc, plName) : fullDoc;
  const nProgetti = doc ? doc.strategists.reduce((a, st) => a + st.pmGroups.reduce((b, g) => b + g.progetti.length, 0), 0) : 0;

  return (
    <div className="p-6">
      <div className="mb-1">
        <h1 className="text-xl font-semibold text-gray-900">Report Progetti Oriens</h1>
        <p className="mt-1 text-sm text-gray-500">
          {doc?.sottotitolo}
          {generatedAt ? ` · generazione del ${fmtDate(generatedAt)}` : ""}
        </p>
        {isGlobal && doc?.perimetro && <p className="mt-0.5 text-xs text-gray-400">{doc.perimetro}</p>}
        {!isGlobal && doc && (
          <p className="mt-0.5 text-xs text-gray-400">
            Solo i progetti di cui sei responsabile ({plName}): {nProgetti} {nProgetti === 1 ? "progetto" : "progetti"}.
          </p>
        )}
      </div>

      {error && (
        <div className="mb-4 mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          Errore nel leggere i dati: {error.message}
        </div>
      )}

      {!error && !doc && (
        <div className="mt-4 rounded-lg border border-gray-200 bg-white p-10 text-center text-sm text-gray-500 shadow-sm">
          Nessuna generazione ancora disponibile.
        </div>
      )}

      {doc && !isGlobal && nProgetti === 0 && (
        <div className="mt-4 rounded-lg border border-gray-200 bg-white p-10 text-center text-sm text-gray-500 shadow-sm">
          Nessun progetto Oriens attivo di cui sei responsabile.
        </div>
      )}

      {doc && (isGlobal || nProgetti > 0) && (
        <>
          {isGlobal && (
          <KpiGrid>
            <Kpi label="Progetti attivi" value={String(doc.kpi.progettiAttivi)} sub="perimetro Oriens" />
            <Kpi label="Fatturato (actual)" value={doc.kpi.fatturatoActual} sub="consuntivo" good />
            <Kpi label="Costo (actual)" value={doc.kpi.costoActual} sub="consuntivo" />
            <Kpi
              label="Margine (actual)"
              value={`${doc.kpi.margineActual} (${doc.kpi.margineActualPct})`}
              sub="consuntivo"
              accent
            />
            <Kpi
              label="Anomalie rilevate"
              value={String(doc.kpi.anomalieRilevate)}
              sub="su tutti i progetti"
              critical={doc.kpi.anomalieRilevate > 0}
            />
            <Kpi label="Progetti a fatturato/costo zero" value={String(doc.kpi.progettiZero)} sub="fase iniziale o inattivi" />
          </KpiGrid>
          )}

          <nav className="mb-6 flex flex-wrap gap-2">
            {doc.strategists.map((s) => (
              <a
                key={s.slug}
                href={`#${s.slug}`}
                className="rounded-full bg-orange-50 px-3 py-1.5 text-sm font-semibold text-orange-700 hover:bg-orange-100"
              >
                {s.nome} <span className="text-orange-400">{s.navCount}</span>
              </a>
            ))}
            <a
              href="#analisi-giornate"
              className="rounded-full bg-amber-400 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-500"
            >
              Analisi giornate: ordinato vs registrato vs fatturato
            </a>
          </nav>

          {doc.strategists.map((s) => (
            <StrategistSection key={s.slug} strategist={s} />
          ))}

          <GiornateSection intro={doc.giornateIntro} blocks={doc.giornate} />

          <footer className="mt-10 border-t border-gray-200 pt-4 text-xs text-gray-500">
            {doc.footerNotes.map((n, i) => (
              <p key={i} className="mb-1">
                {n}
              </p>
            ))}
          </footer>
        </>
      )}
    </div>
  );
}

function fmtDate(iso: string) {
  try {
    return new Date(iso + "T00:00:00").toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });
  } catch {
    return iso;
  }
}

// Versione del documento per un Project Leader: solo i blocchi Strategist in
// cui compare (per intero se è lui lo Strategist, altrimenti solo il suo
// gruppo PM), senza i KPI aziendali. I conteggi del menu si ricalcolano sui
// progetti rimasti; l'analisi giornate tiene solo le righe dei suoi progetti.
function onlyOwnProjects(doc: OriensReportDoc, name: string): OriensReportDoc {
  const same = (a: string) => a.trim().toLowerCase() === name.toLowerCase();
  const strategists = doc.strategists
    .map((st) => {
      if (same(st.nome)) return st;
      const pmGroups = st.pmGroups.filter((g) => same(g.nome));
      const n = pmGroups.reduce((a, g) => a + g.progetti.length, 0);
      return { ...st, pmGroups, navCount: n, riepilogo: pmGroups.map((g) => g.countLabel).join(" · ") };
    })
    .filter((st) => st.pmGroups.length > 0);
  const codici = new Set(strategists.flatMap((st) => st.pmGroups.flatMap((g) => g.progetti.map((p) => p.codice))));
  const giornate = doc.giornate
    .map((b) => ({ ...b, rows: b.rows.filter((r) => codici.has(r.codice)) }))
    .filter((b) => b.rows.length > 0);
  return { ...doc, strategists, giornate };
}
