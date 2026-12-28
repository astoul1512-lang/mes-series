// Lecteur manga — la preuve de la clé (SPEC-13 lot B, 28/12/2026).
//
// RIEN D'AUTRE NE SE CONSTRUIT TANT QUE CECI N'EST PAS VERT. Trois choses ne se
// lisent dans aucune documentation de Backblaze et décident de la suite : la clé
// sait-elle écrire, lire et effacer ; une adresse signée pour N octets refuse-t-
// elle un fichier plus gros ; un effacement libère-t-il vraiment la place, ou ne
// fait-il que masquer le fichier.
//
// CE QUE LA RÉPONSE CONTIENT : un nom d'étape, réussi ou non, un statut HTTP et
// le CODE d'erreur de Backblaze. Jamais le message d'erreur (il peut citer
// l'identifiant de la clé), jamais une adresse signée, jamais une clé. Et rien
// n'est écrit dans les journaux.

import { createHash } from "node:crypto";
import { adresseSignee, appelSigne, type Coffre, DELAI_MS } from "./s3.ts";

export const ORIGINE_APP = "https://astoul1512-lang.github.io";
const ORIGINE_TIERCE = "https://exemple.invalid";
const TYPE = "application/octet-stream";

export type Etape = { etape: string; ok: boolean; statut?: number; code?: string };

const balises = (xml: string, nom: string) =>
  [...xml.matchAll(new RegExp(`<${nom}>([^<]*)</${nom}>`, "g"))].map((m) => m[1]);
