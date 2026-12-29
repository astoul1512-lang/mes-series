// Le faux monde des tests : un Supabase et un Backblaze en mémoire (28/12/2026).
//
// LE FAUX BACKBLAZE VÉRIFIE LES SIGNATURES pour de vrai : il refait le calcul
// avec la taille REÇUE. Un test de taille mensongère éprouve donc bien la
// signature, pas une condition écrite pour lui. Il sait aussi couper, tomber en
// panne, et garder une seconde version d'un même fichier, comme le vrai.
//
// LA BASE A DEUX VISAGES. Par défaut, un miroir JavaScript des fonctions de la
// 022. Avec PG_PORT, les mêmes cas passent par le VRAI SQL, une connexion par
// appel : c'est ce qui empêche le miroir de mentir.
import { signature } from "./s3.ts";

export const APP = "https://astoul1512-lang.github.io";
export const OUI = "00000000-0000-4000-8000-000000000001", NON = "00000000-0000-4000-8000-000000000002",
  AUTRE = "00000000-0000-4000-8000-000000000003";
export const SECRET = "SECRET-A-NE-JAMAIS-VOIR", ID = "ID-A-NE-JAMAIS-VOIR", CRON = "secret-du-planificateur-0123456789";
const JETONS: Record<string, string> = { oui: OUI, non: NON, autre: AUTRE };

