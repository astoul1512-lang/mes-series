// Lecteur manga — les actions sur les chapitres (SPEC-13 lot B, 28/12/2026).
//
// LA BASE TRANCHE, BACKBLAZE STOCKE. Chaque action commence par la base : c'est
// elle qui dit à qui est le chapitre et s'il reste de la place. L'app ne fournit
// JAMAIS une clé de stockage : elle donne des tailles, le serveur tire les clés.
//
// L'ORDRE QUI REND TOUT RATTRAPABLE : réserver avant d'envoyer, effacer les
// images avant la ligne. Une panne laisse donc toujours une ligne en base, jamais
// des images que plus rien ne désigne.

import { effacerDossiers, effacerVersions, type Version, versions } from "./coffre.ts";
import { adresseSignee, type Coffre } from "./s3.ts";

// Les limites gratuites sont de 2 500 lectures et 1 Go par jour. On s'arrête
// avant : une planche redemandée par le navigateur compte deux fois chez
// Backblaze et une seule chez nous.
export const MAX_PLANCHES_JOUR = 2300;
export const MAX_OCTETS_JOUR = 900_000_000;
// Un quart d'heure : au-delà, une adresse qui traîne est un risque pour rien. Un
// envoi plus long redemande des adresses (`reprendre`).
const VALIDITE_S = 900;

type Planche = { c: string; w: number; h: number; o: number; t: string; p: number; a: number; b: number; g?: boolean };
type Chapitre = { id: string; etat: string; planches: Planche[]; rebut: { c: string }[]; numero: number; fiche_type: string; fiche_id: number };
export type Reponse = [Record<string, unknown>, number?];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MIME: Record<string, string> = { w: "image/webp", j: "image/jpeg" };

