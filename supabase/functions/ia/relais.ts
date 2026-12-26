// Relais IA pour « Mes Séries » — la logique, séparée du point d'entrée.
// SPEC-04 §4, lot B. 10/08/2026.
//
// RAISON D'ÊTRE, en une phrase : les clés des fournisseurs d'IA ne doivent
// jamais quitter le serveur, et le client ne doit jamais pouvoir écrire un
// prompt. Tout le reste de ce fichier découle de ces deux règles.
//
// POURQUOI CE FICHIER EST SÉPARÉ D'`index.ts` — même raison que le relais TMDB
// (S1, 09/08) : `index.ts` appelle `Deno.serve`, donc l'importer depuis un test
// ouvrirait un vrai serveur sur un vrai port. La logique vit ici et n'ouvre
// rien. `supabase functions deploy` embarque les modules importés par l'entrée,
// le déploiement ne change pas de commande.
//
// CE QUI DIFFÈRE DU RELAIS TMDB, ET POURQUOI :
//   · JETON OBLIGATOIRE. TMDB répond à qui n'a pas encore de compte, parce que
//     c'est le but — voir l'app avant de s'inscrire. L'IA coûte de l'argent à
//     quelqu'un : elle est réservée aux comptes connectés (§4.1).
//   · DES COMPTEURS. TMDB a un quota large et une clé à nous. Ici on partage un
//     palier gratuit avec le monde entier : on compte avant d'appeler.
//   · JAMAIS D'ERREUR BRUTE. Un relais TMDB en panne, c'est un écran de
//     recherche vide, et il faut le dire. Une IA en panne, c'est un écran
//     NORMAL : on rend `{indisponible:true}` en HTTP 200 et le client retombe
//     sur ses textes d'origine, sans un mot (§4.4).

import {
  BUDGET_GLOBAL_JOUR, BUDGET_UTILISATEUR_JOUR, cleParDefaut, FOURNISSEURS,
  MAX_ETAGES_APPELES, MAX_JETONS_SORTIE, ORIGINES, PLANCHER_ETAGE_MS, REFLEXION,
  SURCHARGE_RAPIDE_MS, TACHES, TIMEOUT_DEPART_MS, TIMEOUT_MS, TIMEOUT_REQUETE_MS,
  type Fournisseur,
} from "./config.ts";
import { construire, meriteEscalade, valider } from "./gabarits.ts";
import {
  corpsDiagnostic, envoyerAlerte, envoyerCharge, type MotifPanne, type PanneNommee,
} from "./alerte.ts";

const URL_SB = () => Deno.env.get("SUPABASE_URL") || "";
const CLE_ADMIN = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

// ---------------------------------------------------------------------------
// QUI A LE DROIT D'APPELER — la même règle que le relais TMDB, au mot près.
//
// Copiée volontairement plutôt que partagée : les deux fonctions sont déployées
// séparément, et un import entre dossiers de fonctions ne survit pas au
// paquetage. La liste des origines, elle, est bien commune (`config.ts`).
// Trois cas, un seul refus : origine connue → on répond ; origine inconnue →
// 403 ; pas d'origine → on répond SAUF si le navigateur annonce lui-même une
// requête d'un autre site (`Sec-Fetch-Site: cross-site`).
// ---------------------------------------------------------------------------
export function appelAccepte(origine: string | null, site: string | null): boolean {
  if (origine) return ORIGINES.includes(origine);
  return site !== "cross-site";
}

export function entetesCors(origine: string | null): Record<string, string> {
  const h: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin, Sec-Fetch-Site",
  };
  if (origine) h["Access-Control-Allow-Origin"] = origine;
  return h;
}

function json(corps: unknown, statut: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
// LA RÉPONSE DE REPLI, ET ELLE EST EN HTTP 200. Le §4.2 l'exige : « jamais une
// erreur brute au client ». Un 503 déclencherait les journaux d'erreur du
// navigateur et, pire, tenterait quelqu'un d'écrire un `retry` côté client —
// ce que le §4.4 interdit.
function indisponible(cors: Record<string, string>) {
  return json({ indisponible: true }, 200, cors);
}

// ---------------------------------------------------------------------------
// L'accès à la base, par PostgREST et avec la clé de service.
//
// Les quatre tables du lot sont en RLS SANS AUCUNE POLICY (migration 014) :
// personne ne les lit ni ne les écrit, sauf la clé de service, qui passe
// au-dessus. C'est la posture la plus fermée possible, et elle est la bonne :
// ces tables ne contiennent que de la comptabilité, aucun écran n'en a besoin.
// ---------------------------------------------------------------------------
/* ---------------------------------------------------------------------------
   UN DÉLAI SUR *TOUS* LES APPELS SORTANTS, PAS SEULEMENT SUR LES FOURNISSEURS.

   R-1 (relecture du 10/08, second tour). `config.ts` promettait « borné à 24 s
   dans le pire cas, trois étages compris ». Mesuré : une requête complète part
   en SEIZE appels sortants séquentiels, et TREIZE n'avaient aucun délai —
   l'authentification, la lecture de la table, les cinq RPC, les quatre écritures
   de journal. Une base qui pend, et la fonction pendait avec elle, jusqu'au
   plafond de la plateforme.

   Deux délais, parce que ce ne sont pas les mêmes attentes : huit secondes pour
   un fournisseur d'IA qui rédige, trois pour la base, qui doit répondre en
   millisecondes ou pas du tout.
--------------------------------------------------------------------------- */
export const TIMEOUT_BASE_MS = 3000;

/* DEUX LEVIERS SUR LE TEMPS, ET ILS SONT POUR LES TESTS SEULS. En service, le
   budget vient de la tâche (`TACHES`, SPEC-12) et rien d'autre ne le change.
   Mais un cas qui vérifie que l'échelle s'arrête devrait sinon attendre trente
   secondes — donc il ne serait pas écrit, donc la borne ne serait tenue par
   personne. `borner…` remplace le budget par une valeur arbitraire ;
   `accelerer…` divise TOUTES les durées : on éprouve alors les vrais réglages. */
let budgetImposeMs = 0;
export function bornerTempsRequetePourTest(ms: number) { budgetImposeMs = ms > 0 ? ms : 0; }
let acceleration = 1;
export function accelererTempsPourTest(facteur: number) { acceleration = facteur > 0 ? facteur : 1; }
const duree = (ms: number) => ms / acceleration;

function minuteur(ms: number): { signal?: AbortSignal; fini: () => void } {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return { signal: AbortSignal.timeout(ms), fini: () => {} };
  }
  if (typeof AbortController === "undefined") return { fini: () => {} };
  const c = new AbortController();
  const t = setTimeout(() => { try { c.abort(); } catch (_e) { /* déjà fini */ } }, ms);
  return { signal: c.signal, fini: () => clearTimeout(t) };
}

/* R-δ (relecture du 10/08, troisième tour) — LE MINUTEUR DOIT COUVRIR LA LECTURE
   DU CORPS, PAS SEULEMENT L'EN-TÊTE.
   La version d'origine rendait la `Response` et désarmait dans son `finally` :
   le `await r.text()` de l'appelant se faisait donc HORS minuteur. Sur Deno,
   `AbortSignal.timeout` court tout seul et l'oubli est inoffensif ; sur le repli
   `AbortController`, la lecture d'un corps qui n'arrive jamais était sans
   limite. Un repli qui ne replie qu'à moitié est un piège pour plus tard.
   D'où la forme générique : l'appelant fait TOUT son travail dans le rappel. */
async function avecDelai<T>(f: (s?: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const m = minuteur(ms);
  try { return await f(m.signal); } finally { m.fini(); }
}

/* EXPORTÉE POUR ÊTRE ÉPROUVÉE, et c'est la relecture du 10/08 qui l'a rendue
   nécessaire. Le défaut du 204 ci-dessous n'est visible NULLE PART depuis
   `servir` : les trois appels concernés (`ia_saturer`, `ia_rendre_budget`,
   `ia_rendre_fournisseur`) sont tous sous `try/catch`, donc une fausse erreur y
   ressemble trait pour trait à un succès. Un défaut qu'aucun test ne peut voir
   par l'extérieur se teste par l'intérieur, ou ne se teste pas. */
export async function rpc(nom: string, args: Record<string, unknown>): Promise<unknown> {
  return await avecDelai(async (signal) => {
    const r = await fetch(URL_SB() + "/rest/v1/rpc/" + nom, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: CLE_ADMIN(),
        Authorization: "Bearer " + CLE_ADMIN(),
      },
      body: JSON.stringify(args),
      signal,
    });
    if (!r.ok) throw new Error("rpc " + nom + " : " + r.status);
    /* UNE FONCTION SQL QUI REND `void` FAIT RÉPONDRE 204 SANS CORPS, et
       `r.json()` lève alors sur une réponse parfaitement réussie. Relevé à la
       relecture du 10/08 : l'appel avait bien eu lieu, mais il PARAISSAIT
       échouer, et le `catch` de l'appelant avalait la fausse erreur. Un appel
       qui réussit ne doit pas ressembler à un appel qui rate.
       ÉPROUVÉ EN PRODUCTION au troisième tour : `ia_rendre_fournisseur` répond
       bien 204 sans corps à travers PostgREST. */
    const texte = await r.text();
    if (!texte) return null;
    try { return JSON.parse(texte); } catch (_e) { return null; }
  }, TIMEOUT_BASE_MS);
}

