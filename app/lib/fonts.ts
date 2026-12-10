import { Figtree } from "next/font/google";

// Figtree dichiarato una sola volta e condiviso (Capacity Digiduu e Portfolio
// Progetti Digiduu): due dichiarazioni identiche in pagine diverse mandano in
// errore il server di sviluppo (Turbopack, "next/font/google queries have
// exactly one entry"). Caricato come font variabile (senza elenco di
// spessori), perché con più spessori lo stesso errore si presenta comunque.
export const figtree = Figtree({ subsets: ["latin"] }); // font variabile: un solo file per tutti gli spessori