async function codeDe(r: Response): Promise<string | undefined> {
  const c = balises(await r.text(), "Code")[0] || "";
  return /^[A-Za-z]{1,60}$/.test(c) ? c : undefined;
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const REGLE_CORS = `<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><CORSRule>` +
  `<AllowedOrigin>${ORIGINE_APP}</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod>` +
  `<AllowedHeader>content-type</AllowedHeader><ExposeHeader>ETag</ExposeHeader><MaxAgeSeconds>3600</MaxAgeSeconds>` +
  `</CORSRule></CORSConfiguration>`;

// Toutes les versions d'un dossier, marqueurs d'effacement compris : ce sont
// elles qui occupent la place, pas ce que montre une liste ordinaire.
async function versions(c: Coffre, prefixe: string) {
  const r = await appelSigne(c, { methode: "GET", requete: { versions: "", prefix: prefixe } });
  if (!r.ok) return { statut: r.status, code: await codeDe(r), liste: null };
  const xml = await r.text();
  const blocs = [...xml.matchAll(/<(Version|DeleteMarker)>([\s\S]*?)<\/\1>/g)].map((m) => m[2]);
  return {
    statut: r.status, code: undefined,
    liste: blocs.map((b) => ({ objet: balises(b, "Key")[0] || "", version: balises(b, "VersionId")[0] || "" })),
  };
}

export async function prouver(c: Coffre, attente = 1500): Promise<Etape[]> {
  const etapes: Etape[] = [];
  const noter = (etape: string, ok: boolean, statut?: number, code?: string) => {
    etapes.push({ etape, ok, ...(statut ? { statut } : {}), ...(code ? { code } : {}) });
    return ok;
  };
  // Une étape qui casse (réseau, délai) est un échec nommé, pas une fonction morte.
  const tenter = async (etape: string, f: () => Promise<boolean>) => {
    try { return await f(); } catch (e) {
      return noter(etape, false, undefined, (e as Error).name === "TimeoutError" ? "Delai" : "Reseau");
    }
  };

  const dossier = "preuve/" + crypto.randomUUID() + "/";
  const contenu = crypto.getRandomValues(new Uint8Array(1000));
  const envoyer = async (objet: string, corps: Uint8Array<ArrayBuffer>) =>
    fetch(await adresseSignee(c, { methode: "PUT", objet, secondes: 120, taille: 1000, type: TYPE }), {
      method: "PUT", headers: { "Content-Type": TYPE }, body: corps, signal: AbortSignal.timeout(DELAI_MS),
    });

  const envoye = await tenter("envoi", async () => {
    const r = await envoyer(dossier + "a", contenu);
    return noter("envoi", r.ok, r.status, await codeDe(r));
  });

  if (envoye) {
    await tenter("lecture", async () => {
      const r = await fetch(await adresseSignee(c, { methode: "GET", objet: dossier + "a", secondes: 120 }), {
        signal: AbortSignal.timeout(DELAI_MS),
      });
      if (!r.ok) return noter("lecture", false, r.status, await codeDe(r));
      const lu = new Uint8Array(await r.arrayBuffer());
      const pareil = lu.length === contenu.length && lu.every((x, i) => x === contenu[i]);
      return noter("lecture", pareil, r.status, pareil ? undefined : "ContenuDifferent");
    });
    // Signée pour 1 000 octets, on en envoie 2 000. RÉUSSI = REFUSÉ.
    await tenter("taille_refusee", async () => {
      const r = await envoyer(dossier + "b", new Uint8Array(2000));
      const code = await codeDe(r);
      return noter("taille_refusee", r.status >= 400 && r.status < 500, r.status, code);
    });
  }

  // L'effacement tourne même si l'envoi a échoué : un envoi coupé a pu écrire.
  await tenter("effacement", async () => {
    const v = await versions(c, dossier);
    if (!v.liste) return noter("effacement", false, v.statut, v.code);
    if (envoye && !v.liste.length) return noter("effacement", false, v.statut, "FichierIntrouvable");
    for (const x of v.liste) {
      const r = await appelSigne(c, { methode: "DELETE", objet: x.objet, requete: { versionId: x.version } });
      if (!r.ok) return noter("effacement", false, r.status, await codeDe(r));
      await r.body?.cancel();
    }
    return noter("effacement", true);
  });
  await tenter("plus_rien", async () => {
    const v = await versions(c, dossier);
    return noter("plus_rien", !!v.liste && !v.liste.length, v.statut, v.code || (v.liste?.length ? "IlResteDesVersions" : undefined));
  });

  if (!envoye) return etapes; // La clé ne marche pas : inutile de toucher aux réglages.

  // LA RÈGLE CORS. On lit avant d'écrire : poser une règle REMPLACE toutes les
  // autres, et une règle qu'on n'a pas posée ne s'efface pas en silence.
  const posee = await tenter("cors_pose", async () => {
    const avant = await appelSigne(c, { methode: "GET", requete: { cors: "" } });
    const xml = await avant.text();
    if (avant.ok) {
      const autres = balises(xml, "AllowedOrigin").filter((o) => o !== ORIGINE_APP);
      if (autres.length) return noter("cors_pose", false, avant.status, "AutreRegleDejaPresente");
    } else if (avant.status !== 404) {
      const code = balises(xml, "Code")[0] || "";
      return noter("cors_pose", false, avant.status, /^[A-Za-z]{1,60}$/.test(code) ? code : undefined);
    }
    const r = await appelSigne(c, {
      methode: "PUT", requete: { cors: "" }, corps: REGLE_CORS,
      entetes: { "content-type": "application/xml", "content-md5": createHash("md5").update(REGLE_CORS).digest("base64") },
    });
    return noter("cors_pose", r.ok, r.status, await codeDe(r));
  });
  if (!posee) return etapes;

  // La question que posera le navigateur avant chaque envoi.
  const demander = async (origine: string) => {
    const r = await fetch(await adresseSignee(c, { methode: "PUT", objet: dossier + "c", secondes: 120, taille: 1000, type: TYPE }), {
      method: "OPTIONS",
      headers: { Origin: origine, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "content-type" },
      signal: AbortSignal.timeout(DELAI_MS),
    });
    await r.body?.cancel();
    const permis = r.headers.get("access-control-allow-origin");
    return { statut: r.status, ok: r.ok && (permis === origine || permis === "*") };
  };
  await tenter("cors_app", async () => {
    let r = await demander(ORIGINE_APP);
    // Un réglage de bucket peut mettre quelques secondes à prendre.
    for (let i = 0; i < 4 && !r.ok; i++) { await pause(attente); r = await demander(ORIGINE_APP); }
    return noter("cors_app", r.ok, r.statut);
  });
  await tenter("cors_tiers_refuse", async () => {
    const r = await demander(ORIGINE_TIERCE);
    return noter("cors_tiers_refuse", !r.ok, r.statut);
  });
  return etapes;
}
