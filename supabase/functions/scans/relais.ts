// Lecteur manga — qui a le droit d'appeler, et quoi (SPEC-13 lot B, 28/12/2026).
//
// VERSION COMPLÈTE : les chapitres sont dans `chapitres.ts`, la preuve de la clé
// dans `preuve.ts`.
//
// TROIS PORTES, DANS CET ORDRE : l'origine (comme `tmdb`), le jeton — c'est le
// serveur d'authentification qui dit qui appelle, jamais la requête —, puis la
// liste `scans_autorises` de la 021. Un compte hors liste reçoit 403 et rien
// n'est demandé à Backblaze. Le planificateur, lui, entre par `x-cron-secret` :
// absent de la liste CORS, un navigateur ne peut pas l'envoyer.
//
// Même découpage que `tmdb` : `index.ts` ouvre le port, ceci se teste sans.

import { prouver } from "./preuve.ts";
import { sha256 } from "./s3.ts";
import { ErreurCoffre, ouvrirCoffre } from "./coffre.ts";
import { agir, controler } from "./chapitres.ts";

export const ORIGINES: string[] = [
  "https://astoul1512-lang.github.io",
  "http://localhost:8099",
  "http://127.0.0.1:8099",
];

function entetes(origine: string | null): Record<string, string> {
  const h: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Vary": "Origin, Sec-Fetch-Site",
  };
  if (origine) h["Access-Control-Allow-Origin"] = origine;
  return h;
}

// Rend l'identifiant du compte s'il est connu ET autorisé, sinon le refus.
// Base muette = refus : on ne laisse jamais passer sur un doute.
async function compteAutorise(req: Request): Promise<{ uid: string } | { refus: number; erreur: string }> {
  const jeton = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jeton) return { refus: 401, erreur: "jeton absent" };
  const base = Deno.env.get("SUPABASE_URL") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const signal = AbortSignal.timeout(10000);
  const r = await fetch(`${base}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${jeton}`, apikey: service }, signal,
  });
  if (!r.ok) return { refus: 401, erreur: "jeton invalide" };
  const uid = (await r.json())?.id;
  if (typeof uid !== "string" || !/^[0-9a-f-]{36}$/i.test(uid)) return { refus: 401, erreur: "jeton invalide" };
  const l = await fetch(`${base}/rest/v1/scans_autorises?select=compte&compte=eq.${uid}`, {
    headers: { Authorization: `Bearer ${service}`, apikey: service }, signal,
  });
  if (!l.ok) return { refus: 503, erreur: "liste illisible" };
  const lignes = await l.json();
  // PostgREST répond 200 avec une liste vide : on compte les lignes.
  if (!Array.isArray(lignes) || lignes.length !== 1) return { refus: 403, erreur: "compte non autorisé" };
  return { uid };
}

// Comparés par leurs empreintes : la durée de la comparaison ne dit rien du secret.
async function secretBon(presente: string): Promise<boolean> {
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/cron_secrets?select=valeur&nom=eq.scans`, {
    headers: { Authorization: `Bearer ${service}`, apikey: service }, signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) return false;
  const v = (await r.json())?.[0]?.valeur;
  return typeof v === "string" && v.length > 20 && await sha256(v) === await sha256(presente);
}

export async function servir(req: Request): Promise<Response> {
  const origine = req.headers.get("Origin");
  const permise = origine ? ORIGINES.includes(origine) : req.headers.get("Sec-Fetch-Site") !== "cross-site";
  const h = entetes(permise ? origine : null);
  const dire = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status, headers: h });

  if (!permise) return dire({ erreur: "origine non autorisée" }, 403);
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return dire({ erreur: "methode" }, 405);

  try {
    const secret = req.headers.get("x-cron-secret");
    let uid = "";
    if (secret !== null) {
      if (!await secretBon(secret)) return dire({ erreur: "réservé au planificateur" }, 401);
    } else {
      const qui = await compteAutorise(req);
      if ("refus" in qui) return dire({ erreur: qui.erreur }, qui.refus);
      uid = qui.uid;
    }

    const corps = await req.json().catch(() => null);
    const o = ouvrirCoffre();
    if ("absents" in o) return dire({ erreur: "secrets absents", absents: o.absents }, 503);

    // Le planificateur n'a qu'un seul droit, quoi que dise le corps.
    if (!uid) return dire(...await controler(o.coffre));
    if (corps?.action === "preuve") {
      const etapes = await prouver(o.coffre);
      return dire({ ok: etapes.length === 8 && etapes.every((e) => e.ok), etapes });
    }
    return dire(...await agir(o.coffre, uid, corps && typeof corps === "object" ? corps : {}));
  } catch (e) {
    // Backblaze en panne se dit, avec son code. Pour le reste, on se tait : le
    // détail d'une exception peut contenir une adresse signée.
    if (e instanceof ErreurCoffre) return dire({ erreur: "backblaze", statut: e.statut, code: e.code }, 502);
    return dire({ erreur: (e as Error)?.name === "TimeoutError" ? "delai" : "panne" }, 502);
  }
}