// ---------------------------------------------------------------------------
// L'échelle des fournisseurs : la table d'abord, le fichier en repli.
//
// Mise en cache une minute dans l'instance. Sans ce cache, chaque requête IA
// paierait un aller-retour en base juste pour relire trois lignes qui ne
// changent jamais. Une minute, c'est aussi le délai au bout duquel un
// changement de configuration se voit — assez court pour qu'on n'attende pas,
// assez long pour que ça ne coûte rien.
// ---------------------------------------------------------------------------
/* La durée de vie du cache est une CONSTANTE EXPORTÉE, pas un nombre au milieu
   d'une condition : c'est la seule façon qu'un test la fige. Mutation survivante
   au 10/08 — la porter à 24 h ne faisait broncher personne. */
export const CACHE_FOURNISSEURS_MS = 60000;

let cacheFournisseurs: { quand: number; l: Fournisseur[] } | null = null;
export function oublierFournisseurs() { cacheFournisseurs = null; }

/* UNE LIGNE DE TABLE N'EST PAS UN `Fournisseur` PARCE QU'ON L'A DÉCLARÉ.
   B-b et R-10 (relecture du 10/08, second tour). La version d'origine faisait
   `d as Fournisseur[]` — une promesse au compilateur, aucune vérification à
   l'exécution. Quatre façons de tomber, toutes jouées par le relecteur :
     · `nom` absent, `null` ou numérique → `f.nom.indexOf(…)` lève, HORS du
       `try` d'`appeler`, donc HTTP 500 brut ;
     · `rang` absent → `undefined >= etage` est faux, l'étage DISPARAÎT en
       silence, sans même une ligne de journal ;
     · `rang` en texte ou négatif → l'échelle s'inverse sans un mot ;
     · deux lignes du même `nom` → le même fournisseur est appelé deux ou trois
       fois dans une requête, contre le « une seule tentative chacun » du §4.2,
       et les compteurs sont tenus sur ce `nom`.
   Une ligne mal formée est donc ÉCARTÉE, pas rafistolée : la table est éditée à
   la main, et une ligne qu'on ne comprend pas ne doit pas décider d'un appel.

   `cle_env` (01/09/2026) EST LA SEULE COLONNE QUI A LE DROIT DE MANQUER, et
   c'est réfléchi : une fonction déployée avant que la migration 017 ne passe
   lit des lignes qui ne la portent pas encore. Écarter ces lignes-là viderait
   l'échelle entière au pire moment — c'est-à-dire pendant un déploiement. Elle
   retombe donc sur `cleParDefaut`, qui est exactement la règle qu'appliquait ce
   fichier en dur jusqu'à ce lot. Une colonne PRÉSENTE mais vide, en revanche,
   est une ligne qu'on ne comprend pas : elle est écartée comme les autres. */
function fournisseurValide(x: unknown): Fournisseur | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const nom = typeof o.nom === "string" ? o.nom.trim() : "";
  const modele = typeof o.modele === "string" ? o.modele.trim() : "";
  const rang = Number(o.rang);
  if (!nom || !modele || !isFinite(rang) || rang < 1) return null;
  const aCle = o.cle_env !== null && o.cle_env !== undefined;
  const cle_env = typeof o.cle_env === "string" ? o.cle_env.trim() : "";
  if (aCle && !cle_env) return null;
  const limite = (v: unknown) => {
    const n = Number(v);
    return (v === null || v === undefined || !isFinite(n) || n < 0) ? null : Math.floor(n);
  };
  return {
    nom, modele, rang,
    cle_env: cle_env || cleParDefaut(nom),
    limite_minute: limite(o.limite_minute),
    limite_jour: limite(o.limite_jour),
    actif: o.actif !== false,
  };
}

export async function lireFournisseurs(): Promise<Fournisseur[]> {
  if (cacheFournisseurs && Date.now() - cacheFournisseurs.quand < CACHE_FOURNISSEURS_MS) {
    return cacheFournisseurs.l;
  }
  let l: Fournisseur[] = [];
  try {
    const d = await avecDelai(async (signal) => {
      const r = await fetch(
        URL_SB() + "/rest/v1/ia_fournisseurs?select=*&actif=is.true&order=rang.asc",
        { headers: { apikey: CLE_ADMIN(), Authorization: "Bearer " + CLE_ADMIN() }, signal },
      );
      return r.ok ? await r.json() : null;
    }, TIMEOUT_BASE_MS);
    {
      if (Array.isArray(d)) {
        const vus: Record<string, true> = {};
        for (const ligne of d) {
          const f = fournisseurValide(ligne);
          // Le premier `nom` gagne : la table est triée par rang, donc c'est
          // l'étage le plus haut qui l'emporte sur son doublon.
          if (f && f.actif && !Object.prototype.hasOwnProperty.call(vus, f.nom)) {
            vus[f.nom] = true;
            l.push(f);
          }
        }
      }
    }
  } catch (_e) { /* base injoignable : on prend le repli, sans bruit */ }
  if (!l.length) l = FOURNISSEURS.filter((f) => f.actif);
  l = l.slice().sort((a, b) => a.rang - b.rang);
  /* L'HORODATAGE SE PREND APRÈS LA LECTURE, pas avant : une lecture lente
     vieillissait le cache de sa propre durée. */
  cacheFournisseurs = { quand: Date.now(), l };
  return l;
}

// ---------------------------------------------------------------------------
// APPELER UN FOURNISSEUR — une tentative, un délai, jamais deux.
//
// Deux dialectes, une seule forme de retour. Gemini parle `generateContent` et
// impose son schéma par `responseMimeType` + `responseSchema` ; OpenRouter parle
// le dialecte OpenAI et impose le sien par `response_format`. Les deux savent
// rendre du JSON structuré, et c'est la seule chose qui compte ici : une
// réponse en prose libre serait invalidée à la porte de toute façon.
//
// LE STATUT REMONTE AVEC LA RÉPONSE, et ce n'est pas cosmétique : c'est lui qui
// distingue « ce fournisseur est plein » (429, on le marque saturé pour la
// fenêtre) de « ce fournisseur a hoqueté » (5xx, on passe au suivant sans rien
// conclure).
// ---------------------------------------------------------------------------
type Reponse = { ok: boolean; statut: number; brut: unknown; attente: number };

/* `Retry-After` a DEUX formes légales (RFC 7231) : un nombre de secondes, ou une
   date HTTP. R-3 (relecture du 10/08, second tour) : on ne lisait que la
   première, donc une date rendait `NaN`, `attente` retombait à 0, et on murait
   la minute. Or la date est justement la forme employée pour un reset de quota
   JOURNALIER — le seul cas pour lequel la branche « jour » a été écrite. Elle ne
   pouvait donc jamais s'exécuter. */
export function attenteDe(entete: string | null): number {
  if (!entete) return 0;
  const secondes = Number(entete.trim());
  if (isFinite(secondes) && entete.trim() !== "") return Math.max(0, secondes);
  const date = Date.parse(entete);
  if (!isNaN(date)) return Math.max(0, Math.round((date - Date.now()) / 1000));
  return 0;
}

/* LE NOM DIT LE DIALECTE, `cle_env` DIT LE COMPTE — et il a fallu séparer les
   deux (01/09/2026). Cette ligne lisait `GEMINI_API_KEY` dès que le nom
   commençait par `gemini`, ce qui rendait deux comptes Gemini impossibles :
   c'était LE point en dur du lot des deux clés. Le nom garde son autre rôle,
   celui-là légitime — savoir si on parle `generateContent` ou le dialecte
   OpenAI. Un fournisseur qui parlerait un troisième dialecte demanderait une
   colonne de plus, pas un nom bien choisi. */
/* `delai` — l'appelant passe le temps EXACT que cet appel a le droit de prendre :
   le plafond de la tâche, borné par ce qu'il reste de la demande. C'est la ligne
   qui rend vraie la borne de temps (RETOUR-12) : tant que le délai d'un appel
   était une constante, le budget ne bornait que le moment où l'on cessait
   d'AJOUTER des étages, jamais la durée totale. */
