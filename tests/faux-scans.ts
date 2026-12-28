// La VRAIE fonction `scans`, posée sur le faux monde, pour les tests d'écran.
//
//     deno run -A tests/faux-scans.ts <port>       (lancé par spec13-chapitres.js)
//
// POURQUOI PAS UN SERVEUR SIMULÉ DANS LA PAGE. Il dirait ce que l'app espère
// entendre. Ici, un champ renommé d'un seul côté fait tomber la suite.
import { servir } from "../supabase/functions/scans/relais.ts";
import { APP, Monde } from "../supabase/functions/scans/faux-monde.ts";

const m = new Monde();
await m.vivre(async () => {
  await Deno.serve({ port: Number(Deno.args[0]), hostname: "127.0.0.1", onListen: () => console.log("pret") }, async (r) => {
    const u = new URL(r.url);
    if (u.pathname === "/scans") {
      return await servir(new Request("https://f/scans", { method: r.method, body: r.body && await r.text(),
        headers: { Origin: APP, Authorization: r.headers.get("Authorization") || "" } }));
    }
    if (u.pathname === "/b2") {
      const h = new Headers({ "content-type": r.headers.get("x-type") || "" });
      return await m.backblaze(new URL(u.searchParams.get("u")!), r.method, h, new Uint8Array(await r.arrayBuffer()));
    }
    const q = await r.json();
    if (q.panne) m.panne = q.panne;
    if (q.perdu) m.objets.push({ cle: "perdu/x", v: "p" + q.perdu, taille: q.perdu });
    if (q.plafond) m.garde.plafond = q.plafond;
    if (q.vide) { m.objets = []; m.chapitres = []; m.panne = {}; Object.assign(m.garde, { ecart: 0, plafond: 9_500_000_000 }); }
    return Response.json({ chapitres: m.chapitres, objets: m.objets.map((o) => [o.cle, o.taille]), garde: m.garde });
  }).finished;
});