// Un appel à une fonction SQL. Tout passe par elles : aucune écriture directe.
export async function sql<T>(nom: string, args: Record<string, unknown> = {}): Promise<T> {
  const cle = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/${nom}`, {
    method: "POST",
    headers: { apikey: cle, Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(nom + " " + r.status);
  const t = await r.text();
  return (t ? JSON.parse(t) : null) as T;
}

const entier = (x: unknown, min: number, max: number): x is number =>
  typeof x === "number" && Number.isInteger(x) && x >= min && x <= max;

// Ce que l'app annonce, relu champ par champ. Rien d'autre n'entre en base.
function lirePlanches(l: unknown): Planche[] | null {
  if (!Array.isArray(l) || !l.length || l.length > 500) return null;
  const s: Planche[] = [];
  for (const x of l) {
    if (!x || !entier(x.w, 1, 30000) || !entier(x.h, 1, 30000) || !entier(x.o, 1, 20_000_000) || !Object.hasOwn(MIME, String(x.t)) ||
      !entier(x.p, 1, 5000) || !entier(x.a, 0, 200000) || !entier(x.b, x.a + 1, 200000)) return null;
    s.push({ c: crypto.randomUUID(), w: x.w, h: x.h, o: x.o, t: x.t, p: x.p, a: x.a, b: x.b });
  }
  return s;
}

const signerEnvois = (c: Coffre, id: string, l: Planche[]) =>
  Promise.all(l.map(async (p) => ({
    c: p.c, type: MIME[p.t],
    url: await adresseSignee(c, { methode: "PUT", objet: `${id}/${p.c}`, secondes: VALIDITE_S, taille: p.o, type: MIME[p.t] }),
  })));

async function ouvrir(c: Coffre, uid: string, q: Record<string, unknown>): Promise<Reponse> {
  const planches = lirePlanches(q.planches);
  const n = q.numero;
  if (!planches || (q.type !== "tv" && q.type !== "movie") || !entier(q.fiche, 1, 2147483647) ||
    typeof n !== "number" || !(n >= 0 && n < 100000) || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return [{ erreur: "demande" }, 400];
  const r = await sql<Record<string, unknown>>("scans_ouvrir", {
    p_compte: uid, p_type: q.type, p_fiche: q.fiche, p_numero: n, p_planches: planches,
  });
  if (!r.ok) return [r, 409];
  return [{ id: r.id, envois: await signerEnvois(c, String(r.id), planches) }];
}

// Ce qui est vraiment arrivé : la bonne clé, à la taille exacte. Le reste du
// dossier (une seconde version née d'un renvoi, une taille fausse) est en trop.
function trier(ch: Chapitre, l: Version[]) {
  const attendu = new Map(ch.planches.map((p) => [`${ch.id}/${p.c}`, p]));
  const la = new Set<string>(), trop: Version[] = [];
  for (const v of l) {
    const p = attendu.get(v.objet);
    if (p && v.derniere && v.taille === p.o) la.add(p.c);
    else trop.push(v);
  }
  return { manque: ch.planches.filter((p) => !la.has(p.c)), trop };
}

async function reprendre(c: Coffre, uid: string, ch: Chapitre): Promise<Reponse> {
  if (ch.etat === "pret") return [{ pret: true }];
  if (ch.etat !== "envoi" || !await sql<boolean>("scans_toucher", { p_compte: uid, p_id: ch.id })) return [{ refus: "introuvable" }, 409];
  const { manque } = trier(ch, await versions(c, ch.id + "/"));
  return [{ id: ch.id, planches: ch.planches, envois: await signerEnvois(c, ch.id, manque) }];
}

async function confirmer(c: Coffre, uid: string, ch: Chapitre): Promise<Reponse> {
  if (ch.etat === "pret") return [{ pret: true }]; // la réponse d'avant s'est perdue
  if (ch.etat !== "envoi") return [{ refus: "introuvable" }, 409];
  const { manque, trop } = trier(ch, await versions(c, ch.id + "/"));
  if (manque.length) return [{ manque: manque.length }];
  // Un ménage raté ne prive pas d'un chapitre complet : le contrôle quotidien
  // efface les versions en double avant de mesurer.
  try { await effacerVersions(c, trop); } catch { /* voir ci-dessus */ }
  return await sql<boolean>("scans_pret", { p_compte: uid, p_id: ch.id }) ? [{ pret: true }] : [{ refus: "introuvable" }, 409];
}

async function lire(c: Coffre, ch: Chapitre, q: Record<string, unknown>): Promise<Reponse> {
  if (ch.etat !== "pret") return [{ refus: "introuvable" }, 409];
  // L'app peut ne demander que les planches qu'elle n'a pas déjà.
  const voulu = Array.isArray(q.cles) ? new Set(q.cles) : null;
  const l = ch.planches.filter((p) => !voulu || voulu.has(p.c));
  const octets = l.reduce((s, p) => s + p.o, 0);
  if (l.length && !await sql<boolean>("scans_compter", {
    p_planches: l.length, p_octets: octets, p_max_planches: MAX_PLANCHES_JOUR, p_max_octets: MAX_OCTETS_JOUR,
  })) return [{ refus: "jour" }, 429];
  const url = new Map(await Promise.all(l.map(async (p) =>
    [p.c, await adresseSignee(c, { methode: "GET", objet: `${ch.id}/${p.c}`, secondes: VALIDITE_S })] as const)));
  return [{ id: ch.id, numero: ch.numero, type: ch.fiche_type, fiche: ch.fiche_id,
    planches: ch.planches.map((p) => ({ c: p.c, w: p.w, h: p.h, g: !!p.g, url: url.get(p.c) })) }];
}

async function viderRebut(c: Coffre, id: string, cles: string[]) {
  await effacerDossiers(c, cles.map((k) => `${id}/${k}`));
  if (cles.length) await sql("scans_effacee", { p_id: id, p_cles: cles });
}

async function corriger(c: Coffre, uid: string, ch: Chapitre, q: Record<string, unknown>): Promise<Reponse> {
  const o = q.ordre;
  if (!Array.isArray(o) || !o.length || !o.every((g) => Array.isArray(g) && g.length && g.every((x) => typeof x === "string"))) return [{ erreur: "demande" }, 400];
  const r = await sql<Record<string, unknown>>("scans_corriger", { p_compte: uid, p_id: ch.id, p_ordre: o });
  if (!r.ok) return [r, 409];
  const apres = await sql<Chapitre>("scans_chapitre", { p_compte: uid, p_id: ch.id });
  try { await viderRebut(c, ch.id, apres.rebut.map((x) => x.c)); return [{ ok: true }]; }
  catch { return [{ ok: true, reste: true }]; }
}

// Rend le nombre de chapitres dont la ligne doit encore attendre : une adresse
// d'envoi déjà donnée marche un quart d'heure, chapitre supprimé ou pas.
const effacerChapitres = async (c: Coffre, ids: string[]) => {
  await effacerDossiers(c, ids.map((id) => id + "/"));
  return ids.length ? await sql<number>("scans_effaces", { p_ids: ids }) : 0;
};

// Marqué d'abord : si Backblaze ne répond pas, le chapitre reste « en cours de
// suppression », sa place reste comptée, et le contrôle quotidien reprend.
async function supprimer(c: Coffre, uid: string, ch: Chapitre): Promise<Reponse> {
  await sql("scans_a_supprimer", { p_compte: uid, p_id: ch.id });
  try { return [await effacerChapitres(c, [ch.id]) ? { ok: true, attente: true } : { ok: true }]; }
  catch { return [{ ok: true, reste: true }]; }
}

type Stock = { id: string; octets: number; cles: string[] }[];

// CE QUI EST EN TROP, SANS FAUSSE ALERTE. On lit la base AVANT et APRÈS la liste
// de Backblaze, et on retient les deux : un chapitre ouvert ou supprimé pendant
// le contrôle est connu d'au moins une des deux lectures.
async function comparer(c: Coffre) {
  const avant = await sql<Stock>("scans_inventaire"), l = await versions(c, ""), apres = await sql<Stock>("scans_inventaire");
  if (!Array.isArray(avant) || !Array.isArray(apres)) throw new Error("inventaire");
  const place = new Map<string, number>(), cles = new Set<string>();
  for (const x of avant.concat(apres)) {
    place.set(x.id, Math.max(place.get(x.id) || 0, x.octets));
    for (const k of x.cles) cles.add(`${x.id}/${k}`);
  }
  const attendu = [...place.values()].reduce((s, n) => s + n, 0), present = l.reduce((s, v) => s + v.taille, 0);
  // Une version doublée par une plus récente : la réponse d'un envoi s'est perdue,
  // l'app a renvoyé la planche. Sans version récente, on n'y touche pas.
  const vives = new Set(l.filter((v) => v.derniere).map((v) => v.objet));
  const doubles = l.filter((v) => !v.derniere && cles.has(v.objet) && vives.has(v.objet));
  return { attendu, present, doubles, trop: l.filter((v) => !v.derniere || !cles.has(v.objet)) };
}
// NE BLOQUE QUE SI Backblaze contient PLUS que ce que la base a compté et
// réservé (Adrien, 28/12). Un envoi coupé garde sa réservation entière, mais elle
// ne couvre pas une planche arrivée DEUX fois quand toutes les autres sont là
// (relecture du 28/12) : le contrôle efface donc ces doubles avant de juger.
async function noter(r: { attendu: number; present: number; trop: Version[] }) {
  await sql("scans_noter_controle", { p_present: r.present, p_ecart: r.present - r.attendu, p_fichiers: r.trop.length });
}

export async function controler(c: Coffre): Promise<Reponse> {
  const a = await sql<{ chapitres: string[]; rebuts: { id: string; cles: string[] }[] }>("scans_restes");
  let rates = 0;
  try { await effacerChapitres(c, a.chapitres); } catch { rates++; }
  for (const x of a.rebuts) try { await viderRebut(c, x.id, x.cles); } catch { rates++; }
  let r = await comparer(c);
  if (r.doubles.length) try { await effacerVersions(c, r.doubles); r = await comparer(c); } catch { rates++; }
  await noter(r);
  return [{ ok: true, ecart: Math.max(0, r.present - r.attendu), fichiers: r.trop.length, rates }];
}

// `fichiers` est le nombre que la personne a VU avant de confirmer. S'il y en a
// plus maintenant, on n'efface rien : elle n'a pas dit oui à ça.
async function purger(c: Coffre, q: Record<string, unknown>): Promise<Reponse> {
  const r = await comparer(c);
  if (!entier(q.fichiers, 1, 1e6) || r.trop.length > q.fichiers) { await noter(r); return [{ refus: "change", fichiers: r.trop.length }, 409]; }
  await effacerVersions(c, r.trop);
  return await controler(c);
}

// Un contrôle relit tout le bucket : une cinquantaine d'appels quand il est
// plein, sur 2 500 gratuits par jour. Un doigt impatient ne doit pas les brûler.
async function parLaPersonne(c: Coffre, uid: string, q: Record<string, unknown>): Promise<Reponse> {
  const e = await sql<{ ecart: number; verifie: string | null }>("scans_etat", { p_compte: uid });
  if (q.action === "purger") return e.ecart > 0 ? await purger(c, q) : [{ ok: true, ecart: 0, fichiers: 0, rates: 0 }];
  if (e.verifie && Date.now() - Date.parse(e.verifie) < 60_000) return [{ refus: "patience" }, 429];
  return await controler(c);
}

async function etat(c: Coffre, uid: string): Promise<Reponse> {
  // Une panne de Backblaze ici ne prive pas de la liste : ce sera pour plus tard.
  try { await effacerChapitres(c, await sql<string[]>("scans_finissables")); } catch { /* voir ci-dessus */ }
  return [{ ...await sql<Record<string, unknown>>("scans_etat", { p_compte: uid }), maxPlanches: MAX_PLANCHES_JOUR, maxOctets: MAX_OCTETS_JOUR }];
}

export async function agir(c: Coffre, uid: string, q: Record<string, unknown>): Promise<Reponse> {
  switch (q.action) {
    case "etat": return await etat(c, uid);
    case "ouvrir": return await ouvrir(c, uid, q);
    case "controler": case "purger": return await parLaPersonne(c, uid, q);
  }
  const par: Record<string, (ch: Chapitre) => Promise<Reponse>> = {
    reprendre: (ch) => reprendre(c, uid, ch), confirmer: (ch) => confirmer(c, uid, ch), lire: (ch) => lire(c, ch, q),
    corriger: (ch) => corriger(c, uid, ch, q), supprimer: (ch) => supprimer(c, uid, ch),
  };
  if (typeof q.action !== "string" || !Object.hasOwn(par, q.action)) return [{ erreur: "action inconnue" }, 400];
  // Le chapitre d'un autre et un chapitre qui n'existe pas donnent la MÊME réponse.
  const ch = typeof q.id === "string" && UUID.test(q.id) ? await sql<Chapitre | null>("scans_chapitre", { p_compte: uid, p_id: q.id }) : null;
  return ch ? await par[q.action](ch) : [{ refus: "introuvable" }, 404];
}