async function appeler(
  f: Fournisseur, consigne: string, schema: Record<string, unknown>,
  delai: number, jetons: number,
): Promise<Reponse> {
  const m = minuteur(delai);
  const gemini = f.nom.indexOf("gemini") === 0;
  const cle = Deno.env.get(f.cle_env) || "";
  if (!cle) { m.fini(); return { ok: false, statut: 0, brut: null, attente: 0 }; }

  let url: string, entetes: Record<string, string>, corps: unknown;
  if (gemini) {
    url = "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(f.modele) + ":generateContent";
    entetes = { "Content-Type": "application/json", "x-goog-api-key": cle };
    corps = {
      contents: [{ role: "user", parts: [{ text: consigne }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: schema,
        temperature: 0.7,
        maxOutputTokens: jetons,
        // Voir `REFLEXION` (config.ts) : rien ne part pour un modèle inconnu.
        ...(REFLEXION[f.modele]
          ? { thinkingConfig: { thinkingLevel: REFLEXION[f.modele] } } : {}),
      },
    };
  } else {
    url = "https://openrouter.ai/api/v1/chat/completions";
    entetes = {
      "Content-Type": "application/json",
      Authorization: "Bearer " + cle,
      // Identifient l'app auprès d'OpenRouter. Facultatifs, et sans donnée
      // personnelle : c'est le SITE qu'on nomme, pas la personne.
      "HTTP-Referer": ORIGINES[0],
      "X-Title": "Mes Series",
    };
    corps = {
      model: f.modele,
      messages: [{ role: "user", content: consigne }],
      temperature: 0.7,
      max_tokens: jetons,
      response_format: {
        type: "json_schema",
        json_schema: { name: "sortie", strict: true, schema: { ...schema, additionalProperties: false } },
      },
    };
  }

  try {
    const r = await fetch(url, {
      method: "POST", headers: entetes, body: JSON.stringify(corps), signal: m.signal,
    });
    if (!r.ok) {
      /* `Retry-After` DÉCIDE DE LA FENÊTRE À MURER, et c'est le seul signal
         honnête dont on dispose : un 429 ne dit pas de lui-même s'il vient du
         rythme ou du quota du jour. Plus de deux minutes d'attente demandée,
         c'est un quota journalier ; en dessous, c'est du rythme. Sans en-tête,
         on mure la minute — se tromper d'une minute coûte une minute, se
         tromper d'un jour coûte un jour. */
      return { ok: false, statut: r.status, brut: null,
               attente: attenteDe(r.headers.get("Retry-After")) };
    }
    const d = await r.json();
    /* STATUT 4 — LE FOURNISSEUR N'A PAS FINI. Traité comme un échec d'étage, donc
       on descend l'échelle. Voir `tronquee` ci-dessus : c'est C1. */
    if (tronquee(gemini, d)) return { ok: false, statut: 4, brut: null, attente: 0 };
    return { ok: true, statut: 200, brut: extraire(gemini, d), attente: 0 };
  } catch (_e) {
    // Délai dépassé ou réseau coupé : traité comme une panne du fournisseur,
    // pas comme une saturation. On passe au suivant.
    return { ok: false, statut: 599, brut: null, attente: 0 };
  } finally { m.fini(); }
}

/* ---------------------------------------------------------------------------
   TRONQUÉE N'EST PAS INVALIDE, ET LA DIFFÉRENCE COÛTE DEUX TÂCHES SUR QUATRE.

   C1 (contrôle de bout en bout du 10/08). Une réponse coupée au plafond de
   jetons arrive en HTTP 200 avec un JSON incomplet. L'ancienne lecture la
   traitait comme « le fournisseur a mal répondu » — donc dégradé silencieux,
   SANS descendre l'échelle, ce qui est le bon choix pour une vraie mauvaise
   réponse. Mais un fournisseur qui n'a pas FINI n'a pas mal répondu : il n'a pas
   répondu. Le distinguer, c'est ce qui permet de passer à l'étage suivant au
   lieu de rendre `{indisponible:true}` à tout le monde tous les jours.

   Les deux dialectes le disent, chacun à sa façon : `finishReason` chez Gemini
   (`STOP` = fini, `MAX_TOKENS` = coupé), `finish_reason` chez OpenRouter
   (`stop` = fini, `length` = coupé).
--------------------------------------------------------------------------- */
function tronquee(gemini: boolean, d: unknown): boolean {
  const o = d as Record<string, any>;
  const raison = gemini
    ? o?.candidates?.[0]?.finishReason
    : o?.choices?.[0]?.finish_reason;
  if (typeof raison !== "string") return false;   // absent : on ne suppose rien
  const r = raison.toUpperCase();
  return r === "MAX_TOKENS" || r === "LENGTH";
}

// Le JSON utile, quel que soit l'emballage. Un fournisseur qui rend du texte
// non analysable rend `null`, ce que la validation traduira en dégradé.
function extraire(gemini: boolean, d: unknown): unknown {
  try {
    const o = d as Record<string, any>;
    const t = gemini
      ? o?.candidates?.[0]?.content?.parts?.[0]?.text
      : o?.choices?.[0]?.message?.content;
    if (typeof t !== "string") return null;
    return JSON.parse(t);
  } catch (_e) { return null; }
}

// ---------------------------------------------------------------------------
// LE JOURNAL (§4.2) — jour, tâche, fournisseur, résultat, durée. RIEN D'AUTRE.
//
// Pas de prompt, pas de réponse, pas d'identifiant d'utilisateur. Deux raisons
// et elles se valent : la vie privée, et le poids d'une table qui grossirait de
// plusieurs kilo-octets par appel. Ce qu'on veut savoir de ce journal, c'est
// « qu'est-ce qui se consomme, et est-ce que ça tient ? » — quatre colonnes y
// répondent.
//
// Il n'est jamais bloquant : un journal qui tombe ne doit pas emporter la
// réponse qu'il journalise.
// ---------------------------------------------------------------------------
/* R2 (relecture du 10/08) — UNE LIGNE PAR ÉTAGE TENTÉ, ET UN STATUT.
   Avant : une seule ligne par requête, et un booléen. Un 429 sur l'étage 1
   suivi d'un succès sur l'étage 2 ne laissait qu'une trace, « flash-lite, ok » —
   le 429 était invisible. Et « échec » ne distinguait pas un quota plein, un
   délai dépassé, un schéma refusé et une clé absente.
   Pour régler les budgets, ça suffisait. Pour le contrôle de bout en bout — le
   SEUL moyen d'éprouver ce que personne n'a pu tester, l'API Gemini et la
   sortie structurée d'OpenRouter — c'était aveugle : un échec silencieux y
   ressemble trait pour trait à un dégradé qui fonctionne.
   Les codes hors HTTP : 0 clé absente · 1 réponse invalide · 2 quota local plein
   (aucun appel) · 3 budget refusé · 4 réponse TRONQUÉE (le fournisseur n'a pas
   fini — C1) · 5 étage non tenté, temps de requête épuisé (01/09) · 599 délai
   ou réseau. */
/* R-5 (relecture du 10/08, second tour) — `duree_ms` EST LA DURÉE DE L'ÉTAGE,
   plus celle de la requête entière. On passait `Date.now() - debut`, l'écoulé
   depuis l'entrée dans `servir` : mesuré, trois étages à 300 ms rendaient 306,
   609 et 911 ms. La requête d'exploitation d'INSTALL.md
   (`avg(duree_ms) group by fournisseur`) surévaluait donc systématiquement les
   étages du bas de l'échelle — c'est-à-dire le chiffre même sur lequel le §4.2
   demande de régler les budgets.

   LES CLÉS DU CORPS SONT ÉNUMÉRÉES ICI ET NULLE PART AILLEURS. Le §4.2 les
   fixe : ni prompt, ni réponse, ni identifiant de personne. Un test vérifie la
   liste exacte — sans lui, ajouter `uid` un jour de fatigue ne casserait rien. */
/* LES CODES DE `statut`, EN UN SEUL ENDROIT — RETOUR-12 (13/09/2026).

   La liste vivait dans le `comment on column` de la migration 014 et elle y est
   restée à la version du 10/08 : les codes 4 et 5 y manquent déjà depuis le
   01/09, 6 et 7 arrivent ici. Une doc de colonne ne se met à jour qu'en jouant
   une migration, donc elle vieillit toujours plus vite que le code qui écrit
   dedans. La voici là où elle ne peut plus décrocher — c'est cette liste qui
   fait foi, et le tableau avant/après du RETOUR-12 se lit avec elle :

     200   le fournisseur a répondu ET la réponse est valide
     4xx   le code du fournisseur tel quel (429 = rationné, voir plus bas)
     5xx   le code du fournisseur tel quel
     599   délai dépassé ou réseau coupé (notre minuteur, pas le leur)
     8     coupé AVANT son délai normal, faute de temps restant (SPEC-12)
       0   clé absente — l'étage est sauté sans appel
       1   réponse reçue mais invalide (`valider` a dit non)
       2   compteur local plein — l'étage est sauté sans appel
       3   budget refusé (global, ou seconde unité d'escalade)
       4   réponse tronquée : le fournisseur n'a pas FINI (voir `tronquee`)
       5   budget de temps de la requête épuisé — l'échelle s'arrête
       6   jumeau du même modèle sauté (RETOUR-12, garde-fou 1)
       7   plafond de trois étages appelés atteint (RETOUR-12, garde-fou 2)

   0, 2, 5, 6 et 7 N'ONT COÛTÉ AUCUN APPEL SORTANT. Ils sont écrits quand même,
   et c'est le point : sans eux, une échelle tronquée ressemblerait trait pour
   trait à une échelle épuisée, et le tableau qu'Adrien doit relire après ce lot
   serait illisible. `duree_ms` mesure l'étage, jamais la requête entière. */
/* SPEC-12 (25/12/2026) — LA SIXIÈME CLÉ, `demande`. Une demande écrit une ligne
   par étage, et rien ne disait lesquelles allaient ensemble : « une tâche aboutit
   moins d'une fois sur deux » ne se calculait donc pas. C'est un tirage au sort
   refait à chaque requête — il relie des lignes, il ne désigne personne.

   ET LE SECOND ESSAI SANS ELLE : une fonction déployée AVANT la migration 020
   écrirait dans une colonne qui n'existe pas. PostgREST refuse alors la ligne
   entière, et le journal deviendrait muet sans une erreur — au moment précis où
   l'on compte sur lui pour juger le déploiement. */
async function journaliser(
  tache: string, fournisseur: string | null, ok: boolean, statut: number, duree: number,
  demande: string,
) {
  const ligne = { tache, fournisseur, ok, statut, duree_ms: Math.round(duree) };
  const ecrire = (corps: unknown) => avecDelai(async (signal) => {
    const r = await fetch(URL_SB() + "/rest/v1/ia_journal", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: CLE_ADMIN(),
        Authorization: "Bearer " + CLE_ADMIN(),
        Prefer: "return=minimal",
      },
      body: JSON.stringify(corps),
      signal,
    });
    return r.status;
  }, TIMEOUT_BASE_MS);
  try {
    if (await ecrire({ ...ligne, demande }) === 400) await ecrire(ligne);
  } catch (_e) { /* le journal n'a jamais le droit de casser l'appel */ }
}

