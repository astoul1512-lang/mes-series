// Lecteur manga — parler à Backblaze B2 par son API S3 (SPEC-13 lot B, 28/12/2026).
//
// POURQUOI SIGNER À LA MAIN. L'API S3 demande une signature AWS version 4. Le
// SDK d'Amazon la fait, mais c'est une dépendance, et la règle du projet est de
// n'en avoir aucune : `crypto.subtle` suffit, et le calcul est vérifié dans
// `index.test.ts` contre l'exemple publié par Amazon.
//
// DEUX FAÇONS DE SIGNER, UN SEUL CALCUL :
//   · `adresseSignee` : une adresse temporaire que l'app utilise seule. La clé
//     ne quitte jamais le serveur ;
//   · `appelSigne` : un appel fait par le serveur lui-même (liste, effacement).

export const HOTE = "s3.eu-central-003.backblazeb2.com";
export const REGION = "eu-central-003";

export type Coffre = { id: string; cle: string; bucket: string };
type Champs = Record<string, string>;

// Le texte d'une balise XML, toutes ses occurrences. Les réponses de l'API S3 sont
// plates : un analyseur complet serait une dépendance pour rien.
export const balises = (xml: string, nom: string) =>
  [...xml.matchAll(new RegExp(`<${nom}>([^<]*)</${nom}>`, "g"))].map((m) => m[1]);

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const octets = (t: string | Uint8Array): Uint8Array<ArrayBuffer> =>
  typeof t === "string" ? enc.encode(t) : new Uint8Array(t);

export async function sha256(t: string | Uint8Array): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", octets(t)));
}
async function hmac(cle: Uint8Array<ArrayBuffer>, texte: string): Promise<Uint8Array<ArrayBuffer>> {
  const k = await crypto.subtle.importKey("raw", cle, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(texte)));
}

// `encodeURIComponent` laisse passer ! ' ( ) * alors que la signature les veut
// encodés : une seule de ces lettres dans une clé, et tout répond 403.
const code = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const chaine = (q: Champs) =>
  Object.keys(q).map((k) => code(k) + "=" + code(q[k])).sort().join("&");

export async function signature(
  o: {
    cle: string; region: string; quand: string; methode: string; chemin: string;
    requete: Champs; entetes: Champs; empreinte: string;
  },
): Promise<string> {
  const noms = Object.keys(o.entetes).sort();
  const canonique = [
    o.methode, o.chemin, chaine(o.requete),
    noms.map((n) => n + ":" + o.entetes[n].trim() + "\n").join(""),
    noms.join(";"), o.empreinte,
  ].join("\n");
  const jour = o.quand.slice(0, 8);
  const portee = `${jour}/${o.region}/s3/aws4_request`;
  const aSigner = ["AWS4-HMAC-SHA256", o.quand, portee, await sha256(canonique)].join("\n");
  let k = await hmac(enc.encode("AWS4" + o.cle), jour);
  for (const p of [o.region, "s3", "aws4_request"]) k = await hmac(k, p);
  return hex((await hmac(k, aSigner)).buffer);
}

const instant = () => new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
const cheminDe = (c: Coffre, objet: string) =>
  "/" + code(c.bucket) + (objet ? "/" + objet.split("/").map(code).join("/") : "");

// `taille` et `type` entrent dans la signature : l'app ne peut envoyer que ce
// qui a été annoncé. C'est ce qui rend le plafond de volume tenable, et c'est
// l'un des points que la preuve vérifie pour de vrai.
export async function adresseSignee(
  c: Coffre,
  o: { methode: "GET" | "PUT"; objet: string; secondes: number; taille?: number; type?: string },
): Promise<string> {
  const quand = instant();
  const entetes: Champs = { host: HOTE };
  if (o.taille !== undefined) entetes["content-length"] = String(o.taille);
  if (o.type) entetes["content-type"] = o.type;
  const requete: Champs = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${c.id}/${quand.slice(0, 8)}/${REGION}/s3/aws4_request`,
    "X-Amz-Date": quand,
    "X-Amz-Expires": String(o.secondes),
    "X-Amz-SignedHeaders": Object.keys(entetes).sort().join(";"),
  };
  const chemin = cheminDe(c, o.objet);
  const s = await signature({
    cle: c.cle, region: REGION, quand, methode: o.methode, chemin, requete, entetes,
    empreinte: "UNSIGNED-PAYLOAD",
  });
  return `https://${HOTE}${chemin}?${chaine(requete)}&X-Amz-Signature=${s}`;
}

export async function appelSigne(
  c: Coffre,
  o: { methode: string; objet?: string; requete?: Champs; corps?: string; entetes?: Champs },
): Promise<Response> {
  const quand = instant();
  const empreinte = await sha256(o.corps || "");
  const envoyes: Champs = { ...(o.entetes || {}), "x-amz-content-sha256": empreinte, "x-amz-date": quand };
  const entetes: Champs = { ...envoyes, host: HOTE };
  const chemin = cheminDe(c, o.objet || "");
  const requete = o.requete || {};
  const s = await signature({
    cle: c.cle, region: REGION, quand, methode: o.methode, chemin, requete, entetes, empreinte,
  });
  const noms = Object.keys(entetes).sort().join(";");
  const q = chaine(requete);
  return fetch(`https://${HOTE}${chemin}${q ? "?" + q : ""}`, {
    method: o.methode,
    headers: {
      ...envoyes,
      Authorization: `AWS4-HMAC-SHA256 Credential=${c.id}/${quand.slice(0, 8)}/${REGION}/s3/aws4_request, ` +
        `SignedHeaders=${noms}, Signature=${s}`,
    },
    body: o.corps,
    signal: AbortSignal.timeout(DELAI_MS),
  });
}

// Backblaze qui ne répond pas ne doit pas laisser la fonction pendue.
export const DELAI_MS = 15000;
