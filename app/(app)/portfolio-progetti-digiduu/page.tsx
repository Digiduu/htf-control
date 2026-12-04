import { Figtree } from "next/font/google";
import { requireModuleAccess } from "../../lib/auth/dal";
import { createClient } from "../../lib/supabase/server";
import { fetchVisibleGroups } from "./lib/data";
import NewPortfolioClient, { type PortfolioRow } from "./components/NewPortfolioClient";

const figtree = Figtree({ subsets: ["latin"], weight: ["400", "500", "600", "700"] });

// Portfolio Progetti Digiduu (dal 04/12/2026): una sola pagina con filtro per
// Project Leader e cliente. Stessi dati e stessa sicurezza della pagina
// precedente (ora in /portfolio-progetti-digiduu/vecchia): la query gira con la sessione dell'utente, quindi la RLS di
// ppd_project_groups restituisce già solo i progetti che può vedere (un
// Project Leader vede solo i suoi).
export default async function PortfolioProgettiDigiduuPage() {
  const profile = await requireModuleAccess(["digiduu"]);

  const supabase = await createClient();
  const [rows, analysisNotesRes] = await Promise.all([
    fetchVisibleGroups(supabase),
    supabase.from("ppd_analysis_notes").select("group_id, note"),
  ]);

  const analysisNoteByGroupId: Record<number, string> = {};
  for (const row of (analysisNotesRes.data as { group_id: number; note: string }[] | null) || []) {
    analysisNoteByGroupId[row.group_id] = row.note;
  }

  const data: PortfolioRow[] = rows.map((r) => ({ group: r.group, plName: r.plName, monthlyDays: r.monthlyDays }));
  const canPickAnyPl = profile.role === "superadmin" || profile.visibility_group === "global";
  const ownPl = profile.project_leader_name && rows.some((r) => r.plName === profile.project_leader_name) ? profile.project_leader_name : null;

  return (
    <div className={`p-4 sm:p-6 ${figtree.className}`}>
      <NewPortfolioClient
        rows={data}
        canPickAnyPl={canPickAnyPl}
        initialPl={canPickAnyPl ? "" : (ownPl ?? "")}
        todayISO={new Date().toISOString().slice(0, 10)}
        analysisNoteByGroupId={analysisNoteByGroupId}
      />
    </div>
  );
}
