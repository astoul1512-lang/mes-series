// La suppression d'un compte — SPEC-13 lot B (28/12/2026).
//
//     deno test -A supabase/functions/supprimer-compte/index.test.ts
//
// `AVANT=<fichier>` rejoue aussi une version PRÉCÉDENTE de la fonction et compare
// les deux suites d'appels, un par un : c'est la preuve qu'un compte sans
// chapitre est supprimé comme avant.
import { CRON, egal, Monde, NON, OUI } from "../scans/faux-monde.ts";
import { servir } from "../scans/relais.ts";

// La fonction ouvre son port en se chargeant : on attrape ce qu'elle lui donne.
let n = 0;
async function charger(chemin: string): Promise<(r: Request) => Promise<Response>> {
  Deno.env.set("SUPABASE_URL", "https://projet.supabase.co"); Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "cle-de-service");
  const vrai = Deno.serve; let h: unknown;
  Object.defineProperty(Deno, "serve", { value: (f: unknown) => { h = f; }, configurable: true, writable: true });
  try { await import(new URL(chemin, import.meta.url).href + "?" + n++); } finally { Object.defineProperty(Deno, "serve", { value: vrai, configurable: true, writable: true }); }
  return h as (r: Request) => Promise<Response>;
}
const partir = (h: (r: Request) => Promise<Response>, jeton: string) =>
  h(new Request("https://f", { method: "POST", headers: { Authorization: "Bearer " + jeton } })).then(async (r) => [r.status, await r.json()]);
const cas = (nom: string, f: (m: Monde) => Promise<void>) =>
  Deno.test(nom, async () => { const m = await Monde.neuf(); try { await m.vivre(() => f(m)); } finally { m.fermer(); } });

async function chapitres(m: Monde, combien: number) {
  for (let i = 1; i <= combien; i++) {
    const r = await (await servir(new Request("https://f", { method: "POST", headers: { Authorization: "Bearer oui" },
      body: JSON.stringify({ action: "ouvrir", type: "tv", fiche: 7, numero: i, planches: [{ w: 8, h: 12, o: 10, t: "w", p: 1, a: 0, b: 12 }] }) }))).json();
    await fetch(r.envois[0].url, { method: "PUT", headers: { "Content-Type": "image/webp" }, body: new Uint8Array(10) });
  }
  await m.attendre(); m.appels = []; m.b2 = 0;
}

cas("compte sans chapitre : supprimé, sans un appel à Backblaze, même en panne", async (m) => {
  const h = await charger("./index.ts");
  m.panne = { panneB2: true };
  egal(await partir(h, "non"), [200, { ok: true }]);
  egal(m.b2, 0, "appels à Backblaze");
  egal(m.appels.at(-1), "DELETE /auth/v1/admin/users/" + NON, "le compte part en dernier");
  egal(m.appels.slice(1, 3), ["POST /rest/v1/rpc/scans_a_supprimer", `DELETE /rest/v1/scans_lecture?compte=eq.${NON}`]);
  if (Deno.env.get("AVANT")) {
    const neufs = m.appels.filter((a) => !a.includes("/scans_") && !a.includes("/rpc/scans"));
    m.appels = [];
    egal(await partir(await charger(Deno.env.get("AVANT")!), "non"), [200, { ok: true }]);
    egal(neufs, m.appels, "mêmes appels, même ordre qu'avant");
    console.log("   identique à la version précédente : " + m.appels.length + " appels");
  }
});

cas("la 022 absente de la base : le compte se supprime quand même", async (m) => {
  m.panne = { sansTable: true };
  egal(await partir(await charger("./index.ts"), "non"), [200, { ok: true }]);
  egal(m.appels.filter((a) => a.startsWith("DELETE") && a.includes("scans")), []);
});

for (const combien of [2, 25]) cas(`compte avec ${combien} chapitres : images d'abord, compte en dernier`, async (m) => {
  await chapitres(m, combien);
  egal(m.objets.length, combien);
  m.objets.push({ cle: "aaaaaaaa-0000-4000-8000-000000000000/x", v: "z", taille: 5 }); // à quelqu'un d'autre
  egal(await partir(await charger("./index.ts"), "oui"), [200, { ok: true }]);
  egal(m.objets.map((o) => o.v), ["z"], "ses images sont parties, pas celles des autres");
  egal(await m.sql("scans_inventaire", {}), [], "ses lignes aussi");
  egal(m.appels.at(-1), "DELETE /auth/v1/admin/users/" + OUI);
});

cas("un second appareil envoie pendant la suppression : aucune image ne reste", async (m) => {
  await chapitres(m, 1);
  const demander = (corps: unknown) => servir(new Request("https://f", { method: "POST", headers: { Authorization: "Bearer oui" }, body: JSON.stringify(corps) }));
  const ch = (numero: number) => ({ action: "ouvrir", type: "tv", fiche: 7, numero, planches: [{ w: 8, h: 12, o: 10, t: "w", p: 1, a: 0, b: 12 }] });
  const vieux = await (await demander(ch(8))).json(); // ouvert juste avant : ses adresses marchent encore
  let s = 0;
  m.pendantListe = async () => { s = (await demander(ch(9))).status; };
  egal(await partir(await charger("./index.ts"), "oui"), [200, { ok: true }]);
  if (s === 200) throw new Error("un chapitre s'est ouvert pendant la suppression");
  await fetch(vieux.envois[0].url, { method: "PUT", headers: { "Content-Type": "image/webp" }, body: new Uint8Array(10) });
  egal([m.objets.length, (await m.sql("scans_inventaire", {})).length], [1, 1], "arrivée trop tard, mais toujours connue et comptée");
  await m.attendre();
  await servir(new Request("https://f", { method: "POST", headers: { "x-cron-secret": CRON }, body: "{}" }));
  egal([m.objets.length, await m.sql("scans_inventaire", {})], [0, []], "le contrôle de la nuit finit");
});

cas("Backblaze en panne : le compte et la bibliothèque restent entiers", async (m) => {
  await chapitres(m, 2);
  for (const panne of [{ panneB2: true }, { panneEffacer: true }]) {
    m.panne = panne; m.appels = [];
    const [s, d] = await partir(await charger("./index.ts"), "oui") as [number, { erreur: string }];
    egal([s, d.erreur], [500, "images non effacées, réessaie plus tard"]);
    egal(m.appels.filter((a) => a.startsWith("DELETE")), [], "rien d'autre n'a été effacé");
  }
  m.panne = {};
  egal(await partir(await charger("./index.ts"), "oui"), [200, { ok: true }], "réessayer finit le travail");
  egal(m.objets.length, 0);
});

cas("jeton absent ou faux : refus", async () => {
  const h = await charger("./index.ts");
  egal((await partir(h, "faux"))[0], 401);
});
