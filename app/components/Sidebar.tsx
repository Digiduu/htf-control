"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "../lib/supabase/client";
import type { ModuleAccess, UserRole, VisibilityGroup } from "../lib/auth/dal";

const navItems = [
  {
    href: "/pipeline-commerciale",
    label: "Pipeline Commerciale",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        className="h-4 w-4"
        aria-hidden="true"
      >
        <path d="M4 19V10" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M10 19V5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M16 19v-7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M20 19V9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    href: "/portfolio-progetti-digiduu",
    label: "Portfolio Progetti Digiduu",
    // Sostituisce "Report Progetti Digiduu" (rimosso dal menu): qui la
    // sicurezza per Project Leader è imposta anche da RLS reali, non solo
    // dal redirect applicativo.
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        className="h-4 w-4"
        aria-hidden="true"
      >
        <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
        <path d="M8 8h3M8 12h8M8 16h8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    href: "/portfolio-progetti-digiduu/vecchia",
    label: "Portfolio Progetti Digiduu (vecchia)",
    // Versione precedente del Portfolio: solo per chi passa canSeeOldPortfolio()
    // (controllo reale anche nella pagina, vedi vecchia/page.tsx).
    previewOnly: "oldPortfolio" as const,
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        className="h-4 w-4"
        aria-hidden="true"
      >
        <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
        <path d="M7.5 15.5l3-3 2.5 2 3.5-4.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    href: "/report-progetti-oriens",
    label: "Report Progetti Oriens",
    // Riservata a chi ha visibilità "global" o è superadmin (report
    // completo) e ai Project Leader, che vedono solo i progetti di cui sono
    // responsabili: controllo reale dentro la pagina.
    requiresGlobal: true,
    allowProjectLeader: true,
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        className="h-4 w-4"
        aria-hidden="true"
      >
        <path d="M7 3h8l4 4v14H7z" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M15 3v4h4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="12.5" cy="13" r="2.2" />
        <path d="M12.5 10.8v.5M12.5 14.7v.5M10.3 13h.5M14.2 13h.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    href: "/capacity-digiduu",
    label: "Capacity Digiduu",
    // Modulo in anteprima: visibile solo a chi passa canSeeCapacityPreview()
    // (vedi app/lib/auth/dal.ts), controllo reale in requireCapacityAccess()
    // dentro la pagina. Vale anche per chi ha "Accesso moduli" ristretto.
    previewOnly: "capacity" as const,
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        className="h-4 w-4"
        aria-hidden="true"
      >
        <rect x="3.5" y="5" width="17" height="15" rx="2" />
        <path d="M3.5 9.5h17M8 3v4M16 3v4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M7.5 13.5h4M7.5 16.5h7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    href: "/report-assistenza",
    label: "Report Assistenza",
    // Come Capacity: visibile solo a chi passa canSeeReportAssistenza(),
    // controllo reale in requireReportAssistenzaAccess() dentro la pagina.
    previewOnly: "assistenza" as const,
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        className="h-4 w-4"
        aria-hidden="true"
      >
        <path d="M4.5 13v-1.5a7.5 7.5 0 0 1 15 0V13" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="3.5" y="13" width="4" height="6" rx="1.5" />
        <rect x="16.5" y="13" width="4" height="6" rx="1.5" />
        <path d="M18.5 19c0 1.2-1.5 2-4 2h-1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    href: "/allineamenti-sales",
    label: "Allineamenti Sales",
    // Visibile a chi passa canSeeAllineamentiSales() (superadmin, visibilità
    // "global" e commerciali Digiduu); controllo reale in
    // requireAllineamentiSalesAccess() dentro la pagina.
    previewOnly: "sales" as const,
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        className="h-4 w-4"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="4.5" />
        <circle cx="12" cy="12" r="1" fill="currentColor" />
      </svg>
    ),
  },
];

const PINNED_KEY = "htf-sidebar-pinned";

