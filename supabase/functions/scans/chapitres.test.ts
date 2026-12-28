// Les chapitres de bout en bout — SPEC-13 lot B (28/12/2026).
//
//     deno test -A supabase/functions/scans
//     PG_PORT=54399 deno test -A supabase/functions/scans/chapitres.test.ts   (le vrai SQL)
//
// Le faux Backblaze coupe, tombe en panne et reçoit deux envois à la fois. Voir
// `faux-monde.ts`.
import { servir } from "./relais.ts";
import { APP, CRON, egal, Monde, NON } from "./faux-monde.ts";

// deno-lint-ignore no-explicit-any
type A = any;
const planche = (o: number, i = 0) => ({ w: 840, h: 1200, o, t: "w", p: 1 + i, a: 0, b: 1200 });
const chapitre = (numero: number, tailles: number[]) => ({ action: "ouvrir", type: "tv", fiche: 77, numero, planches: tailles.map(planche) });

async function demander(corps: A, jeton = "oui", entetes: Record<string, string> = {}): Promise<{ s: number } & A> {
  const r = await servir(new Request("https://f/scans", {
    method: "POST", headers: { Origin: APP, Authorization: "Bearer " + jeton, ...entetes }, body: JSON.stringify(corps),
  }));
  const t = await r.text();
  for (const mot of ["JAMAIS-VOIR", "cle-de-service"]) if (t.replace(/X-Amz-Credential=ID-A-NE-JAMAIS-VOIR/g, "").includes(mot)) throw new Error("FUITE : " + mot);
  return { s: r.status, ...JSON.parse(t) };
}
const poser = (e: A, taille: number) => fetch(e.url, { method: "PUT", headers: { "Content-Type": e.type }, body: new Uint8Array(taille) });
const nuit = () => demander({}, "", { "x-cron-secret": CRON });
const etat = async (jeton = "oui") => await demander({ action: "etat" }, jeton);
async function complet(numero: number, tailles: number[], jeton = "oui") {
  const r = await demander(chapitre(numero, tailles), jeton);
  for (let i = 0; i < tailles.length; i++) await poser(r.envois[i], tailles[i]);
  egal((await demander({ action: "confirmer", id: r.id }, jeton)).pret, true, "chapitre complet");
  return r.id as string;
}
const cas = (nom: string, f: (m: Monde) => Promise<void>) =>
  Deno.test(nom, async () => { const m = await Monde.neuf(); try { await m.vivre(() => f(m)); } finally { m.fermer(); } });

cas("envoi coupé puis repris : jamais prêt avant d'être complet", async (m) => {
  const r = await demander(chapitre(1, [1000, 1100, 1200, 1300]));
  await poser(r.envois[0], 1000); await poser(r.envois[1], 1100);
  m.panne = { coupe: true };
  await poser(r.envois[2], 1200).then(() => { throw new Error("pas coupé"); }, () => {});
  m.panne = {};
  egal((await demander({ action: "confirmer", id: r.id })).manque, 2, "il en manque deux");
  egal((await etat()).chapitres[0].etat, "envoi", "toujours en envoi");
  egal((await etat()).pris, 4600, "la place reste réservée en entier");
  egal((await demander({ action: "lire", id: r.id })).refus, "introuvable", "un chapitre incomplet ne se lit pas");
  const s = await demander({ action: "reprendre", id: r.id });
  egal(s.envois.map((e: A) => e.c), r.envois.slice(2).map((e: A) => e.c), "seules les deux manquantes repartent");
  await poser(s.envois[0], 1200); await poser(s.envois[1], 1300);
  egal((await demander({ action: "confirmer", id: r.id })).pret, true, "complet");
  egal((await etat()).chapitres[0].etat, "pret");
  egal((await demander({ action: "confirmer", id: r.id })).pret, true, "confirmer deux fois ne casse rien");
});