export function egal(a: unknown, b: unknown, msg = ""): void {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg} : attendu ${y}, obtenu ${x}`);
}

// deno-lint-ignore no-explicit-any
type A = any;
type Objet = { cle: string; v: string; taille: number; corps?: Uint8Array };
export type Panne = { coupe?: boolean; panneEffacer?: boolean; panneB2?: boolean; tailleLibre?: boolean; sansTable?: boolean; panneCompte?: boolean };

export class Monde {
  objets: Objet[] = [];
  appels: string[] = [];
  b2 = 0; n = 0; pageB2 = 1000;
  panne: Panne = {};
  pendantListe: (() => Promise<void> | void) | null = null;
  // --- la base, version miroir ---
  chapitres: A[] = []; garde = { plafond: 9_500_000_000, ecart: 0, fichiers: 0, verifie: null as string | null };
  jour = { planches: 0, octets: 0 };
  autorises = [OUI, AUTRE];
  // deno-lint-ignore no-explicit-any
  constructor(public pg: any = null) {}

  static async neuf(): Promise<Monde> {
    if (!Deno.env.get("PG_PORT")) return new Monde();
    const { neuve } = await import("../../tests/postgres.ts");
    const p = await neuve("scans_essai");
    await p.q(`insert into auth.users(id) values ('${OUI}'),('${NON}'),('${AUTRE}');
      insert into public.scans_autorises(compte) values ('${OUI}'),('${AUTRE}');
      update public.cron_secrets set valeur='${CRON}' where nom='scans'`);
    return new Monde(p);
  }
  async plafond(n: number) { this.garde.plafond = n; if (this.pg) await this.pg.q(`update public.scans_garde set plafond=${n}`); }
  // Vingt et une minutes passent : les adresses d'envoi déjà données sont mortes.
  async attendre() {
    for (const c of this.chapitres) c.frais = false;
    if (this.pg) await this.pg.q("update public.scans_chapitres set signe = signe - interval '21 minutes'");
  }
  async vieillir(id: string) {
    for (const c of this.chapitres) if (c.id === id) { c.vieux = true; c.frais = false; }
    if (this.pg) await this.pg.q(`update public.scans_chapitres set maj=now()-interval '8 days', signe=now()-interval '8 days' where id='${id}'`);
  }

  async sql(nom: string, a: A): Promise<A> {
    if (!this.pg) return this.miroir(nom, a);
    const { Pg } = await import("../../tests/postgres.ts");
    const p = await Pg.ouvrir("scans_essai");
    try {
      const lit = (v: A) => v === null ? "null" : Array.isArray(v) && nom === "scans_effaces" ? `'{${v.join(",")}}'`
        : "'" + (typeof v === "object" ? JSON.stringify(v) : String(v)).replace(/'/g, "''") + "'";
      const r = (await p.q(`select public.${nom}(${Object.keys(a).map((k) => `${k} => ${lit(a[k])}`).join(",")})`))[0]?.[0];
      return r === "t" ? true : r === "f" ? false : r ? JSON.parse(r) : null;
    } finally { p.fermer(); }
  }

  miroir(nom: string, a: A): A {
    const sien = (id: string) => this.chapitres.find((c) => c.id === id && c.compte === a.p_compte);
    const pris = () => this.chapitres.reduce((s, c) => s + c.octets, 0);
    const cles = (c: A) => c.planches.concat(c.rebut).map((x: A) => x.c);
    switch (nom) {
      case "scans_ouvrir": {
        if (!this.autorises.includes(a.p_compte)) return { refus: "compte" };
        const d = this.chapitres.find((c) => c.compte === a.p_compte && c.fiche_type === a.p_type && c.fiche_id === a.p_fiche && c.numero === a.p_numero && c.etat !== "suppression");
        if (d) return { refus: "doublon", id: d.id, etat: d.etat };
        if (this.garde.ecart > 0) return { refus: "bloque" };
        const o = a.p_planches.reduce((s: number, p: A) => s + p.o, 0);
        if (pris() + o > this.garde.plafond) return { refus: "plein", pris: pris(), demande: o, plafond: this.garde.plafond };
        const id = crypto.randomUUID();
        this.chapitres.push({ id, compte: a.p_compte, fiche_type: a.p_type, fiche_id: a.p_fiche, numero: a.p_numero, nb: a.p_planches.length, octets: o, planches: a.p_planches, rebut: [], etat: "envoi", frais: true, maj: Date.now() });
        return { ok: true, id };
      }
      case "scans_chapitre": { const c = sien(a.p_id); return c ? structuredClone({ ...c, compte: undefined }) : null; }
      case "scans_toucher": { const c = sien(a.p_id); if (c?.etat !== "envoi") return false; c.vieux = false; c.frais = true; c.maj = Date.now(); return true; }
      case "scans_pret": { const c = sien(a.p_id); if (c?.etat !== "envoi") return false; c.etat = "pret"; c.maj = Date.now(); return true; }
      case "scans_compter":
        if (this.jour.planches + a.p_planches > a.p_max_planches || this.jour.octets + a.p_octets > a.p_max_octets) return false;
        this.jour.planches += a.p_planches; this.jour.octets += a.p_octets; return true;
      case "scans_corriger": {
        const c = sien(a.p_id); if (c?.etat !== "pret") return { refus: "introuvable" };
        const plat: string[] = a.p_ordre.flat(), la = new Map(c.planches.map((p: A) => [p.c, p]));
        if (!plat.length || new Set(plat).size !== plat.length || plat.some((k) => !la.has(k))) return { refus: "ordre" };
        const ote = c.planches.filter((p: A) => !plat.includes(p.c)).map((p: A) => ({ c: p.c, o: p.o }));
        c.planches = a.p_ordre.flatMap((g: string[]) => g.map((k, i) => { const { g: _, ...p } = la.get(k) as A; return i ? { ...p, g: true } : p; }));
        c.nb = a.p_ordre.length; c.maj = Date.now(); c.rebut = c.rebut.concat(ote);
        return { ok: true, retirees: ote.length };
      }
      case "scans_a_supprimer": {
        if (!a.p_id) this.autorises = this.autorises.filter((x) => x !== a.p_compte);
        const l = this.chapitres.filter((c) => c.compte === a.p_compte && (!a.p_id || c.id === a.p_id));
        l.forEach((c) => c.etat = "suppression"); return l.map((c) => c.id);
      }
      case "scans_effaces": this.chapitres = this.chapitres.filter((c) => !(c.etat === "suppression" && !c.frais && a.p_ids.includes(c.id)));
        return this.chapitres.filter((c) => a.p_ids.includes(c.id)).length;
      case "scans_finissables": return this.chapitres.filter((c) => c.etat === "suppression" && !c.frais).map((c) => c.id);
      case "scans_effacee": for (const c of this.chapitres) if (c.id === a.p_id) {
        c.octets -= c.rebut.filter((r: A) => a.p_cles.includes(r.c)).reduce((s: number, r: A) => s + r.o, 0);
        c.rebut = c.rebut.filter((r: A) => !a.p_cles.includes(r.c));
      } return null;
      case "scans_restes":
        this.chapitres.forEach((c) => { if ((c.etat === "envoi" && c.vieux) || !c.compte) c.etat = "suppression"; });
        return { chapitres: this.chapitres.filter((c) => c.etat === "suppression").map((c) => c.id),
          rebuts: this.chapitres.filter((c) => c.etat !== "suppression" && c.rebut.length).map((c) => ({ id: c.id, cles: c.rebut.map((r: A) => r.c) })) };
      case "scans_inventaire": return this.chapitres.map((c) => ({ id: c.id, octets: c.octets, cles: cles(c) }));
      case "scans_noter_controle": Object.assign(this.garde, { ecart: Math.max(0, a.p_ecart), fichiers: a.p_fichiers, verifie: "2026" }); return null;
      case "scans_etat": return { pris: pris(), ...this.garde, jour: this.jour.planches ? this.jour : null,
        chapitres: this.chapitres.filter((c) => c.compte === a.p_compte).map((c) => ({ id: c.id, type: c.fiche_type, fiche: c.fiche_id, numero: c.numero, nb: c.nb, octets: c.octets, etat: c.etat, maj: c.maj || 0, lecture: c.lecture || null })) };
    }
    throw new Error("fonction SQL inconnue du miroir : " + nom);
  }

  // La 023, telle que l'app l'appelle : elle seule passe par la base sans la
  // fonction Edge. Le vrai SQL a ses propres tests (`tests/023_…`).
  // deno-lint-ignore no-explicit-any
  noter(jeton: string, l: any[]): [number, unknown] {
    const uid = JETONS[jeton];
    if (!uid) return [401, { message: "JWT" }];
    if (!this.autorises.includes(uid)) return [403, { code: "42501", message: "compte non autorisé" }];
    const r = [];
    for (const x of l) {
      const c = this.chapitres.find((c) => c.id === x.id && c.compte === uid);
      if (!c) continue;
      const v = c.lecture = c.lecture || { planche: 0, cle: null, maj: 0, lu: false, lu_maj: 0 };
      if (x.maj > v.maj) Object.assign(v, { planche: x.planche, cle: x.cle, maj: x.maj });
      if (x.lu_maj > v.lu_maj) Object.assign(v, { lu: x.lu, lu_maj: x.lu_maj });
      r.push({ id: c.id, ...v });
    }
    return [200, r];
  }

  // --- Backblaze ---
  async backblaze(url: URL, met: string, h: Headers, corps: A): Promise<Response> {
    this.b2++;
    const q = url.searchParams, xml = (code: string, s: number) =>
      new Response(`<Error><Code>${code}</Code><Message>cle ${ID} refusee</Message></Error>`, { status: s });
    if (this.panne.panneB2) return xml("ServiceUnavailable", 503);
    if (this.panne.coupe) throw new TypeError("réseau coupé");
    const cle = decodeURIComponent(url.pathname.split("/").slice(2).join("/"));
    if (q.has("X-Amz-Signature")) {
      const noms = q.get("X-Amz-SignedHeaders")!.split(";"), entetes: Record<string, string> = {};
      const recu: Record<string, string> = { host: url.host, "content-type": h.get("content-type") || "",
        "content-length": this.panne.tailleLibre && met === "PUT" ? "1000" : String(corps?.length ?? 0) };
      for (const n of noms) entetes[n] = recu[n];
      const requete: Record<string, string> = {}; q.forEach((v, k) => { if (k !== "X-Amz-Signature") requete[k] = v; });
      const s = await signature({ cle: SECRET, region: "eu-central-003", quand: q.get("X-Amz-Date")!, methode: met, chemin: url.pathname, requete, entetes, empreinte: "UNSIGNED-PAYLOAD" });
      if (s !== q.get("X-Amz-Signature")) return xml("SignatureDoesNotMatch", 403);
      if (met === "PUT") { this.objets.push({ cle, v: "v" + this.n++, taille: corps.length, corps }); return new Response(""); }
      const o = this.objets.findLast((x) => x.cle === cle);
      return o ? new Response((o.corps || new Uint8Array(o.taille)) as BodyInit) : xml("NoSuchKey", 404);
    }
    if (!h.get("Authorization")?.startsWith("AWS4-HMAC-SHA256")) return xml("AccessDenied", 403);
    if (q.has("versions")) {
      // Comme S3 : par clé, la version la plus récente d'abord.
      const tous = this.objets.filter((x) => x.cle.startsWith(q.get("prefix")!)).reverse().sort((a, b) => a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0);
      const m = q.get("key-marker"), i = m ? tous.findIndex((x) => x.cle === m && x.v === q.get("version-id-marker")) + 1 : 0;
      const l = tous.slice(i, i + this.pageB2), fin = l.at(-1), reste = i + this.pageB2 < tous.length;
      const r = l.map((x) => `<Version><Key>${x.cle.replace("&", "&amp;")}</Key><VersionId>${x.v}</VersionId><Size>${x.taille}</Size><IsLatest>${this.objets.findLast((y) => y.cle === x.cle) === x}</IsLatest></Version>`).join("");
      const f = this.pendantListe; this.pendantListe = null; await f?.();
      return new Response(`<R><IsTruncated>${reste}</IsTruncated>${reste ? `<NextKeyMarker>${fin!.cle}</NextKeyMarker><NextVersionIdMarker>${fin!.v}</NextVersionIdMarker>` : ""}${r}</R>`);
    }
    if (met === "POST" && q.has("delete")) {
      if (!h.get("content-md5")) return xml("MissingContentMD5", 400);
      const l = [...String(corps).matchAll(/<Key>([^<]*)<\/Key><VersionId>([^<]*)</g)];
      if (this.panne.panneEffacer) return new Response("<DeleteResult>" + l.map((x) => `<Error><Key>${x[1]}</Key><Code>InternalError</Code></Error>`).join("") + "</DeleteResult>");
      for (const [, k, v] of l) this.objets = this.objets.filter((x) => !(x.cle === k.replace("&amp;", "&") && x.v === v));
      return new Response("<DeleteResult/>");
    }
    throw new Error("appel Backblaze imprévu : " + met + " " + url.search);
  }

  // Remplace `fetch` le temps de `f`.
  async vivre<T>(f: () => Promise<T>): Promise<T> {
    Deno.env.set("SUPABASE_URL", "https://projet.supabase.co"); Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "cle-de-service");
    Deno.env.set("B2_KEY_ID", ID); Deno.env.set("B2_APPLICATION_KEY", SECRET); Deno.env.set("B2_BUCKET", "seau");
    const vrai = globalThis.fetch;
    globalThis.fetch = (async (u: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(u)), h = new Headers(init.headers), met = init.method || "GET";
      if (url.host !== "projet.supabase.co") return await this.backblaze(url, met, h, init.body);
      this.appels.push(met + " " + url.pathname + url.search);
      if (url.pathname === "/auth/v1/user") {
        const uid = JETONS[h.get("Authorization")!.slice(7)];
        return uid ? Response.json({ id: uid }) : new Response("", { status: 401 });
      }
      if (met === "GET" && url.pathname.endsWith("/cron_secrets")) return Response.json([{ valeur: CRON }]);
      if (met === "GET" && url.pathname.endsWith("/scans_autorises"))
        return Response.json(this.autorises.map((c) => ({ compte: c })).filter((x) => url.searchParams.get("compte") === "eq." + x.compte));
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        if (this.panne.sansTable) return new Response("{}", { status: 404 });
        const r = await this.sql(url.pathname.split("/").at(-1)!, JSON.parse(String(init.body)));
        return r === null ? new Response(null, { status: 204 }) : Response.json(r);
      }
      if (met === "DELETE" && url.pathname.includes("/admin/users/")) {
        if (this.panne.panneCompte) return new Response("", { status: 500 });
        const id = url.pathname.split("/").at(-1);
        for (const c of this.chapitres) if (c.compte === id) c.compte = null;
        if (this.pg) await this.pg.q(`delete from auth.users where id='${id}'`);
        return new Response("");
      }
      if (met === "DELETE") return new Response(null, { status: 204 });
      throw new Error("appel Supabase imprévu : " + met + " " + url.pathname);
    }) as typeof fetch;
    try { return await f(); } finally { globalThis.fetch = vrai; }
  }
  fermer() { this.pg?.fermer(); }
}
