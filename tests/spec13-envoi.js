/* ---------------------------------------------------------------------------
   SPEC-13 lot C2a — UNE RÉPONSE QUI SE TAIT, UNE RÉPONSE QUI TRAÎNE (28/12/2026).

     BASE=http://localhost:8099 node tests/spec13-envoi.js        (environ 60 s)

   Le délai de `sbFetch` s'arrêtait au début de la réponse : un serveur qui se
   taisait au milieu bloquait l'envoi des lectures, et la synchro, tant que l'app
   restait ouverte. Mais `sbFetch` porte aussi la bibliothèque entière : un délai
   sur la réponse COMPLÈTE couperait un réseau lent et sain.

   Un VRAI serveur, pas une route de Playwright : elle rend sa réponse d'un bloc,
   et le défaut est justement dans ce qui se passe entre deux morceaux. Les durées
   sont les vraies : raccourcies, elles ne prouveraient rien des 45 secondes.
--------------------------------------------------------------------------- */
const { chromium } = require('playwright');
const http = require('http');
const BASE = process.env.BASE || 'http://localhost:8099';
const MOI = '00000000-0000-4000-8000-000000000001', ID = '00000000-0000-4000-9000-000000000010';
const pause = ms=> new Promise(f=> setTimeout(f, ms));
let soucis = 0;

/* `mode` dit comment le serveur répond ; `recus` garde ce qui lui est arrivé. */
async function serveur(){
  const s = { mode:'sain', recus:[], lignes:[] };
  const h = http.createServer(async (q, r)=>{
    const cors = { 'access-control-allow-origin':'*', 'access-control-allow-headers':'*', 'access-control-allow-methods':'*', 'content-type':'application/json' };
    let corps = ''; for await (const m of q) corps += m;
    if(q.method === 'OPTIONS'){ r.writeHead(200, cors); return r.end(); }
    s.recus.push({ methode:q.method, url:q.url, corps });
    r.writeHead(200, cors);
    const mode = s.mode;
    if(mode === 'muet') return r.write('[');
    if(mode === 'lent'){
      /* 4 Mo, accents compris, en 52 secondes. Coupés n'importe où : un « é » à
         cheval sur deux morceaux doit arriver entier. */
      const tout = Buffer.from(JSON.stringify([{ data:'é'.repeat(2e6), fin:'oui' }])), n = 52, pas = Math.ceil(tout.length / n / 2) * 2 + 1;
      for(let k = 0; k * pas < tout.length; k++){ r.write(tout.subarray(k * pas, (k + 1) * pas)); await pause(1000); }
      return r.end();
    }
    if(mode === 'moitie') return r.write(JSON.stringify(s.lignes).slice(0, 60));
    if(/noter_lecture/.test(q.url)) return r.end(JSON.stringify(JSON.parse(corps).p_lectures.map(x=> ({ id:x.id, planche:x.planche || 0, cle:x.cle || null, maj:x.maj || 0, lu:!!x.lu, lu_maj:x.lu_maj || 0 }))));
    r.end(/mes_series/.test(q.url) && q.method === 'GET' ? JSON.stringify(s.lignes) : '[]');
  });
  await new Promise(f=> h.listen(0, '127.0.0.1', f));
  s.url = 'http://127.0.0.1:' + h.address().port; s.fermer = ()=>{ h.closeAllConnections(); h.close(); };
  return s;
}
async function app(nav, s, log){
  const ctx = await nav.newContext({ serviceWorkers:'block' }), page = await ctx.newPage();
  page.on('pageerror', e=>{ log.push('   ✗ erreur JavaScript : ' + e.message); soucis++; });
  await page.route(/supabase\.co/, r=> r.abort());
  await page.goto(BASE + '/index.html', { waitUntil:'load' });
  await page.waitForFunction(()=> typeof db !== 'undefined' && !document.body.classList.contains('booting'));
  await page.evaluate(([url, uid])=>{
    db.sync = Object.assign({}, db.sync, { url:url }); localStorage.setItem('ms.scans.v1', uid);
    db.auth = { token:'oui', uid:uid, email:'essai@example.invalid' }; db.proprio = uid;
    db.shows = { 77:{ id:77, name:'Ballon Bleu', seasons:[], genres:[], genre_ids:[] } };
  }, [s.url, MOI]);
  return page;
}
const ok = (log, cond, mot)=>{ log.push((cond ? '   ✓ ' : '   ✗ ') + mot); if(!cond) soucis++; };