cas("une réponse perdue fait renvoyer une planche : la version en double est effacée", async (m) => {
  const r = await demander(chapitre(1, [1000]));
  await poser(r.envois[0], 1000); await poser(r.envois[0], 1000);
  egal(m.objets.length, 2);
  egal((await demander({ action: "confirmer", id: r.id })).pret, true);
  egal(m.objets.length, 1, "une seule version reste");
});

cas("deux envois en même temps près du plafond : un seul passe", async (m) => {
  await m.plafond(10_000);
  await complet(1, [4000]);
  for (let tour = 0; tour < 8; tour++) {
    const l = await Promise.all([2, 3].map((n) => demander(chapitre(n, [2000, 2000]))));
    egal(l.map((x) => x.s).sort(), [200, 409], "tour " + tour);
    egal(l.find((x) => x.s === 409).refus, "plein");
    const e = await etat();
    if (e.pris > 10_000) throw new Error("plafond franchi : " + e.pris);
    await demander({ action: "supprimer", id: l.find((x) => x.s === 200).id });
    // L'app lit toujours l'état avant d'envoyer : c'est là que la place revient.
    await m.attendre(); await etat();
  }
});

if (Deno.env.get("PG_PORT")) cas("le verrou SQL : le second envoi ATTEND le premier, puis voit sa place", async (m) => {
  const { Pg } = await import("../../tests/postgres.ts");
  await m.plafond(5000);
  const a = await Pg.ouvrir("scans_essai"), b = await Pg.ouvrir("scans_essai");
  const q = (n: number) => `select public.scans_ouvrir('00000000-0000-4000-8000-000000000001','tv',1,${n},'[{"c":"x","o":3000}]')`;
  await a.q("begin"); await a.q(q(1));
  let fini = false;
  const p = b.q(q(2)).then((r: A) => { fini = true; return r; });
  await new Promise((r) => setTimeout(r, 300));
  egal(fini, false, "le second n'a pas attendu");
  await a.q("commit");
  egal(JSON.parse((await p)[0][0]).refus, "plein");
  a.fermer(); b.fermer();
});

cas("taille mensongère : refusée à l'envoi, et jamais confirmée", async (m) => {
  const r = await demander(chapitre(1, [1000]));
  for (const t of [999, 1001, 500_000]) egal((await poser(r.envois[0], t)).status, 403, "envoi de " + t);
  egal(m.objets.length, 0, "rien n'est entré");
  // Et si Backblaze cessait un jour de contrôler la taille ?
  m.panne = { tailleLibre: true };
  egal((await poser(r.envois[0], 500_000)).status, 200);
  egal((await demander({ action: "confirmer", id: r.id })).manque, 1, "la confirmation relit la taille réelle");
  for (const p of [{ o: 0 }, { o: 1.5 }, { o: 3e7 }, { o: "10" }, { t: "constructor" }, { b: 0 }])
    egal((await demander({ ...chapitre(2, [1]), planches: [{ ...planche(10), ...p }] })).s, 400, JSON.stringify(p));
});

cas("compte non autorisé : refusé partout, et Backblaze n'est jamais appelé", async (m) => {
  const id = await complet(1, [1000]), avant = m.b2;
  const actions = ["etat", "ouvrir", "reprendre", "confirmer", "lire", "corriger", "supprimer", "controler", "purger", "preuve"];
  for (const action of actions) {
    egal((await demander({ ...chapitre(2, [10]), action, id, ordre: [["x"]], fichiers: 9 }, "non")).s, 403, action);
    egal((await demander({ action, id }, "faux")).s, 401, action + ", faux jeton");
    egal((await demander({ action, id }, "oui", { Origin: "https://voleur.example" })).s, 403, action + ", autre site");
  }
  egal(m.b2, avant, "aucun appel");
  egal((await m.sql("scans_ouvrir", { p_compte: NON, p_type: "tv", p_fiche: 1, p_numero: 1, p_planches: [{ c: "x", o: 1 }] })).refus, "compte", "la base refuse aussi, seule");
  // Un second compte autorisé ne voit ni ne touche les chapitres du premier.
  egal((await etat("autre")).chapitres, [], "l'autre ne voit rien");
  for (const action of ["reprendre", "confirmer", "lire", "corriger", "supprimer"])
    egal((await demander({ action, id, ordre: [["x"]] }, "autre")).s, 404, action + " chez un autre");
  egal((await etat()).chapitres.length, 1);
});