export default function Sidebar({
  role,
  moduleAccess = "all",
  visibilityGroup = "global",
  canSeeCapacity = false,
  canSeeReportAssistenza = false,
  canSeeAllineamentiSales = false,
  canSeeOldPortfolio = false,
}: {
  role: UserRole;
  moduleAccess?: ModuleAccess;
  visibilityGroup?: VisibilityGroup;
  canSeeCapacity?: boolean;
  canSeeReportAssistenza?: boolean;
  canSeeAllineamentiSales?: boolean;
  canSeeOldPortfolio?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();

  // Dentro l'iframe incastonato in Odoo la sessione è governata dall'SSO
  // (vedi app/auth/sso/route.ts): un logout qui romperebbe quel flusso senza
  // un modo per l'utente di rientrare se non ricliccando il menu su Odoo, e
  // comunque non è lui a "possedere" quella sessione in quel contesto —
  // quindi il pulsante va nascosto solo lì, non per chi usa l'app diretta.
  // window.top non è noto in SSR: va letto dopo il mount, altrimenti l'HTML
  // del server (sempre isEmbedded=false) non combacerebbe con quello del
  // client dentro l'iframe, causando un hydration mismatch.
  const [isEmbedded, setIsEmbedded] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- vedi commento sopra, serve leggere window dopo il mount
    setIsEmbedded(window.self !== window.top);
  }, []);

  // Un superadmin vede comunque tutto, come per visibility_group. Per gli
  // altri, "Accesso moduli" restringe le voci di menu (le pagine restano
  // comunque protette da un redirect proprio — vedi il commento in migration
  // 20260918100000_module_access.sql): "pipeline_commerciale_only" mostra
  // solo la Pipeline Commerciale; "digiduu"/"oriens" aggiungono anche il
  // modulo della rispettiva azienda.
  const allowedHrefsByModuleAccess: Record<ModuleAccess, string[] | null> = {
    all: null, // null = nessuna restrizione
    pipeline_commerciale_only: ["/pipeline-commerciale"],
    digiduu: ["/pipeline-commerciale", "/portfolio-progetti-digiduu"],
    oriens: ["/pipeline-commerciale", "/report-progetti-oriens"],
    // Solo le voci in anteprima concesse per email (Report Assistenza)
    report_assistenza_only: [],
  };
  const allowedHrefs = role === "superadmin" ? null : allowedHrefsByModuleAccess[moduleAccess];
  const visibleNavItems = navItems.filter((item) =>
    item.previewOnly
      ? item.previewOnly === "capacity"
        ? canSeeCapacity
        : item.previewOnly === "sales"
          ? canSeeAllineamentiSales
          : item.previewOnly === "oldPortfolio"
            ? canSeeOldPortfolio
            : canSeeReportAssistenza
      : (!allowedHrefs || allowedHrefs.includes(item.href)) && (!item.requiresGlobal ||
          role === "superadmin" ||
          visibilityGroup === "global" ||
          ("allowProjectLeader" in item && item.allowProjectLeader && visibilityGroup === "project_leader"))
  );

  // Barra fissata aperta (default) o richiusa a sole icone: da richiusa si
  // apre temporaneamente al passaggio del mouse o con il focus da tastiera,
  // sovrapposta alla pagina senza spostarla. La scelta è una comodità per
  // browser (localStorage), letta dopo il mount per lo stesso motivo di
  // isEmbedded qui sopra.
  const [pinned, setPinned] = useState(true);
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- preferenza salvata, leggibile solo dopo il mount
      if (localStorage.getItem(PINNED_KEY) === "0") setPinned(false);
    } catch {
      // storage non disponibile: resta aperta
    }
  }, []);
  function togglePinned() {
    const next = !pinned;
    setPinned(next);
    setPeek(false);
    try {
      localStorage.setItem(PINNED_KEY, next ? "1" : "0");
    } catch {
      // preferenza non salvata, nessun effetto sul resto
    }
  }
  const expanded = pinned || peek;
  const labelClass = `whitespace-nowrap transition-opacity ${expanded ? "opacity-100" : "opacity-0"}`;

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <div className={`relative h-full shrink-0 transition-[width] duration-200 ${pinned ? "w-60" : "w-14"}`}>
    <aside
      onMouseEnter={() => !pinned && setPeek(true)}
      onMouseLeave={() => setPeek(false)}
      onFocusCapture={() => !pinned && setPeek(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPeek(false);
      }}
      className={`absolute inset-y-0 left-0 z-30 flex flex-col overflow-hidden border-r border-gray-200 bg-gray-50 transition-[width,box-shadow] duration-200 ${
        expanded ? "w-60" : "w-14"
      } ${!pinned && peek ? "shadow-xl" : ""}`}
    >
      <div
        className={`flex items-center gap-2 border-b border-gray-200 py-3 ${expanded ? "justify-between pl-5 pr-2.5" : "justify-center"}`}
      >
        {expanded && <span className="whitespace-nowrap text-base font-semibold tracking-tight text-gray-900">HTF Control</span>}
        <button
          type="button"
          onClick={togglePinned}
          aria-pressed={pinned}
          aria-label={pinned ? "Richiudi la barra laterale" : "Fissa la barra laterale aperta"}
          title={pinned ? "Richiudi la barra laterale" : "Fissa la barra laterale aperta"}
          className="shrink-0 rounded-md p-1.5 text-gray-500 transition-colors hover:bg-gray-200 hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-violet-500"
        >
          {pinned ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-4 w-4" aria-hidden="true">
              <path d="M11 17l-5-5 5-5M18 17l-5-5 5-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-4 w-4" aria-hidden="true">
              <path d="M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </button>
      </div>
      <nav className="flex-1 space-y-1 px-2 py-4">
        {visibleNavItems.map((item) => {
          // La voce più specifica vince (es. /portfolio-progetti-digiduu/nuovo)
          const matches = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
          const isActive = matches(item.href) && !visibleNavItems.some((o) => o.href.length > item.href.length && o.href.startsWith(`${item.href}/`) && matches(o.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              title={expanded ? undefined : item.label}
              className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-violet-50 text-violet-700"
                  : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              }`}
            >
              <span className="shrink-0">{item.icon}</span>
              <span className={labelClass}>{item.label}</span>
            </Link>
          );
        })}
      </nav>
      {role === "superadmin" && (
        <div className="border-t border-gray-200 px-2 py-4">
          <Link
            href="/amministrazione"
            title={expanded ? undefined : "Amministrazione"}
            className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
              pathname === "/amministrazione"
                ? "bg-violet-50 text-violet-700"
                : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              className="h-4 w-4 shrink-0"
              aria-hidden="true"
            >
              <circle cx="12" cy="8" r="3" />
              <path d="M5 20c0-3.3 3.1-6 7-6s7 2.7 7 6" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M19 8h2M20 7v2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className={labelClass}>Amministrazione</span>
          </Link>
        </div>
      )}
      {!isEmbedded && (
        <div className="border-t border-gray-200 px-2 py-4">
          <button
            type="button"
            onClick={handleLogout}
            title={expanded ? undefined : "Esci"}
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              className="h-4 w-4 shrink-0"
              aria-hidden="true"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M16 17l5-5-5-5" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M21 12H9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className={labelClass}>Esci</span>
          </button>
        </div>
      )}
    </aside>
    </div>
  );
}