/* ---------------------------------------------------------------------------
   L'ALERTE — UNE PAR INCIDENT, ET JAMAIS SUR LE CHEMIN CRITIQUE (01/09/2026)

   Depuis que le plafond par utilisateur est supprimé (voir `config.ts`), plus
   rien ne PRÉVIENT qu'une panne ou une boucle a vidé le quota partagé. Ces deux
   fonctions sont le signal qui reste.

   TROIS RÈGLES, ET ELLES SONT TOUTES LÀ POUR QUE LA NOTIFICATION RESTE CROYABLE :

   · UNE SEULE ALERTE PAR INCIDENT. La bascule « ça marchait → ça ne marche
     plus » est décidée EN SQL, par un `update … where not en_panne` atomique
     (migration 018). Deux requêtes simultanées ne peuvent donc pas envoyer deux
     notifications pour une seule panne. C'est la demande d'Adrien — « je veux
     juste une notif » — et c'est aussi ce qui évite de faire couper les
     notifications de l'app pour de bon après une panne de six heures.

   · UNE RÉPONSE MALFORMÉE N'EST PAS UN INCIDENT. Un fournisseur qui répond mal
     a répondu : l'IA est debout. On n'alerte que si PERSONNE n'a répondu, ou si
     le budget global est refusé.

   · RIEN N'EST ATTENDU SUR LE CHEMIN QUI RÉUSSIT. La fermeture de l'incident
     part en tâche de fond (`EdgeRuntime.waitUntil` chez Supabase), donc elle ne
     coûte pas une milliseconde à une requête qui a marché — ce qui compte
     d'autant plus que RETOUR-10 vient d'accélérer ce chemin-là.
--------------------------------------------------------------------------- */
async function arrierePlan(f: () => Promise<unknown>): Promise<void> {
  const p = f().catch(() => { /* une alerte ne casse jamais ce qu'elle signale */ });
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } })
    .EdgeRuntime;
  if (rt && typeof rt.waitUntil === "function") { rt.waitUntil(p); return; }
  /* Hors Supabase — les tests, un autre hébergeur — il n'y a personne pour
     tenir la promesse en vie après la réponse : on attend. Mieux vaut quelques
     millisecondes de plus qu'un incident qui ne se ferme jamais, parce qu'un
     incident resté ouvert ÉTEINT toutes les alertes suivantes. */
  await p;
}

/* Ouvre l'incident et, SI c'est la bascule, envoie la notification. La valeur
   de retour de la RPC est la seule chose qui décide : voir la migration 018. */
async function signalerPanne(motif: MotifPanne): Promise<void> {
  await arrierePlan(async () => {
    const bascule = await rpc("ia_ouvrir_incident", { p_motif: motif });
    if (bascule === true) await envoyerAlerte(motif);
  });
}

/* Appelée sur chaque réponse réussie. Le `where … and en_panne` de la fonction
   SQL fait que le cas ordinaire n'écrit rien : c'est ce qui permet de l'appeler
   à chaque fois sans créer un point de contention sur une ligne unique. */
async function signalerRetour(): Promise<void> {
  await arrierePlan(() => rpc("ia_fermer_incident", {}));
}

/* SPEC-12 (25/12/2026) — L'ANGLE MORT DE L'ALERTE. Elle ne sonne que si PERSONNE
   ne répond ; un étage mort derrière quatre vivants ne se voyait donc pas (le
   cinquième, deux fois trois semaines), ni une tâche qui échoue douze fois sur
   treize. `ia_diagnostiquer` (migration 020) tient les deux règles et ne rend que
   ce qui VIENT de tomber : la même promesse « une seule notif par panne ».
   Appelée seulement quand un étage a raté — la route qui réussit ne paie rien. */
async function diagnostiquer(): Promise<void> {
  await arrierePlan(async () => {
    const l = await rpc("ia_diagnostiquer", {});
    if (Array.isArray(l) && l.length) {
      await envoyerCharge(corpsDiagnostic(l as PanneNommee[]));
    }
  });
}

/* ---------------------------------------------------------------------------
   LA SONDE — SPEC-12 (25/12/2026). UN APPEL RÉEL PAR ÉTAGE, UNE FOIS PAR SEMAINE.

   Les étages de secours ne servent, par construction, que les jours de panne :
   en deux mois, les secondes clés n'ont jamais été appelées, OpenRouter deux
   fois. On ne découvrait donc leur mort qu'en ayant besoin d'eux.

   CE N'EST PAS UNE TÂCHE, et elle n'est pas dans `TACHES` exprès : aucun client
   ne peut la demander. Elle s'ouvre au planificateur seul, par le secret de
   `cron_secrets` — la posture de `notifier`. Elle passe par les mêmes compteurs
   et le même journal que tout le monde (tâche « sonde »).
--------------------------------------------------------------------------- */
async function secretBon(presente: string): Promise<boolean> {
  try {
    const d = await avecDelai(async (signal) => {
      const r = await fetch(URL_SB() + "/rest/v1/cron_secrets?select=valeur&nom=eq.ia-sonde",
        { headers: { apikey: CLE_ADMIN(), Authorization: "Bearer " + CLE_ADMIN() }, signal });
      return r.ok ? await r.json() : null;
    }, TIMEOUT_BASE_MS);
    const attendu = String((Array.isArray(d) && d[0] && d[0].valeur) || "");
    // Temps constant, comme `notifier` : une comparaison naïve fuit le préfixe.
    let bon = attendu.length > 0 && presente.length === attendu.length;
    for (let i = 0; i < attendu.length; i++) {
      if (presente.charCodeAt(i) !== attendu.charCodeAt(i)) bon = false;
    }
    return bon;
  } catch (_e) { return false; }
}