async function muette(nav, log){
  log.push('\n§1 — Une réponse qui se tait est coupée, et l\'envoi repart');
  const s = await serveur(), page = await app(nav, s, log);
  s.mode = 'muet';
  await page.evaluate(id=>{ mgPoser(id, { planche:5, cle:'a', maj:Date.now() }); mgEnvoyer(); }, ID);
  await pause(1500);
  ok(log, await page.evaluate(()=> mgVol), 'l\'envoi attend la suite de la réponse');
  s.mode = 'sain';
  await page.waitForFunction(()=> !mgVol, null, { timeout:45000 }).catch(()=>{});
  ok(log, !await page.evaluate(()=> mgVol), 'il est coupé sans quitter l\'app');
  ok(log, await page.evaluate(id=> mgAttente()[id] && mgAttente()[id].planche === 5, ID), 'la lecture est toujours sur l\'appareil');
  await page.evaluate(()=> mgEnvoyer()); await pause(500);
  ok(log, await page.evaluate(()=> !Object.keys(mgAttente()).length), 'et l\'envoi suivant passe');
  s.fermer();
}
async function lente(nav, log){
  log.push('\n§2 — 4 Mo qui arrivent en 52 secondes sont acceptés');
  const s = await serveur(), page = await app(nav, s, log);
  s.mode = 'lent';
  const r = await page.evaluate(async ()=>{ const t = Date.now(); try{ const x = await sbFetch('/rest/v1/essai'); return [Date.now() - t, x[0].data === 'é'.repeat(2e6), x[0].fin]; }catch(e){ return [Date.now() - t, String(e.message)]; } });
  ok(log, r[0] > 47000 && r[1] === true && r[2] === 'oui', 'reçue entière après ' + Math.round(r[0] / 1000) + ' s, aucun accent abîmé' + (r[1] === true ? '' : ' — ' + r[1]));
  s.fermer();
}
async function bibliotheque(nav, log){
  log.push('\n§3 — Une coupure au milieu de la bibliothèque n\'y touche pas');
  const s = await serveur(), page = await app(nav, s, log);
  s.lignes = [{ updated_at:'2026-12-28T10:00:00+00:00', data:{ shows:{ 78:{ id:78, name:'Cap au Large', seasons:[], genres:[], genre_ids:[] } }, movies:{} } }];
  s.mode = 'moitie';
  await page.evaluate(()=> writeNow());
  const lire = ()=> page.evaluate(()=> JSON.stringify([db.shows, db.movies])), avant = await lire();
  await page.evaluate(()=>{ syncNow(true); });
  await page.waitForFunction(()=> !syncing, null, { timeout:45000 }).catch(()=>{});
  ok(log, await page.evaluate(()=> !syncing && syncState === 'err'), 'la synchro s\'arrête et le dit');
  ok(log, await lire() === avant, 'la bibliothèque est exactement la même');
  ok(log, !s.recus.some(x=> /mes_series/.test(x.url) && x.methode !== 'GET'), 'rien n\'a été réécrit en ligne à partir d\'une moitié de réponse');
  s.mode = 'sain'; await page.evaluate(()=> syncNow(true));
  ok(log, await page.evaluate(()=> !!db.shows[77] && !!db.shows[78]), 'la synchro suivante réunit les deux');
  s.fermer();
}
/* iOS fige l'app en arrière-plan : au réveil, le minuteur a expiré sans que le
   réseau y soit pour rien. */
async function reveil(nav, log){
  log.push('\n§4 — Un téléphone qui a dormi n\'est pas un serveur muet');
  const s = await serveur(), page = await app(nav, s, log);
  s.mode = 'muet';
  const r = await page.evaluate(async ()=>{
    const vrai = Date.now; let coupe = 0; const t0 = vrai();
    const p = sbFetch('/rest/v1/essai').catch(()=>{ coupe = vrai() - t0; });
    await new Promise(f=> setTimeout(f, 2000)); Date.now = ()=> vrai() + 300000;      // cinq minutes de sommeil
    await p; Date.now = vrai; return coupe;
  });
  ok(log, r > 50000, 'il laisse un délai entier après le réveil (coupé après ' + Math.round(r / 1000) + ' s)');
  s.fermer();
}
(async ()=>{
  const nav = await chromium.launch();
  await Promise.all([muette, lente, bibliotheque, reveil].map(async f=>{
    const log = [];
    try{ await f(nav, log); }catch(e){ log.push('   ✗ interrompu : ' + String(e && e.stack || e).slice(0, 500)); soucis++; }
    console.log(log.join('\n'));
  }));
  await nav.close();
  console.log(soucis ? '\n' + soucis + ' échec(s)' : '\nTout passe.');
  process.exit(soucis ? 1 : 0);
})();
