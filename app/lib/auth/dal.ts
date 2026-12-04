import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "../supabase/server";

export type UserRole = "std_user" | "superadmin";

// Ambito di visibilità della Pipeline Commerciale (vedi migration
// 20260911140000_visibility_groups.sql) — ortogonale al ruolo: un superadmin
// vede comunque tutto a prescindere da questo campo.
export type VisibilityGroup = "global" | "commerciale_digiduu" | "project_leader";

// Ortogonale a role/visibility_group: quali PAGINE del sito un utente può
// raggiungere (visibility_group decide invece quali DATI vede dentro una
// pagina). Vedi migration 20260918100000_module_access.sql.
export type ModuleAccess = "all" | "pipeline_commerciale_only" | "digiduu" | "oriens" | "report_assistenza_only";

export type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  visibility_group: VisibilityGroup;
  project_leader_name: string | null;
  module_access: ModuleAccess;
  banned_until: string | null;
  created_at: string;
};

// Data Access Layer: unico punto in cui l'app legge "chi è l'utente corrente
// e che ruolo ha". cache() evita di rifare la query se più componenti la
// chiamano nello stesso render (es. il layout e la pagina).
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, role, visibility_group, project_leader_name, module_access, banned_until, created_at")
    .eq("id", user.id)
    .single();

  return profile as Profile | null;
});

// Confine di autorizzazione reale per l'area Amministrazione: va richiamato
// indipendentemente dalla pagina E da ogni Server Action, perché sidebar e
// layout non bloccano una richiesta diretta o una chiamata action bypassata
// dalla UI (vedi node_modules/next/dist/docs/01-app/02-guides/authentication.md).
export async function requireSuperadmin(): Promise<Profile> {
  const profile = await getCurrentProfile();

  if (!profile) {
    redirect("/login");
  }
  if (profile.role !== "superadmin") {
    redirect(homePath(profile));
  }

  return profile;
}

// Stesso principio di requireSuperadmin, ma per pagine riservate a chi ha
// visibilità "global" (entrambe le aziende, tutti i Project Leader) — un
// superadmin vede comunque tutto, come ovunque nel resto dell'app. Va
// richiamato indipendentemente dalla Sidebar, che nasconde la voce solo per
// comodità visiva, non come confine di sicurezza reale.
export async function requireGlobalVisibility(): Promise<Profile> {
  const profile = await getCurrentProfile();

  if (!profile) {
    redirect("/login");
  }
  if (profile.role !== "superadmin" && profile.visibility_group !== "global") {
    redirect(homePath(profile));
  }

  return profile;
}

// Pagina d'ingresso dell'utente (dopo il login, da "/" e quando una pagina
// non gli è permessa): la Pipeline Commerciale per tutti, tranne chi ha
// accesso al solo Report Assistenza (vedi migration
// 20261026130000_module_access_report_assistenza.sql).
export function homePath(profile: Profile | null): string {
  return profile?.module_access === "report_assistenza_only" && profile.role !== "superadmin"
    ? "/report-assistenza"
    : "/pipeline-commerciale";
}

// Modulo in anteprima: visibile solo a questi utenti (a prescindere da ruolo
// e "Accesso moduli"), finché non si decide a chi aprirlo.
const CAPACITY_PREVIEW_EMAILS = [
  "c.rossetto@digiduu.it",
  "c.rossetto@oriens.consulting",
  "l.dambrosio@digiduu.it",
  "l.realdon@oriens.consulting",
  "g.piazza@oriens.consulting",
];

export function canSeeCapacityPreview(profile: Profile | null): boolean {
  return !!profile && CAPACITY_PREVIEW_EMAILS.includes(profile.email.toLowerCase());
}

// Confine di sicurezza reale di Capacity Digiduu (la Sidebar nasconde la
// voce solo per comodità visiva). La RLS della tabella resta limitata ai
// superadmin: la pagina legge i dati con il client service role solo dopo
// questo controllo (vedi app/(app)/capacity-digiduu/page.tsx).
export async function requireCapacityAccess(): Promise<Profile> {
  const profile = await getCurrentProfile();

  if (!profile) {
    redirect("/login");
  }
  if (!canSeeCapacityPreview(profile)) {
    redirect(homePath(profile));
  }

  return profile;
}

// Vecchia pagina del Portfolio Progetti Digiduu (sostituita il 04/12/2026):
// resta visibile solo a questi indirizzi, per confronto.
const OLD_PORTFOLIO_EMAILS = ["c.rossetto@digiduu.it", "c.rossetto@oriens.consulting"];

export function canSeeOldPortfolio(profile: Profile | null): boolean {
  return !!profile && OLD_PORTFOLIO_EMAILS.includes(profile.email.toLowerCase());
}

// Report Assistenza Digiduu: stessa logica di Capacity, lista di email
// propria (anche utenti non superadmin, a prescindere da "Accesso moduli").
const REPORT_ASSISTENZA_EMAILS = [
  "c.rossetto@digiduu.it",
  "c.rossetto@oriens.consulting",
  "l.realdon@oriens.consulting",
  "n.sartore@digiduu.it",
  "d.scanferla@digiduu.it",
];

export function canSeeReportAssistenza(profile: Profile | null): boolean {
  return !!profile && REPORT_ASSISTENZA_EMAILS.includes(profile.email.toLowerCase());
}

// Confine di sicurezza reale del Report Assistenza (la Sidebar nasconde la
// voce solo per comodità visiva): la pagina legge i dati con il client
// service role solo dopo questo controllo.
export async function requireReportAssistenzaAccess(): Promise<Profile> {
  const profile = await getCurrentProfile();

  if (!profile) {
    redirect("/login");
  }
  if (!canSeeReportAssistenza(profile)) {
    redirect(homePath(profile));
  }

  return profile;
}

// Allineamenti Sales (dashboard degli allineamenti commerciali Digiduu):
// chi vede tutta la Pipeline Commerciale Digiduu, cioè i superadmin, la
// visibilità "global" (direzione) e i commerciali Digiduu
// (visibility_group "commerciale_digiduu"), a prescindere da "Accesso
// moduli". Restano esclusi i Project Leader, che vedono solo i propri clienti.
export function canSeeAllineamentiSales(profile: Profile | null): boolean {
  return (
    !!profile &&
    (profile.role === "superadmin" ||
      profile.visibility_group === "global" ||
      profile.visibility_group === "commerciale_digiduu")
  );
}

// Confine di sicurezza reale di Allineamenti Sales (la Sidebar nasconde la
// voce solo per comodità visiva): la pagina legge i dati con il client
// service role solo dopo questo controllo.
export async function requireAllineamentiSalesAccess(): Promise<Profile> {
  const profile = await getCurrentProfile();

  if (!profile) {
    redirect("/login");
  }
  if (!canSeeAllineamentiSales(profile)) {
    redirect(homePath(profile));
  }

  return profile;
}

// Stesso principio di requireSuperadmin/requireGlobalVisibility, ma per
// moduli riservati a chi ha un "Accesso moduli" tra quelli passati (o "all",
// sempre ammesso) — un superadmin vede comunque tutto. Va richiamato
// indipendentemente dalla Sidebar, che nasconde la voce solo per comodità
// visiva, non come confine di sicurezza reale (vedi migration
// 20260918100000_module_access.sql).
export async function requireModuleAccess(allowed: ModuleAccess[]): Promise<Profile> {
  const profile = await getCurrentProfile();

  if (!profile) {
    redirect("/login");
  }
  if (profile.role !== "superadmin" && profile.module_access !== "all" && !allowed.includes(profile.module_access)) {
    redirect(homePath(profile));
  }

  return profile;
}
