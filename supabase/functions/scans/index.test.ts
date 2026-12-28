// Les tests des portes et de la preuve de la clé — SPEC-13 lot B (28/12/2026).
//
//     deno test --allow-env supabase/functions/scans/index.test.ts
//
// AUCUN APPEL RÉSEAU : `fetch` est remplacé par un faux Supabase et un faux
// Backblaze, qui sait aussi MENTIR. Une preuve qui dit « réussi » quand
// Backblaze se comporte mal est pire que pas de preuve : chaque cas de mensonge
// ci-dessous est un échec que la preuve doit nommer.
import { signature } from "./s3.ts";
import { servir } from "./relais.ts";

function egal(a: unknown, b: unknown, msg = ""): void {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg} : attendu ${y}, obtenu ${x}`);
}

const APP = "https://astoul1512-lang.github.io";
const OUI = "00000000-0000-4000-8000-000000000001", NON = "00000000-0000-4000-8000-000000000002";
const SECRET = "SECRET-A-NE-JAMAIS-VOIR", ID = "ID-A-NE-JAMAIS-VOIR";
Deno.env.set("SUPABASE_URL", "https://projet.supabase.co");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "cle-de-service");

type Monde = {
  tailleLibre?: boolean; masque?: boolean; abime?: boolean; cleRefusee?: boolean; corsMuet?: boolean;
  corsOuvert?: boolean; corsAutre?: boolean; muet?: boolean; listeCassee?: boolean;
};

async function jouer(m: Monde, o: { jeton?: string; origine?: string; action?: string; methode?: string } = {}) {
  Deno.env.set("B2_KEY_ID", ID); Deno.env.set("B2_APPLICATION_KEY", SECRET + "\n"); Deno.env.set("B2_BUCKET", "seau");
  const vrai = globalThis.fetch;
  const objets: { cle: string; v: string; corps: Uint8Array }[] = [];
  let cors = m.corsAutre ? "<AllowedOrigin>https://autre.example</AllowedOrigin>" : "";
  let b2 = 0, corsEcrit = 0;
  const xml = (code: string, status: number) =>
    new Response(`<Error><Code>${code}</Code><Message>cle ${ID} refusee</Message></Error>`, { status });
  globalThis.fetch = (async (u: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(u)), h = new Headers(init.headers), q = url.searchParams, met = init.method || "GET";
    if (url.pathname === "/auth/v1/user") {
      const j = h.get("Authorization")!.slice(7);
      return j === "oui" ? Response.json({ id: OUI }) : j === "non" ? Response.json({ id: NON }) : new Response("", { status: 401 });
    }
    if (url.pathname.endsWith("/scans_autorises")) {
      if (m.listeCassee) return new Response("", { status: 500 });
      return Response.json(q.get("compte") === "eq." + OUI ? [{ compte: OUI }] : []);
    }
    b2++;
    if (m.muet) throw new DOMException("trop long https://signee", "TimeoutError");
    if (m.cleRefusee) return xml("InvalidAccessKeyId", 403);
    const cle = decodeURIComponent(url.pathname.split("/").slice(2).join("/"));
    if (met === "OPTIONS") {
      const permis = m.corsOuvert || (!m.corsMuet && cors.includes(h.get("Origin")!));
      return permis ? new Response("", { headers: { "Access-Control-Allow-Origin": h.get("Origin")! } }) : new Response("", { status: 403 });
    }
    if (q.has("cors")) {
      if (met === "PUT") { corsEcrit++; cors = String(init.body); return new Response(""); }
      return cors ? new Response(cors) : xml("NoSuchCORSConfiguration", 404);
    }
    if (q.has("versions")) {
      const f = objets.filter((x) => x.cle.startsWith(q.get("prefix")!));
      return new Response(f.map((x) => `<Version><Key>${x.cle}</Key><VersionId>${x.v}</VersionId><Size>${x.corps.length}</Size></Version>`).join(""));
    }
    if (met === "PUT") {
      const corps = init.body as Uint8Array;
      if (!q.get("X-Amz-SignedHeaders")!.includes("content-length")) throw new Error("taille non signée");
      if (corps.length !== 1000 && !m.tailleLibre) return xml("SignatureDoesNotMatch", 403);
      objets.push({ cle, v: "v" + objets.length, corps });
      return new Response("");
    }
    if (met === "POST" && q.has("delete")) {
      for (const [, k, v] of String(init.body).matchAll(/<Key>([^<]*)<\/Key><VersionId>([^<]*)</g)) {
        const i = objets.findIndex((x) => x.cle === k && x.v === v);
        if (i >= 0 && !m.masque) objets.splice(i, 1);
      }
      return new Response("<DeleteResult/>");
    }
    const f = objets.find((x) => x.cle === cle)!;
    return new Response(m.abime ? new Uint8Array(1000) : new Uint8Array(f.corps));
  }) as typeof fetch;
  // `prouver` patiente entre deux essais de CORS : le test n'attend pas.
  const vraiDelai = globalThis.setTimeout;
  globalThis.setTimeout = ((f: () => void) => vraiDelai(f, 0)) as typeof setTimeout;
  try {
    const met = o.methode || "POST";
    const r = await servir(new Request("https://f/scans", {
      method: met,
      headers: { Origin: o.origine || APP, ...(o.jeton === "" ? {} : { Authorization: "Bearer " + (o.jeton || "oui") }) },
      body: met === "POST" ? JSON.stringify({ action: o.action || "preuve" }) : undefined,
    }));
    const texte = await r.text();
    for (const mot of ["JAMAIS-VOIR", "X-Amz", "cle-de-service", OUI]) {
      if (texte.includes(mot)) throw new Error("FUITE dans la réponse : " + mot);
    }
    const d = texte.startsWith("{") ? JSON.parse(texte) : {};
    const rates = (d.etapes || []).filter((e: { ok: boolean }) => !e.ok).map((e: { etape: string }) => e.etape);
    return { statut: r.status, d, rates, b2, corsEcrit, reste: objets.length, acao: r.headers.get("Access-Control-Allow-Origin") };
  } finally {
    globalThis.fetch = vrai; globalThis.setTimeout = vraiDelai;
  }
}

Deno.test("la signature est celle de l'exemple publié par Amazon", async () => {
  egal(await signature({
    cle: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1", quand: "20130524T000000Z",
    methode: "GET", chemin: "/test.txt", entetes: { host: "examplebucket.s3.amazonaws.com" }, empreinte: "UNSIGNED-PAYLOAD",
    requete: {
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": "AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request",
      "X-Amz-Date": "20130524T000000Z", "X-Amz-Expires": "86400", "X-Amz-SignedHeaders": "host",
    },
  }), "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
});

Deno.test("tout va bien : huit étapes vertes, et rien ne reste", async () => {
  const r = await jouer({});
  egal([r.statut, r.d.ok, r.d.etapes.length, r.rates, r.reste], [200, true, 8, [], 0]);
});

Deno.test("chaque mensonge de Backblaze est nommé", async () => {
  const cas: [string, Monde, string[]][] = [
    ["taille non contrôlée", { tailleLibre: true }, ["taille_refusee"]],
    ["effacement qui ne fait que masquer", { masque: true }, ["plus_rien"]],
    ["contenu abîmé", { abime: true }, ["lecture"]],
    ["CORS sans effet", { corsMuet: true }, ["cors_app"]],
    ["CORS ouvert à tous", { corsOuvert: true }, ["cors_tiers_refuse"]],
  ];
  for (const [nom, monde, attendu] of cas) {
    const r = await jouer(monde);
    egal([r.d.ok, r.rates], [false, attendu], nom);
    if (!monde.masque) egal(r.reste, 0, nom + ", reste");
  }
});

Deno.test("clé refusée, réseau muet : échec dit, réglages intacts", async () => {
  const a = await jouer({ cleRefusee: true });
  egal([a.d.ok, a.d.etapes[0], a.corsEcrit], [false, { etape: "envoi", ok: false, statut: 403, code: "InvalidAccessKeyId" }, 0]);
  const b = await jouer({ muet: true });
  egal([b.statut, b.d.ok, b.d.etapes[0].code, b.corsEcrit], [200, false, "Delai", 0]);
});

Deno.test("une règle CORS qu'on n'a pas posée n'est pas écrasée", async () => {
  const r = await jouer({ corsAutre: true });
  egal([r.rates, r.corsEcrit], [["cors_pose"], 0]);
});

Deno.test("les refus ne touchent jamais Backblaze", async () => {
  egal(await jouer({}, { jeton: "non" }).then((r) => [r.statut, r.b2]), [403, 0], "compte hors liste");
  egal(await jouer({}, { jeton: "faux" }).then((r) => [r.statut, r.b2]), [401, 0], "jeton faux");
  egal(await jouer({}, { jeton: "" }).then((r) => [r.statut, r.b2]), [401, 0], "sans jeton");
  egal(await jouer({ listeCassee: true }).then((r) => [r.statut, r.b2]), [503, 0], "liste illisible");
  egal(await jouer({}, { action: "inconnue" }).then((r) => [r.statut, r.b2]), [400, 0], "autre action");
  egal(await jouer({}, { origine: "https://voleur.example" }).then((r) => [r.statut, r.b2, r.acao]), [403, 0, null], "autre site");
  egal(await jouer({}, { methode: "OPTIONS", jeton: "" }).then((r) => [r.statut, r.b2, r.acao]), [200, 0, APP], "question préalable");
});