cas("Backblaze en panne pendant une suppression : rien n'est oublié", async (m) => {
  const id = await complet(1, [1000, 1000]);
  for (const panne of [{ panneB2: true }, { panneEffacer: true }]) {
    m.panne = panne;
    egal(await demander({ action: "supprimer", id }), { s: 200, ok: true, reste: true }, "dit qu'il en reste");
    const e = await etat();
    egal([e.chapitres[0].etat, e.pris], ["suppression", 2000], "la ligne et sa place restent");
    egal((await demander({ action: "lire", id })).refus, "introuvable", "mais il ne se lit plus");
  }
  egal((await demander({ action: "controler" })).rates, 1, "le contrôle le dit aussi");
  m.panne = {};
  egal((await demander({}, "", { "x-cron-secret": CRON })).rates, 0, "le contrôle du lendemain finit");
  egal([m.objets.length, (await etat()).pris], [0, 2000], "les images sont parties ; la place attend la fin des adresses d'envoi");
  await m.attendre();
  egal([(await etat()).chapitres.length, (await etat()).pris], [0, 0]);
});

cas("contrôle quotidien : un envoi en cours ou coupé ne bloque personne", async (m) => {
  await complet(1, [1000]);
  const r = await demander(chapitre(2, [1000, 1000]));
  await poser(r.envois[0], 1000); await poser(r.envois[0], 1000); // coupé, avec un doublon
  const c = await demander({ action: "controler" });
  egal([c.ecart, c.fichiers, m.objets.length], [0, 0, 2], "le doublon est effacé, aucun blocage");
  egal((await demander(chapitre(3, [10]))).s, 200, "on peut ajouter");
  // Un chapitre ouvert ou supprimé PENDANT le contrôle.
  m.pendantListe = async () => { await demander({ action: "supprimer", id: r.id }); };
  egal((await nuit()).ecart, 0, "supprimé pendant la liste");
});

cas("tout est arrivé, dont une planche deux fois, puis l'app est fermée : le contrôle nettoie sans bloquer", async (m) => {
  const r = await demander(chapitre(1, [1000]));
  await poser(r.envois[0], 1000); await poser(r.envois[0], 1000);
  egal([(await nuit()).ecart, m.objets.length], [0, 1], "le double est effacé, rien n'est bloqué");
  egal((await demander(chapitre(2, [10]))).s, 200, "on peut ajouter");
  egal((await demander({ action: "confirmer", id: r.id })).pret, true, "et l'envoi se termine");
});

cas("ouvrir, supprimer, puis envoyer avec les adresses gardées : jamais plus que compté", async (m) => {
  await m.plafond(10_000);
  let passes = 0;
  for (let i = 0; i < 5; i++) {
    const r = await demander(chapitre(1, [4000]));
    if (r.s !== 200) { egal(r.refus, "plein"); continue; }
    passes++;
    egal(await demander({ action: "supprimer", id: r.id }), { s: 200, ok: true, attente: true });
    await poser(r.envois[0], 4000);
  }
  const stocke = m.objets.reduce((s, o) => s + o.taille, 0), e = await etat();
  egal([passes, stocke, e.pris], [2, 8000, 8000], "stocké = compté, sous le plafond");
  await m.attendre();
  egal([(await etat()).pris, m.objets.length], [0, 0], "vingt minutes après, ouvrir l'écran finit le ménage");
});

cas("« Revérifier » : une fois par minute, et une purge sans écart ne lit rien", async (m) => {
  egal((await demander({ action: "controler" })).ok, true);
  if (m.pg) egal((await demander({ action: "controler" })).refus, "patience");
  const avant = m.b2;
  egal((await demander({ action: "purger", fichiers: 1 })).ok, true);
  egal(m.b2, avant);
});

