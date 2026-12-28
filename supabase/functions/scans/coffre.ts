// Lecteur manga — lister et effacer chez Backblaze (SPEC-13 lot B, 28/12/2026).
//
// PARTAGÉ avec `supprimer-compte`, qui doit effacer les images AVANT le compte.
//
// EFFACER VEUT DIRE EFFACER CHAQUE VERSION. Un effacement ordinaire ne fait que
// MASQUER le fichier : il continue d'occuper les 10 Go. On liste donc toutes les
// versions, on les efface une à une, puis on relit pour le croire.

import { createHash } from "node:crypto";
import { appelSigne, balises, type Coffre } from "./s3.ts";

// Backblaze a répondu autre chose que ce qu'on attendait. On garde le statut et
// le code, jamais le message : il peut citer l'identifiant de la clé.
export class ErreurCoffre extends Error {
  constructor(public statut: number, public code?: string) { super("backblaze " + statut); }
}

export type Version = { objet: string; version: string; taille: number; derniere: boolean };

const SECRETS = ["B2_KEY_ID", "B2_APPLICATION_KEY", "B2_BUCKET"];

// Un secret collé avec une espace ou un retour à la ligne donne un 403
// incompréhensible : on les retire. Le NOM d'un secret absent se dit, sa valeur
// jamais.
export function ouvrirCoffre(): { coffre: Coffre } | { absents: string[] } {
  const v = SECRETS.map((n) => (Deno.env.get(n) || "").trim());
  const absents = SECRETS.filter((_, i) => !v[i]);
  return absents.length ? { absents } : { coffre: { id: v[0], cle: v[1], bucket: v[2] } };
}

const clair = (s: string) =>
  s.replace(/&(lt|gt|quot|apos|#39|amp);/g, (_, e) =>
    ({ lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", amp: "&" } as Record<string, string>)[e]);

async function refuser(r: Response): Promise<never> {
  const c = balises(await r.text(), "Code")[0] || "";
  throw new ErreurCoffre(r.status, /^[A-Za-z]{1,60}$/.test(c) ? c : undefined);
}

// Toutes les versions sous un préfixe (vide = tout le bucket), marqueurs
// d'effacement compris. Une page en porte 1 000 et compte pour un appel de
// classe C ; le bucket plein en demande une cinquantaine, sur 2 500 par jour.
export async function versions(c: Coffre, prefixe: string): Promise<Version[]> {
  const l: Version[] = [];
  let suite: Record<string, string> = {};
  for (;;) {
    const r = await appelSigne(c, { methode: "GET", requete: { versions: "", prefix: prefixe, "max-keys": "1000", ...suite } });
    if (!r.ok) await refuser(r);
    const xml = await r.text();
    for (const m of xml.matchAll(/<(Version|DeleteMarker)>([\s\S]*?)<\/\1>/g)) {
      const un = (n: string) => clair(balises(m[2], n)[0] || "");
      const objet = un("Key"), version = un("VersionId");
      if (!objet || !version) throw new ErreurCoffre(200, "ListeIllisible");
      l.push({ objet, version, taille: Number(un("Size") || 0), derniere: m[1] === "Version" && un("IsLatest") !== "false" });
    }
    if (balises(xml, "IsTruncated")[0] !== "true") return l;
    const cle = clair(balises(xml, "NextKeyMarker")[0] || ""), ver = clair(balises(xml, "NextVersionIdMarker")[0] || "");
    // Une suite annoncée sans repère : s'arrêter là ferait croire à une liste
    // complète, et tout le reste passerait inaperçu.
    if (!cle || (cle === suite["key-marker"] && ver === suite["version-id-marker"])) throw new ErreurCoffre(200, "ListeIncomplete");
    suite = { "key-marker": cle, ...(ver ? { "version-id-marker": ver } : {}) };
  }
}

const sur = (t: string) => t.replace(/[&<>"]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as Record<string, string>)[x]);

// PAR LOTS DE MILLE, et ce n'est pas du confort : trois mangas complets font
// cinquante mille images. Une par une, supprimer le compte dépasserait le temps
// maximal d'une fonction Edge ; par lots, ce sont cinquante appels.
export async function effacerVersions(c: Coffre, l: Version[]): Promise<void> {
  for (let i = 0; i < l.length; i += 1000) {
    const corps = `<Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Quiet>true</Quiet>` +
      l.slice(i, i + 1000).map((v) => `<Object><Key>${sur(v.objet)}</Key><VersionId>${sur(v.version)}</VersionId></Object>`).join("") + `</Delete>`;
    const r = await appelSigne(c, {
      methode: "POST", requete: { delete: "" }, corps,
      entetes: { "content-type": "application/xml", "content-md5": createHash("md5").update(corps).digest("base64") },
    });
    if (!r.ok) await refuser(r);
    // Un lot répond 200 MÊME quand des fichiers ont été refusés : ils sont listés.
    const erreurs = [...(await r.text()).matchAll(/<Error>([\s\S]*?)<\/Error>/g)].map((m) => balises(m[1], "Code")[0] || "");
    if (erreurs.some((e) => e !== "NoSuchVersion" && e !== "NoSuchKey")) throw new ErreurCoffre(200, "EffacementRefuse");
  }
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PREFIXE = new RegExp(`^${UUID}/(${UUID})?$`);

// Des dossiers entiers, et la preuve qu'ils sont vides. Au-delà de vingt, une
// seule liste du bucket coûte moins qu'une liste par dossier.
export async function effacerDossiers(c: Coffre, prefixes: string[]): Promise<void> {
  // Un préfixe vide effacerait TOUT le bucket.
  if (!prefixes.every((p) => PREFIXE.test(p))) throw new Error("préfixe refusé");
  if (!prefixes.length) return;
  const voulus = new Set(prefixes);
  const lister = async () => {
    if (prefixes.length <= 20) return (await Promise.all(prefixes.map((p) => versions(c, p)))).flat();
    return (await versions(c, "")).filter((v) => voulus.has(v.objet) || voulus.has(v.objet.slice(0, 37)));
  };
  const l = await lister();
  if (!l.length) return;
  await effacerVersions(c, l);
  if ((await lister()).length) throw new ErreurCoffre(200, "IlResteDesVersions");
}