async function servirSonde(cors: Record<string, string>): Promise<Response> {
  const demande = crypto.randomUUID();
  const schema = {
    type: "object", properties: { texte: { type: "string" } }, required: ["texte"],
  };
  /* EN PARALLÈLE, et c'est la seule fois : cinq étages de vingt secondes à la
     suite approcheraient des 150 s de la plateforme. */
  const etages = await Promise.all((await lireFournisseurs()).map(async (f) => {
    const t0 = Date.now();
    let statut = 2;
    if (!Deno.env.get(f.cle_env)) statut = 0;
    else {
      let place = false;
      try {
        place = await rpc("ia_reserver_fournisseur", {
          p_fournisseur: f.nom, p_limite_minute: f.limite_minute, p_limite_jour: f.limite_jour,
        }) === true;
      } catch (_e) { /* base muette : étage non essayé, statut 2 */ }
      if (place) {
        const r = await appeler(f,
          'Réponds uniquement par ce JSON : {"texte":"présent"}', schema,
          duree(20000), MAX_JETONS_SORTIE);
        const o = r.brut as Record<string, unknown> | null;
        statut = !r.ok ? r.statut : (o && typeof o.texte === "string" ? 200 : 1);
      }
    }
    const ms = Date.now() - t0;
    await journaliser("sonde", f.nom, statut === 200, statut, ms, demande);
    return { nom: f.nom, modele: f.modele, statut, duree_ms: ms };
  }));
  await diagnostiquer();
  return json({ etages }, 200, cors);
}

// ---------------------------------------------------------------------------
// Qui appelle ? Le serveur d'authentification répond, jamais le client.
// Même principe que `supprimer-compte` : on ne fait confiance à aucun
// identifiant qui viendrait du corps de la requête.
// ---------------------------------------------------------------------------
async function qui(jeton: string): Promise<string | null> {
  try {
    const d = await avecDelai(async (signal) => {
      const r = await fetch(URL_SB() + "/auth/v1/user", {
        headers: { Authorization: "Bearer " + jeton, apikey: CLE_ADMIN() },
        signal,
      });
      return r.ok ? await r.json() : null;
    }, TIMEOUT_BASE_MS);
    return (d && typeof d.id === "string") ? d.id : null;
  } catch (_e) { return null; }
}

/* ---------------------------------------------------------------------------
   LE FILET DE DERNIER RECOURS, ET IL MANQUAIT.

   B-a et B-b (relecture du 10/08, second tour). Le fichier explique en tête, sur
   dix lignes, qu'une IA en panne doit être un écran NORMAL et jamais une erreur
   brute (§4.4). Il manquait précisément la ligne qui le garantit : aucun
   `try/catch` n'entourait `servir`, donc toute exception non prévue remontait
   jusqu'à `Deno.serve` et sortait en HTTP 500 — sans en-tête CORS, donc doublée
   d'une erreur CORS dans la console du navigateur.

   Deux entrées banales y suffisaient, les deux trouvées à la relecture :
     · un corps valant littéralement `null` — `req.json()` RÉUSSIT et rend
       `null`, donc le `catch` ne se déclenchait pas, et la ligne suivante
       déréférençait `null.tache` ;
     · une ligne d'`ia_fournisseurs` sans `nom` exploitable — `f.nom.indexOf`
       levait hors du `try` d'`appeler`.

   Les deux causes sont corrigées à la source (plus bas). Ce filet est là pour la
   TROISIÈME, celle qu'on n'a pas encore trouvée : un invariant censé être vrai
   ne doit pas pouvoir transformer un écran normal en erreur rouge.
--------------------------------------------------------------------------- */
export async function servir(req: Request): Promise<Response> {
  const origine = req.headers.get("Origin");
  const site = req.headers.get("Sec-Fetch-Site");

  // Le refus d'origine est prononcé AVANT tout le reste — avant les clés, avant
  // la base, avant le moindre appel sortant. Un tiers ne déclenche rien.
  if (!appelAccepte(origine, site)) {
    return new Response(
      JSON.stringify({ erreur: "origine non autorisée" }),
      { status: 403, headers: { "Content-Type": "application/json", "Vary": "Origin, Sec-Fetch-Site" } },
    );
  }
  const cors = entetesCors(origine);
  try {
    return await servirAccepte(req, cors);
  } catch (_e) {
    // On ne dit RIEN de plus au client : ni le message, ni la pile. Le mode
    // dégradé du §4.4 est indistinguable d'une IA simplement éteinte, et c'est
    // volontaire.
    return indisponible(cors);
  }
}