cas("contrôle quotidien : des octets inconnus bloquent, se voient, et se débloquent", async (m) => {
  const id = await complet(1, [1000]);
  m.objets.push({ cle: "perdu/a&b", v: "p1", taille: 700 }, { cle: "perdu/c", v: "p2", taille: 300 });
  m.pageB2 = 1; // la liste arrive en plusieurs pages
  egal((await demander({}, "", { "x-cron-secret": CRON })).ecart, 1000);
  const e = await etat();
  egal([e.ecart, e.fichiers], [1000, 2], "l'écran a de quoi expliquer");
  egal((await demander(chapitre(2, [10]))).refus, "bloque");
  egal((await demander({ action: "lire", id })).s, 200, "lire reste possible");
  egal((await demander({ action: "purger", fichiers: 1 })).refus, "change", "plus de fichiers que ce qui a été confirmé : rien n'est effacé");
  egal(m.objets.length, 3);
  egal((await demander({ action: "purger", fichiers: 2 })).ecart, 0);
  egal(m.objets.map((x) => x.cle.slice(0, 36)), [id], "le chapitre est intact");
  egal((await demander(chapitre(2, [10]))).s, 200, "débloqué");
  egal((await demander({ action: "etat" }, "", { "x-cron-secret": "faux" })).s, 401, "faux planificateur");
});

cas("un envoi oublié sept jours rend sa place", async (m) => {
  const r = await demander(chapitre(1, [1000, 1000])); await poser(r.envois[0], 1000);
  const pret = await complet(2, [500]);
  await m.vieillir(r.id); await m.vieillir(pret);
  await demander({}, "", { "x-cron-secret": CRON });
  egal([(await etat()).chapitres.map((c: A) => c.id), (await etat()).pris, m.objets.length], [[pret], 500, 1]);
});

cas("limite du jour : 2 300 planches, puis un refus clair", async () => {
  const id = await complet(1, Array(400).fill(10));
  for (let i = 0; i < 5; i++) egal((await demander({ action: "lire", id })).s, 200, "lecture " + i);
  const r = await demander({ action: "lire", id });
  egal([r.s, r.refus], [429, "jour"]);
  const l = await demander({ action: "lire", id, cles: [] });
  egal([l.s, l.planches.length], [200, 400], "sans rien télécharger, le chapitre s'ouvre");
});

cas("corriger : déplacer, retirer, recoller, et la place des retirées revient", async (m) => {
  const id = await complet(1, [100, 200, 300, 400]);
  const [a, b, c, d] = (await demander({ action: "lire", id })).planches.map((p: A) => p.c);
  egal((await demander({ action: "corriger", id, ordre: [[a], [a]] })).refus, "ordre");
  egal((await demander({ action: "corriger", id, ordre: [["ailleurs"]] })).refus, "ordre");
  egal((await demander({ action: "corriger", id, ordre: [[d], [b, c]] })).ok, true);
  const l = await demander({ action: "lire", id });
  egal(l.planches.map((p: A) => [p.c, p.g]), [[d, false], [b, false], [c, true]]);
  egal([(await etat()).pris, (await etat()).chapitres[0].nb, m.objets.length], [900, 2, 3]);
  m.panne = { panneEffacer: true };
  egal((await demander({ action: "corriger", id, ordre: [[d]] })).reste, true, "effacement raté, dit");
  egal((await etat()).pris, 900, "et compté");
  m.panne = {}; await nuit();
  egal([(await etat()).pris, m.objets.length], [400, 1], "rattrapé au contrôle");
});

cas("doublon, numéro décimal", async () => {
  await complet(10.5, [10]);
  egal((await demander(chapitre(10.5, [10]))).refus, "doublon");
  egal((await demander(chapitre(10.555, [10]))).s, 400);
  egal((await etat()).chapitres[0].numero, 10.5);
});