async function servirAccepte(req: Request, cors: Record<string, string>): Promise<Response> {
  const debut = Date.now();
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erreur: "méthode" }, 405, cors);

  // --- La sonde du planificateur. Son en-tête n'est pas dans la liste CORS :
  //     un navigateur ne peut pas l'envoyer. ---
  const secret = req.headers.get("x-cron-secret");
  if (secret !== null) {
    return await secretBon(secret) ? await servirSonde(cors)
      : json({ erreur: "réservé au planificateur" }, 401, cors);
  }

  // --- Le jeton. Obligatoire, contrairement au relais TMDB (§4.1). ---
  const entete = req.headers.get("Authorization") || "";
  const jeton = entete.replace(/^Bearer\s+/i, "").trim();
  if (!jeton) return json({ erreur: "jeton requis" }, 401, cors);
  const uid = await qui(jeton);
  if (!uid) return json({ erreur: "jeton invalide" }, 401, cors);

  // --- La tâche. Liste blanche fermée : un `tache` inconnu part en 400. ---
  let corps: Record<string, unknown> = {};
  /* `req.json()` RÉUSSIT sur le corps `null`, sur `1` et sur `"x"` : le `catch`
     ne suffit pas, il faut vérifier ce qu'on a obtenu. B-a. */
  try {
    const brut = await req.json();
    if (brut && typeof brut === "object" && !Array.isArray(brut)) {
      corps = brut as Record<string, unknown>;
    }
  } catch (_e) { /* corps illisible = tâche absente */ }
  const tache = typeof corps.tache === "string" ? corps.tache : "";
  /* R4 (relecture du 10/08) — `TACHES[tache]` TROUVAIT LES MEMBRES HÉRITÉS.
     `constructor`, `toString`, `hasOwnProperty` et `valueOf` viennent
     d'`Object.prototype` : ils passaient le garde et repartaient en 200
     `{indisponible:true}` au lieu du 400 que le §6 exige. Sans conséquence —
     aucun fournisseur appelé, aucun budget consommé — mais une liste blanche
     qui laisse passer quatre noms n'est plus tout à fait fermée. */
  if (!Object.prototype.hasOwnProperty.call(TACHES, tache)) {
    return json({ erreur: "tâche inconnue" }, 400, cors);
  }

  // Relie entre elles les lignes de CETTE demande (voir `journaliser`).
  const demande = crypto.randomUUID();
  // `rate` : un étage APPELÉ n'a rien livré de bon — la seule chose qui vaille un
  // diagnostic. Une réponse invalide (1) en est, un étage sauté non.
  let rate = false;
  const noter = (f: string | null, ok: boolean, statut: number, ms: number) => {
    if (!ok && (statut < 2 || statut === 4 || statut >= 100)) rate = true;
    return journaliser(tache, f, ok, statut, ms, demande);
  };

  const gabarit = construire(tache, corps.params);
  // Des paramètres inexploitables ne sont pas une erreur du client : ils
  // signifient qu'il n'y a rien à écrire. Dégradé, comme le reste.
  if (!gabarit) return indisponible(cors);

  // --- Les budgets (§4.2). Réservés AVANT d'appeler qui que ce soit. ---
  let budgetOk = true;
  try {
    budgetOk = await rpc("ia_reserver_budget", {
      p_uid: uid, p_max_utilisateur: BUDGET_UTILISATEUR_JOUR, p_max_global: BUDGET_GLOBAL_JOUR,
    }) === true;
  } catch (_e) {
    // La base ne répond pas. ON REFUSE, et c'est le sens de ce garde-fou :
    // sans compteur, on ne sait plus ce qu'on dépense. Un budget qu'on ne peut
    // pas lire vaut un budget atteint.
    budgetOk = false;
  }
  if (!budgetOk) {
    await noter(null, false, 3, Date.now() - debut);
    /* LE BUDGET REFUSÉ EST UN INCIDENT. Depuis que le plafond par utilisateur
       ne mord plus (voir `config.ts`), il ne reste qu'une raison de passer ici :
       le plafond GLOBAL du jour est atteint — c'est-à-dire, très exactement, la
       situation qu'Adrien veut savoir. La base injoignable y mène aussi, mais
       elle ferait alors échouer `ia_ouvrir_incident` de la même façon : pas
       d'alerte, pas de fausse alerte. */
    await signalerPanne("quota");
    return indisponible(cors);
  }

  // --- L'échelle, à partir de l'étage de départ de la tâche (§4.2). ---
  const conf = TACHES[tache];
  // Les durées de CETTE tâche (SPEC-12) — voir le type `Tache`.
  const budgetTempsMs = budgetImposeMs || duree(conf.temps_requete ?? TIMEOUT_REQUETE_MS);
  const tempsAppel = duree(conf.temps_appel ?? TIMEOUT_MS);
  const tempsDepart = duree(conf.temps_depart ??
    (conf.escalade_vers ? TIMEOUT_DEPART_MS : conf.temps_appel ?? TIMEOUT_MS));
  const plancher = duree(PLANCHER_ETAGE_MS);
  const tous = await lireFournisseurs();
  const premierEtage = tous.find((x) => x.rang >= conf.etage_depart);

  /* R3 (relecture du 10/08) — LE BUDGET SE REND QUAND RIEN N'ABOUTIT. Il était
     réservé avant la boucle et jamais rendu : une journée où toute la chaîne
     est en panne consommait les trente unités de chaque personne pour zéro
     texte, et le lendemain quelqu'un pouvait se retrouver à court sans avoir
     jamais rien reçu.
     RETOUR-10 §1 (01/09/2026) — IL PEUT Y AVOIR DEUX RÉSERVATIONS. Une escalade
     demande une seconde réponse d'IA pour la même phrase, et la spec veut que
     les budgets s'appliquent aux deux appels. On rend donc AUTANT qu'on a pris,
     pas « une fois » : rendre une seule unité sur deux prises laissait fuir un
     budget, et une fuite de compteur ne se voit qu'au bout de plusieurs jours. */
  let budgetsPris = 1;
  const rendreBudget = async () => {
    while (budgetsPris > 0) {
      budgetsPris--;
      try { await rpc("ia_rendre_budget", { p_uid: uid }); } catch (_e) { /* tant pis */ }
    }
  };

  /* ---------------------------------------------------------------------
     UN PASSAGE D'ÉCHELLE — extrait en fonction pour RETOUR-10 §1.

     La boucle était en ligne tant qu'il n'y avait qu'un seul parcours. Il y en
     a maintenant deux au plus : celui qui part de l'étage de la tâche, et, si
     la réponse ne vaut rien, celui qui repart du modèle fort.

     `tentes` retient les étages DÉJÀ VISITÉS — y compris ceux qu'on a sautés
     parce que leur compteur était plein ou leur clé absente. Rejouer un étage
     saturé dans la même requête ne pourrait rien donner (la fenêtre n'a pas eu
     le temps de se rouvrir) et écrirait une seconde ligne de journal
     identique : le taux d'escalade, qui est le chiffre que la spec demande de
     mesurer, deviendrait illisible.

     Trois issues, et elles ne veulent pas dire la même chose :
       · `{propre}`     — un fournisseur a répondu, et sa réponse est valide ;
       · `{malformee}`  — un fournisseur a répondu, sa réponse ne vaut rien.
                          On ne descend PAS l'échelle (§4.4) : il a répondu, il
                          a juste mal répondu, et payer un second étage pour la
                          même phrase serait payer deux fois. C'est le passage
                          appelant qui décide d'escalader ou non ;
       · `{}`           — personne n'a répondu : saturés, en panne, ou plus de
                          temps.
  --------------------------------------------------------------------- */
  const tentes: Record<string, true> = {};

  /* POURQUOI ON COMPTE LES DEUX SORTES D'ÉCHEC (01/09/2026). L'alerte doit
     nommer la panne, et il y en a deux qui ne se disent pas pareil : « quota
     atteint » (c'est nous qui avons tout consommé, ça repart demain) et « IA
     injoignable » (personne ne répond, ça peut repartir dans cinq minutes).
     Annoncer l'une pour l'autre serait faux une fois sur deux, et une alerte
     fausse ne se croit plus — ce qu'on ne peut pas se permettre du seul signal
     qui reste. On ne dit « quota » que si TOUS les refus étaient des
     saturations : dès qu'un fournisseur est réellement tombé, « aucun
     fournisseur ne répond » est la phrase vraie. */
  const echecs = { saturation: 0, panne: 0 };

  /* ---- RETOUR-12 GARDE-FOU 1 (13/09/2026) — JAMAIS DEUX FOIS LE MÊME MODÈLE
     APRÈS UNE PANNE.

     Les deux clés d'un même modèle sont un SECOURS DE QUOTA, pas deux chances
     de répondre. La distinction se lit sur le motif du refus :
       · 429 — le fournisseur va bien, il nous rationne. Le jumeau porte un
         autre compte, donc un autre compteur : on l'essaie, c'est exactement ce
         pour quoi la migration 017 l'a créé.
       · délai, 5xx, réponse tronquée — c'est le MODÈLE qui n'a pas livré. Le
         jumeau lui reposerait la même question dans le même moteur, et paierait
         huit secondes de plus pour le même silence. On saute au modèle suivant.
     UNE EXCEPTION depuis le 26/12/2026 : le 503 RAPIDE, voir `SURCHARGE_RAPIDE_MS`.
     Ce qui n'entre PAS dans ce sac, et il faut le dire parce que c'est
     contre-intuitif : un 401/403 parle de la CLÉ, pas du modèle, et le jumeau en
     porte justement une autre. Il reste donc essayé.

     LA RÉPONSE TRONQUÉE (statut 4) EST DANS LE SAC, elle, et c'est un choix.
     `tronquee` dit que le modèle a buté sur `MAX_JETONS_SORTIE` : le jumeau
     bute au même endroit sur la même consigne, après avoir de nouveau consommé
     ses jetons. C'est le refus le plus CHER de la liste, et le rejouer à
     l'identique est la seule chose qu'il ne faut surtout pas faire.

     C'est le `modele` qui identifie, jamais le `nom` : `gemini-flash` et
     `gemini-flash-2` sont deux noms pour `gemini-3.6-flash`, et c'est
     précisément ce que la migration 017 a séparé — le nom dit le compte, la
     colonne `modele` dit le moteur. */
  const modelesTombes: Record<string, true> = {};

  /* ---- RETOUR-12 GARDE-FOU 2 — AU PLUS TROIS ÉTAGES PAYANTS.
     Incrémenté APRÈS `appeler`, jamais avant : un étage sauté ne compte pas.
     Voir `MAX_ETAGES_APPELES` pour la raison, qui n'est pas évidente. */
  let appels = 0;

  const parcourir = async (
    depuis: number, bloc?: string,
  ): Promise<{ propre?: unknown; malformee?: boolean }> => {
  for (const f of tous.filter((x) =>
    x.rang >= depuis && !tentes[x.nom] && (!bloc || x.modele === bloc)
  )) {
    /* L'HORLOGE REPART À CHAQUE ÉTAGE. Voir `journaliser` : `duree_ms` mesure
       l'étage, pas la requête. */
    const departEtage = Date.now();

    /* LE PLAFOND D'ÉTAGES PAYANTS. Posé avant le budget de temps parce qu'il
       est plus dur : il ne dépend d'aucune horloge, donc il est vrai même sur
       une machine qui a passé sa journée en pause.

       IL NE COMPTE PAS COMME UNE PANNE, et c'est la seule subtilité de ces
       trois lignes. `echecs` ne sert qu'à CHOISIR LE MOT de l'alerte — « quota
       atteint » si tout était saturé, « IA injoignable » dès qu'un fournisseur
       est réellement tombé. Or nous arrêter nous-mêmes n'est le symptôme de
       rien : si les étages essayés avaient tous rendu 429, la phrase vraie
       reste « quota atteint ». Ajouter une panne ici ferait dire à la
       notification l'exact contraire de ce qui s'est passé — et une alerte qui
       se trompe une fois sur deux cesse d'être lue, ce qui est le seul signal
       qu'il nous reste depuis que le plafond par personne a disparu. */
    if (appels >= MAX_ETAGES_APPELES) {
      await noter(f.nom, false, 7, 0);
      break;
    }

    /* LA BORNE DE TEMPS DE LA REQUÊTE (01/09/2026, resserrée le 13/09). On
       regarde l'heure AVANT d'engager un étage ; voir `TIMEOUT_REQUETE_MS`.
       La ligne de journal est là pour qu'on puisse compter ces arrêts — sans
       elle, une échelle tronquée ressemblerait à une échelle épuisée.

       RETOUR-12 : ON S'ARRÊTE AU PLANCHER, PLUS À ZÉRO. Il restait jusqu'ici
       « du budget » tant qu'il en restait une milliseconde, et l'étage partait
       quand même avec ses huit secondes à lui. Maintenant que le délai d'un
       appel est borné par ce reste (`appeler(..., restant)`), engager un étage
       avec 80 ms devant lui ne produirait qu'un 599 certain, une place de quota
       prise et une ligne de journal trompeuse. Voir `PLANCHER_ETAGE_MS`.

       LE PLANCHER NE S'APPLIQUE PAS AU PREMIER ÉTAGE, et ce n'est pas un
       aménagement pour les tests. Renoncer AVANT d'avoir appelé qui que ce soit,
       c'est garantir le dégradé sans avoir rien tenté — alors que le plancher
       existe pour l'inverse : ne pas engager un étage SUPPLÉMENTAIRE qui n'a
       plus la place d'aboutir. Le premier prend donc ce qu'il reste, quoi qu'il
       reste. En service il reste toujours près de dix secondes ; c'est sous
       budget resserré — les cas de test, une base qui a traîné — que la
       différence se voit, et elle se voit alors comme une échelle VIDE au lieu
       de courte. Un garde-fou qui ne tient que sur les valeurs de production
       n'est pas un garde-fou, c'est une coïncidence. */
    const restant = budgetTempsMs - (departEtage - debut);
    if (appels > 0 && restant < plancher) {
      /* Pas de panne comptée ici non plus — même raison qu'au plafond
         d'étages : c'est NOTRE montre qui arrête l'échelle, pas un fournisseur
         qui tombe. Elle en comptait une jusqu'ici, ce qui faisait dire « IA
         injoignable » à une journée de 429 dont l'échelle avait simplement
         traîné. Le budget est deux fois plus serré depuis ce lot : ce chemin,
         qui était rare, devient ordinaire, et son défaut avec lui. */
      await noter(f.nom, false, 5, 0);
      break;
    }
    /* L'étage est VISITÉ à partir d'ici — même s'il est sauté deux lignes plus
       bas. Voir le pavé de `parcourir` : un étage visité ne se rejoue pas. */
    tentes[f.nom] = true;

    /* LE JUMEAU D'UN MODÈLE TOMBÉ — garde-fou 1, voir `modelesTombes`. Sauté
       AVANT la clé et avant la réservation : c'est un refus gratuit, il ne doit
       ni coûter un aller-retour de base, ni compter comme un étage payant. */
    if (modelesTombes[f.modele]) {
      /* Pas de panne comptée : elle l'a DÉJÀ été sur l'étage qui est réellement
         tombé — c'est lui qui a rempli `modelesTombes`. La recompter ici ferait
         peser deux voix à un seul incident dans le choix du mot de l'alerte. */
      await noter(f.nom, false, 6, Date.now() - departEtage);
      continue;
    }

    /* UN ÉTAGE SANS CLÉ SE SAUTE AVANT DE RÉSERVER SA PLACE. `appeler` sait
       déjà rendre le statut 0 quand le secret manque — mais il le fait APRÈS
       que le compteur a été réservé, donc il faut ensuite le rembourser : deux
       allers-retours de base pour un étage dont on savait d'avance qu'il ne
       partirait pas. C'est le cas ORDINAIRE tant que `GEMINI_API_KEY2` n'est
       pas posée, et il tombe précisément sur le chemin déjà dégradé, celui
       qu'on n'a aucune envie de ralentir davantage. */
    if (!Deno.env.get(f.cle_env)) {
      await noter(f.nom, false, 0, Date.now() - departEtage);
      echecs.panne++;
      continue;
    }

    // ON N'APPELLE PAS UN FOURNISSEUR DONT LE COMPTEUR DIT QU'IL EST PLEIN.
    // C'est la phrase du §4.2, et c'est cette ligne-là. Quand les limites sont
    // inconnues (`null`, cas des deux étages Gemini au 10/08), la réservation
    // passe toujours : c'est alors le 429 plus bas qui fait le travail.
    let place = true;
    try {
      place = await rpc("ia_reserver_fournisseur", {
        p_fournisseur: f.nom, p_limite_minute: f.limite_minute, p_limite_jour: f.limite_jour,
      }) === true;
    } catch (_e) { place = false; }
    if (!place) {
      // Le compteur a dit non : on le NOTE, sinon le journal ne saura pas
      // distinguer « étage sauté parce que plein » de « étage jamais atteint ».
      await noter(f.nom, false, 2, Date.now() - departEtage);
      echecs.saturation++;
      continue;
    }

    /* LE RESTE SE RECALCULE ICI, ET PAS PLUS HAUT. Entre le contrôle de budget
       et cette ligne, il y a eu la réservation du compteur — un aller-retour de
       base qui a le droit de prendre jusqu'à `TIMEOUT_BASE_MS`. Passer le
       `restant` d'il y a trois secondes rendrait la borne fausse d'autant.

       LE `max` AVEC LE PLANCHER NE SERT QUE LE PREMIER ÉTAGE — le seul qui ait
       le droit de partir avec un budget déjà mangé (voir plus haut). Sans lui,
       une base qui aurait traîné lui laisserait quelques millisecondes, donc un
       599 certain : on aurait remplacé « personne n'a répondu » par « personne
       n'a eu le temps de répondre », ce qui est pire, parce que c'est nous. */
    appels++;
    /* SPEC-12 — LE MODÈLE DE DÉPART A SON PROPRE PLAFOND, et ne touche pas à la
       réserve du repli. Sans cette distinction, le premier étage mange tout et
       le suivant n'existe que dans la configuration. */
    const reste = budgetTempsMs - (Date.now() - debut);
    const auDepart = !!premierEtage && f.modele === premierEtage.modele;
    const delai = Math.max(plancher, auDepart
      ? Math.min(tempsDepart, reste - duree(conf.reserve ?? 0))
      : Math.min(tempsAppel, reste));
    const r = await appeler(f, gabarit.consigne, gabarit.schema, delai,
      conf.jetons ?? MAX_JETONS_SORTIE);

    if (r.ok) {
      const propre = valider(tache, r.brut);
      await noter(f.nom, !!propre, propre ? 200 : 1, Date.now() - departEtage);
      // RÉPONSE MALFORMÉE : ON NE DESCEND PAS L'ÉCHELLE (§4.4). Le fournisseur
      // a répondu, il a juste mal répondu. Ce qu'on en fait — dégrader, ou
      // escalader une fois — se décide plus bas, pas ici.
      if (propre) return { propre };
      return { malformee: true };
    }

    /* SPEC-12 — LE CODE 8 : COUPÉ PAR NOTRE MONTRE. Un modèle fort appelé en
       second avec trois secondes devant lui n'est pas « muet » : cinq escalades
       pressées auraient fait sonner « gemini-flash ne répond plus ». Le 599 reste
       réservé à qui a eu tout son temps. */
    const presse = r.statut === 599 && !auDepart && delai < tempsAppel;
    await noter(f.nom, false, presse ? 8 : r.statut, Date.now() - departEtage);
    /* Un 429 est une SATURATION — le fournisseur va bien, il nous rationne.
       Tout le reste est une PANNE, y compris la réponse tronquée (statut 4) :
       le fournisseur a beau avoir consommé des jetons, il n'a rien livré. */
    if (r.statut === 429) echecs.saturation++; else echecs.panne++;

    /* CE MODÈLE-LÀ N'A PAS LIVRÉ : son jumeau ne livrera pas davantage
       (garde-fou 1, voir `modelesTombes` pour le raisonnement complet). Trois
       motifs seulement — délai/réseau, erreur serveur, réponse tronquée. Le 429
       n'y est pas, c'est tout l'intérêt de la seconde clé ; les 4xx non plus,
       ils parlent de la clé ou de la requête, pas du moteur. */
    /* SAUF LA SURCHARGE RAPIDE (26/12/2026) : un 503 rendu tout de suite est un
       refus à la porte. La même minute, l'autre clé du même modèle répondait.
       Il n'a rien coûté, donc il ne prend pas non plus un des étages payants. */
    if (r.statut === 503 && Date.now() - departEtage < duree(SURCHARGE_RAPIDE_MS)) {
      appels--;
    } else if (r.statut === 599 || r.statut === 4 || (r.statut >= 500 && r.statut <= 599)) {
      modelesTombes[f.modele] = true;
    }

    if (r.statut === 429) {
      /* Ce fournisseur est plein. On le marque saturé jusqu'à la fin de la
         fenêtre CONCERNÉE — la minute par défaut, le jour si `Retry-After`
         demande plus de deux minutes. Murer les deux d'un coup, comme le
         faisait la version d'origine, condamnait un fournisseur jusqu'à minuit
         pour un simple 429 de rythme.
         On ne rend PAS la réservation : le fournisseur a bien vu la requête. */
      const fenetre = r.attente > 120 ? "jour" : "minute";
      try {
        await rpc("ia_saturer", { p_fournisseur: f.nom, p_fenetre: fenetre });
      } catch (_e) { /* tant pis */ }
    } else if (r.statut !== 4) {
      /* 5xx, délai dépassé, clé absente : l'appel n'a jamais abouti chez le
         fournisseur, donc il n'a rien à nous coûter. Sans ce remboursement, un
         étage qui bat de l'aile mangeait son quota en refus — sur les cinquante
         requêtes quotidiennes d'OpenRouter, quelques 5xx suffisaient à fermer
         la journée sans qu'une phrase ait été écrite.
         LE STATUT 4 EST EXCLU : une réponse tronquée a bel et bien consommé des
         jetons chez le fournisseur, exactement comme un 429 a consommé une
         requête. On ne se rembourse pas un travail qui a eu lieu. */
      try { await rpc("ia_rendre_fournisseur", { p_fournisseur: f.nom }); } catch (_e) { /* tant pis */ }
    }
  }
  return {};
  };

  /* =====================================================================
     RETOUR-12 (13/09/2026) — L'ESCALADE DOUBLE LA FILE, ELLE NE LA SUIT PAS.

     Décision d'Adrien, et elle repose sur un chiffre qu'on n'avait jamais
     regardé : OPENROUTER A ÉTÉ APPELÉ CINQ FOIS DEPUIS L'ORIGINE, IL N'A JAMAIS
     RENDU UNE SEULE RÉPONSE (dernier essai le 01/09). Tant que le premier
     passage descendait TOUTE l'échelle avant d'escalader, une tâche partie du
     modèle léger consommait son dernier étage payant sur un fournisseur qui ne
     répond pas — et arrivait au modèle fort à court de budget, quand elle y
     arrivait.

     LE PREMIER PASSAGE EST DONC BORNÉ AU MODÈLE DE DÉPART (`bloc`) : les deux
     clés du léger, et rien d'autre. L'escalade repart ensuite du rang 1 et
     parcourt le reste dans l'ordre de la table, ce qui donne 3 → 4 → 1 → 2 → 5.
     L'ordre déclaré dans `ia_fournisseurs` reste la source de vérité — on ne
     réordonne aucune ligne, on insère seulement l'escalade avant la fin de la
     file. OpenRouter garde sa place de dernier recours ; il est simplement
     devenu le dernier pour de bon.

     `bloc` N'EST POSÉ QUE SI LA TÂCHE SAIT ESCALADER, et l'oublier serait le
     défaut le plus grave de ce lot : sans escalade, borner le premier passage
     enfermerait `suggestions_famille` sur les deux seuls étages du modèle fort
     et lui retirerait en silence les trois étages de secours. Elle part du rang
     1 sans `escalade_vers` — donc pas de `bloc`, donc l'échelle entière, comme
     avant ce lot.

     On lit le modèle sur le PREMIER ÉTAGE RÉELLEMENT DISPONIBLE à partir du
     rang de départ, jamais sur le rang exact : `rang` n'est pas une clé, une
     ligne peut être inactive ou mal formée, et `tous` est déjà filtré.
  ===================================================================== */
  const bloc = conf.escalade_vers && premierEtage ? premierEtage.modele : undefined;
  let res = await parcourir(conf.etage_depart, bloc);

  /* =====================================================================
     RETOUR-10 §1 — DÉMARRER SUR LE PETIT MODÈLE, N'ESCALADER QU'AU BESOIN
     (01/09/2026, généralisé aux neuf tâches le 13/09 — voir `config.ts`)

     MESURÉ DANS `ia_journal` LE 31/08, sur `interpreter_recherche` :
       · gemini-flash      7 succès, MÉDIANE 3 983 ms (2 910 → 7 895)
       · gemini-flash      2 délais dépassés : 8 096 ms perdus, puis bascule
       · gemini-flash-lite 2 succès, MÉDIANE 949 ms (945 → 953)
     Pire cas mesuré : 8 s de délai + 1 s = NEUF SECONDES pour une phrase
     simple. Découper une phrase en critères ne demande pas de culture
     générale — c'est de l'analyse de texte, et le petit modèle la fait en une
     seconde avec une régularité parfaite.

     DEUX CHEMINS, ET ILS NE COÛTENT PAS LA MÊME CHOSE :

     · UN FOURNISSEUR A RÉPONDU, ET SA RÉPONSE NE VAUT RIEN (`malformee`).
       C'est l'escalade au sens de la spec : on redemande LA MÊME PHRASE à un
       autre modèle, plus fort. La spec veut que « les budgets s'appliquent aux
       deux » — donc une SECONDE réservation, et si elle est refusée on
       n'escalade pas. Deuxième réponse d'IA, deuxième unité.

     · PERSONNE N'A RÉPONDU (saturés, en panne, plus de temps). Là il n'y a pas
       eu de première réponse : on continue simplement l'échelle sur les étages
       que l'étage de départ avait mis hors de portée, SANS seconde unité. Sans
       ce chemin, faire partir la tâche du rang 3 lui aurait fait perdre pour de
       bon les deux meilleurs étages — un lot de VITESSE aurait coûté de la
       DISPONIBILITÉ, ce que personne n'a demandé.

     UNE SEULE FOIS, JAMAIS DEUX : `parcourir` ne rejoue aucun étage déjà
     visité, donc le second passage s'arrête tout seul quand il ne reste rien.
     Et les deux appels sont dans `ia_journal`, ce qui rend le taux d'escalade
     mesurable après coup — la spec le demande explicitement.

     INTERDIT PAR LA SPEC, et le code le respecte par construction : lancer les
     deux modèles EN PARALLÈLE. Il n'y a qu'un seul `await` à la fois.
  ===================================================================== */
  let escalade = false;
  if (!res.propre && conf.escalade_vers && conf.escalade_vers < conf.etage_depart) {
    let permis = true;
    if (res.malformee) {
      // Le cas « il a répondu, mal » : c'est une seconde réponse d'IA, donc une
      // seconde unité de budget. Refusée → on dégrade, comme avant ce lot.
      permis = meriteEscalade(tache, res.propre || null);
      if (permis) {
        let ok2 = false;
        try {
          ok2 = await rpc("ia_reserver_budget", {
            p_uid: uid, p_max_utilisateur: BUDGET_UTILISATEUR_JOUR, p_max_global: BUDGET_GLOBAL_JOUR,
          }) === true;
        } catch (_e) { ok2 = false; }
        if (ok2) budgetsPris++;
        else {
          await noter(null, false, 3, Date.now() - debut);
          permis = false;
        }
      }
    }
    if (permis) {
      const suite = await parcourir(conf.escalade_vers);
      // Un second passage qui ne donne rien laisse le premier verdict tel quel.
      if (suite.propre) { res = suite; escalade = true; }
      else if (suite.malformee) res = suite;
    }
  }

  if (res.propre) {
    /* `escalade` VOYAGE AVEC LA RÉPONSE. Le client n'en a pas besoin pour
       fonctionner — il déduit l'attente longue de sa propre montre — mais sans
       ce champ, rien ne permettrait de vérifier après coup que ce qu'il a
       affiché correspondait à ce qui s'est vraiment passé. Un champ inconnu de
       plus est sans effet côté client : il ne lit que `mode`, `filtres` et
       `titres`. */
    const corpsRep = escalade
      ? { ...(res.propre as Record<string, unknown>), escalade: true }
      : res.propre;
    /* L'IA RÉPOND : s'il y avait un incident ouvert, il est clos — et le
       prochain aura donc le droit d'alerter. En tâche de fond, pour ne rien
       coûter à la requête qui vient de réussir. */
    await signalerRetour();
    // La demande a abouti, mais un étage est tombé en route : est-il mort ?
    if (rate) await diagnostiquer();
    return json(corpsRep, 200, cors);
  }

  await rendreBudget();

  /* UNE RÉPONSE MALFORMÉE N'EST PAS UNE PANNE. Un fournisseur a répondu : l'IA
     est debout, elle a juste mal écrit une fois. Alerter ici ferait sonner le
     téléphone pour un incident qui n'existe pas, et une alerte qui se trompe
     cesse d'être lue. On n'ouvre l'incident que si PERSONNE n'a répondu. */
  if (!res.malformee) {
    /* « QUOTA » NE SE DIT QUE SI TOUT ÉTAIT SATURÉ. Un seul fournisseur
       réellement tombé, et « aucun fournisseur ne répond » devient la phrase
       vraie. Une échelle vide — aucun fournisseur configuré — tombe aussi ici,
       et c'est bien « injoignable » qu'il faut dire alors : personne n'a
       rationné quoi que ce soit, il n'y avait personne. */
    const quota = echecs.saturation > 0 && echecs.panne === 0;
    await signalerPanne(quota ? "quota" : "injoignable");
  }
  await diagnostiquer();

  // Tous épuisés. `{indisponible:true}`, HTTP 200, et le client ne montre rien.
  return indisponible(cors);
}
