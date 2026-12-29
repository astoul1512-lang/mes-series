/* ---------------------------------------------------------------------------
   SPEC-13 lot D1 — L'AJOUT EN LOT VU DE L'ÉCRAN (29/12/2026).

     BASE=http://localhost:8099 node tests/spec13-lot.js        (il faut Deno)

   Même montage que `spec13-chapitres.js` : l'app réelle, l'encodeur réel, la
   fonction `scans` réelle ; seuls Supabase et Backblaze sont faux, et les PDF sont
   dessinés par script. CAPTURES=<dossier> garde une image de chaque écran.

   CE QUE LE DÉCOR RACCOURCIT : `LO_REGLES.attente` et `lent` (15 s et 10 min → moins d'une seconde) et le `bouquet`
   (25 → 3). Sans conséquence : ce sont les seules valeurs lues, la règle qui les lit
   est la vraie. Le jeton, lui, expire comme en vrai : 401, puis renouvellement.
--------------------------------------------------------------------------- */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const { installerFabrique } = require('./fabrique-pdf.js');
const BASE = process.env.BASE || 'http://localhost:8099', CAPTURES = process.env.CAPTURES;
const maison = path.join(os.homedir(), '.deno/bin/deno'), DENO = fs.existsSync(maison) ? maison : 'deno';
const MOI = '00000000-0000-4000-8000-000000000001';
let soucis = 0;
/* Les blocs tournent en parallèle, chacun avec son faux serveur : chacun garde ses
   lignes et les rend d'un seul tenant. */
const { AsyncLocalStorage } = require('async_hooks'), JOURNAL = new AsyncLocalStorage();
const dire = x=> JOURNAL.getStore().push(x);
function ok(cond, msg){ dire((cond ? '   ✓ ' : '   ✗ ') + msg); if(!cond) soucis++; }
function egal(a, b, msg){ const x = JSON.stringify(a), y = JSON.stringify(b); ok(x === y, msg + (x === y ? '' : ' — obtenu ' + x + ', attendu ' + y)); }

async function monde(port){
  const p = spawn(DENO, ['run', '-A', path.join(__dirname, 'faux-scans.ts'), String(port)]);
  await new Promise((oui, non)=>{ let err = ''; p.stdout.on('data', d=> /pret/.test(d) && oui()); p.stderr.on('data', d=> err += d); p.on('error', non); p.on('exit', c=> non(new Error('faux serveur arrêté (' + c + ') ' + err.slice(0, 500)))); });
  const u = 'http://127.0.0.1:' + port;
  return { u, tuer:()=>{ p.removeAllListeners('exit'); p.kill(); }, dire:q=> fetch(u + '/ctl', { method:'POST', body:JSON.stringify(q || {}) }).then(r=> r.json()) };
}

const cors = { 'access-control-allow-origin':'*', 'access-control-allow-headers':'*', 'access-control-allow-methods':'*' };
/* `ctx` donné : un second ONGLET du même navigateur. Sinon : un autre APPAREIL. */
async function ouvrir(nav, m, ctx){
  ctx = ctx || await nav.newContext({ viewport:{ width:390, height:844 }, hasTouch:true, deviceScaleFactor:CAPTURES ? 2 : 1, serviceWorkers:'block' });
  const page = await ctx.newPage();
  Object.assign(page, { erreurs:[], appels:[], puts:0, coupe:false, jeton:'oui', refus:false, renouvele:0, lent:0, pannePut:false, avant:null });
  page.on('pageerror', e=> page.erreurs.push(e.message));
  await page.route(/\.supabase\.co\//, async r=>{
    const q = r.request(), url = q.url();
    if(q.method() === 'OPTIONS') return r.fulfill({ status:200, headers:cors });
    if(page.coupe) return r.abort();
    if(/auth\/v1\/token/.test(url)){
      page.renouvele++;
      if(page.refus) return r.fulfill({ status:400, headers:cors, json:{ error:'invalid_grant' } });
      return r.fulfill({ headers:cors, json:{ access_token:page.jeton, refresh_token:'r2', user:{ id:MOI, email:'essai@example.invalid' } } });
    }
    if(/rpc\/scans_autorise/.test(url)) return r.fulfill({ headers:cors, json:true });
    if(/functions\/v1\/tmdb/.test(url)) return r.fulfill({ status:503, headers:cors, json:{} });
    if(!/functions\/v1\/scans/.test(url)) return r.fulfill({ headers:cors, json:[] });
    /* Le jeton présenté doit être celui du moment : un ancien reçoit 401. */
    if(q.headers().authorization !== 'Bearer ' + page.jeton) return r.fulfill({ status:401, headers:cors, json:{ erreur:'jeton invalide' } });
    page.appels.push(JSON.parse(q.postData()).action);
    /* `avant` : un cas glisse ici sa panne à lui. Il rend `true` quand il a répondu. */
    if(page.avant && await page.avant(JSON.parse(q.postData()), r, q)) return;
    const x = await fetch(m.u + '/scans', { method:'POST', headers:{ Authorization:'Bearer oui' }, body:q.postData() });
    return r.fulfill({ status:x.status, headers:Object.assign({ 'content-type':'application/json' }, cors), body:await x.text() });
  });
  await page.route(/backblazeb2\.com\//, async r=>{
    const q = r.request();
    if(q.method() === 'OPTIONS') return r.fulfill({ status:200, headers:cors });
    if(page.coupe || page.pannePut) return r.abort();
    if(page.lent) await new Promise(f=> setTimeout(f, page.lent));
    page.puts++;
    const x = await fetch(m.u + '/b2?u=' + encodeURIComponent(q.url()), { method:q.method(), headers:{ 'x-type':q.headers()['content-type'] || '' }, body:q.postDataBuffer() });
    return r.fulfill({ status:x.status, headers:cors, body:Buffer.from(await x.arrayBuffer()) });
  });
  page.entrer = async ()=>{
    await page.goto(BASE + '/index.html', { waitUntil:'load' });
    await page.waitForFunction(()=> typeof db !== 'undefined' && !document.body.classList.contains('booting'));
    await page.evaluate(installerFabrique);
    await page.evaluate(([jeton, uid])=>{
      localStorage.setItem('ms.scans.v1', uid); localStorage.setItem('ms.scans.tri', 'debut');
      db.auth = { token:jeton, refresh:'r1', uid:uid, email:'essai@example.invalid' }; db.proprio = uid;
      db.shows = { 77:{ id:77, name:'Ballon Bleu', seasons:[] }, 78:{ id:78, name:'Cap au Large', seasons:[] }, 79:{ id:79, name:'<img src=x onerror=window.pirate=1>', seasons:[] } };
      Object.assign(LO_REGLES, { attente:300, attenteMax:600, bouquet:3, battement:200, lent:900 });
    }, [page.jeton, MOI]);
    await page.waitForTimeout(400);
  };
  page.aller = async ()=>{ await page.evaluate(()=> go('mangas', { from:'profile' })); await page.waitForSelector('.lotouvre'); await page.waitForTimeout(450);
    await page.locator('.lotouvre').click(); await page.waitForSelector('#lotcorps'); await page.waitForTimeout(450); };
  page.donner = l=> page.setInputFiles('#lotfic', l);
  page.texte = s=> page.locator(s || '#lotcorps').innerText();
  page.photo = async (nom, tout)=>{ if(CAPTURES){ await page.waitForTimeout(400); await page.screenshot({ path:path.join(CAPTURES, nom + '.png'), fullPage:!!tout }); } };
  page.lancer = async ()=>{ await page.locator('#lotgo').click(); };
  /* Fini, liste relue ET écran repeint : entre les deux, il dit encore l'état d'avant. */
  page.finir = async ()=>{ await page.waitForFunction(()=> loLot && loLot.phase === 'fini' && !loLot.actif && !mesChapitres.encours, null, { timeout:40000 }); await page.waitForTimeout(80); };
  page.pause = cause=> page.waitForFunction(c=> loLot && !loLot.actif && loLot.pause && loLot.pause.cause === c, cause, { timeout:20000 });
  await page.entrer();
  return page;
}
const bouton = (page, dans, texte)=> page.locator(dans + ' button', { hasText:texte }).first();

/* Les PDF : dessinés une fois, réemployés. Deux planches nettes ; une bande dont une
   coupe traverse un dessin ; un fichier abîmé. */
let NET, DOUTE;
const CASSE = Buffer.from('ceci n\'est pas un PDF');
const pdf = (n, corps, titre)=> ({ name:(titre || 'Ballon Bleu') + ' - Chapitre ' + n + '.pdf', mimeType:'application/pdf', buffer:corps || NET });
async function dessiner(page){
  const faire = async f=> Buffer.from(await page.evaluate('(async()=>Array.from(await (' + f + ')()))()'));
  NET = await faire('async ()=> fPdf([await fImage([1], 420, 600), await fImage([2], 420, 600)])');
  DOUTE = await faire('async ()=> fPdf([await fImage([1], 420, 600), await fImage([2], 420, 600), await fImage([3,4,5], 420, 600, { liens:{ 0:"encre" } }), await fImage([6], 420, 600)])');
}
const enLigne = async m=> (await m.dire()).chapitres.filter(c=> c.etat === 'pret').map(c=> c.numero).sort((a, b)=> a - b);

async function parcours(nav, m){
  dire('\n§1 — Choisir, lire le récapitulatif, lancer');
  const page = await ouvrir(nav, m);
  await dessiner(page);
  await page.aller();
  await page.photo('1-choisir');
  /* Dans le désordre, avec un double, un sans numéro, un intrus et un trou (le 4). */
  await page.donner([pdf(10), pdf(2), pdf(1), pdf(3, DOUTE), pdf(5, CASSE), pdf(6), { name:'Ballon Bleu - Chapitre 2 (1).pdf', mimeType:'application/pdf', buffer:NET },
    { name:'Ballon Bleu - bonus.pdf', mimeType:'application/pdf', buffer:NET }, pdf(7, NET, 'Cap au Large')]);
  let t = await page.texte();
  ok(/Ballon Bleu/.test(t) && /7 chapitres/.test(t) && /1 à 3, 5 à 7, 10/.test(t), 'la série est reconnue, les numéros triés en nombre');
  ok(/Fichiers écartés\s*2/.test(t) && /1 fichier porte un autre titre/.test(t) && /Cap au Large - Chapitre 7/.test(t), 'le double, le fichier sans numéro et l\'intrus sont dits');
  egal([page.appels.filter(a=> a !== 'etat').length, page.puts], [0, 0], 'rien n\'est parti');
  await page.photo('2-recapitulatif', true);

  dire('\n§2 — Mauvaise série : une question avant de lancer');
  await page.lancer(); await page.waitForTimeout(400);
  ok(/Est-ce bien « Ballon Bleu »/.test(await page.texte('#sheetin')), 'elle est posée');
  await page.photo('3-mauvaise-serie');
  await bouton(page, '#sheetin', 'Revenir').click(); await page.waitForTimeout(500);
  egal([await page.evaluate(()=> loLot.phase), page.appels.filter(a=> a !== 'etat').length], ['choix', 0], '« Revenir » ne lance rien');
  await bouton(page, '#lotcorps', 'Les écarter').click();
  ok(/6 chapitres/.test(await page.texte()) && !/autre titre/.test(await page.texte()), 'l\'intrus s\'écarte d\'un geste');

  dire('\n§3 — La file : un doute attend, une erreur n\'arrête rien');
  page.appels = []; page.lent = CAPTURES ? 350 : 0;
  await page.lancer();
  if(CAPTURES){ await page.waitForFunction(()=> loLot.faits >= 1 && loLot.envoi && loLot.envoi.fait > 0); await page.photo('4-en-cours'); }
  page.lent = 0;
  await page.finir();
  egal(await enLigne(m), [1, 2, 6, 10], 'les quatre chapitres nets sont en ligne');
  t = await page.texte();
  ok(/coupe à regarder/.test(t) && /Chapitre 3/.test(t), 'le chapitre 3 attend ta vérification');
  ok(/Chapitre 5/.test(t) && /Relancer/.test(t), 'le chapitre 5 est en erreur, seul');
  ok(/Numéros manquants\s*4, 7 à 9/.test(t), 'le bilan dit les numéros manquants, sans y mêler le 3 et le 5');
  await page.photo('5-bilan', true);

  dire('\n§4 — Vérifier une coupe, puis le chapitre part');
  await bouton(page, '#lotcorps', 'Vérifier').click(); await page.waitForSelector('.scncoupe'); await page.waitForTimeout(400);
  await page.photo('6-verifier');
  await bouton(page, '.scncoupe', 'Recoller').click(); await page.waitForTimeout(300);
  await page.locator('.scnvalider .btn').click();
  await page.waitForFunction(()=> view === 'lot'); await page.finir();
  egal(await enLigne(m), [1, 2, 3, 6, 10], 'il est en ligne');
  egal((await m.dire()).chapitres.find(c=> c.numero === 3).nb, 5, 'avec la planche recollée à la main, et pas six');
  egal(await page.evaluate(()=> [scan.phase, view]), ['choix', 'lot'], 'l\'écran de découpe est rendu, retour au lot');

  dire('\n§5 — Le bilan se retrouve, après un rechargement');
  await page.entrer(); await page.aller();
  ok(/Derniers ajouts/.test(await page.texte()) && /5 chapitres envoyés/.test(await page.texte()), 'il est dans la liste des derniers ajouts');
  await page.locator('.lotfiche').first().click(); await page.waitForTimeout(400);
  t = await page.texte('#sheetin');
  ok(/En erreur\s*5/.test(t) && /Numéros manquants\s*4, 7 à 9/.test(t) && /Place utilisée/.test(t), 'complet : erreurs, manquants, place');
  await page.photo('7-bilan-retrouve');
  egal(page.erreurs, [], 'aucune erreur JavaScript');
  await page.context().close();
}

async function coupures(nav, m){
  dire('\n§6 — Le réseau tombe au milieu, puis revient');
  await m.dire({ vide:1 });
  const page = await ouvrir(nav, m);
  await page.aller(); await page.donner([1, 2, 3, 4, 5, 6, 7, 8].map(n=> pdf(n)));
  page.appels = []; page.lent = 60;
  await page.lancer(); await page.waitForFunction(()=> loLot.faits >= 2);
  page.coupe = true; await page.pause('reseau');
  ok(/Connexion coupée/.test(await page.texte()), 'le lot se met en pause et le dit');
  await page.photo('8-connexion-coupee');
  const avant = (await enLigne(m)).length;
  await page.waitForTimeout(1500); page.coupe = false;
  /* Le contrôle de la nuit relit tout Backblaze et compare. Il tombe ici en plein envoi. */
  await page.waitForFunction(()=> loLot.actif && loLot.envoi && loLot.envoi.etape === 'envoyer');
  const c = await page.evaluate(()=> scServeur({ action:'controler' }));
  egal([c.ecart, await page.evaluate(()=> loLot.phase)], [0, 'marche'], 'contrôle de Backblaze en plein envoi : aucune fausse alerte');
  await page.finir();
  egal(await enLigne(m), [1, 2, 3, 4, 5, 6, 7, 8], 'il est reparti seul : tout est en ligne (' + avant + ' avant la coupure)');
  const s = await m.dire();
  egal([s.chapitres.length, s.objets.length, new Set(s.objets.map(o=> o[0])).size], [8, 16, 16], 'aucun chapitre en double, aucune planche envoyée deux fois');
  /* Point 5 d'Adrien : la liste entière n'est pas redemandée à chaque chapitre. */
  const etats = page.appels.filter(a=> a === 'etat').length;
  ok(etats <= 6, 'huit chapitres, ' + etats + ' demandes de la liste entière (au départ, après le premier, tous les trois, à la fin)');
  ok(await page.evaluate(()=> scEtatConnu().chapitres.length === 8), 'et la liste gardée ici est complète');
  await page.context().close();
}

async function session(nav, m){
  dire('\n§7 — La connexion expire');
  await m.dire({ vide:1 });
  const page = await ouvrir(nav, m);
  await page.aller(); await page.donner([1, 2, 3, 4, 5, 6].map(n=> pdf(n)));
  page.lent = 60;
  await page.lancer(); await page.waitForFunction(()=> loLot.faits >= 1);
  page.jeton = 'neuf';
  await page.waitForFunction(()=> loLot.faits >= 3);
  egal([page.renouvele, await page.evaluate(()=> db.auth.token)], [1, 'neuf'], 'elle se renouvelle seule, une fois, sans arrêter le lot');
  /* Cette fois le renouvellement est refusé pour de bon. */
  page.refus = true; page.jeton = 'encore';
  await page.pause('session');
  ok(await page.evaluate(()=> !signedIn() && loLot.phase === 'marche'), 'renouvellement refusé : le lot attend, la file est intacte');
  const la = (await enLigne(m)).length;
  await page.waitForTimeout(1000);
  egal((await enLigne(m)).length, la, 'rien ne part pendant ce temps');
  page.refus = false;
  await page.evaluate(uid=> applySession({ access_token:'encore', refresh_token:'r3', user:{ id:uid, email:'essai@example.invalid' } }), MOI);
  await page.finir();
  egal([await enLigne(m), (await m.dire()).chapitres.length], [[1, 2, 3, 4, 5, 6], 6], 'reconnecté, il reprend seul et finit, sans doublon');
  await page.context().close();
}

async function onglet(nav, m){
  dire('\n§8 — Mise à jour, fermeture, second onglet, second appareil');
  await m.dire({ vide:1 });
  const page = await ouvrir(nav, m);
  await page.aller(); await page.donner([1, 2, 3, 4, 5, 6, 7, 8].map(n=> pdf(n)));
  page.lent = 2500;
  await page.lancer(); await page.waitForFunction(()=> loLot.faits >= 1);
  await page.evaluate(()=>{ window.temoin = 1; montrerBandeauMaj(); });
  ok(await page.evaluate(()=> !document.getElementById('majbandeau') && window.temoin === 1), 'une nouvelle version : ni rechargement, ni bandeau pendant le lot');

  const deux = await ouvrir(nav, m, page.context());
  await deux.aller(); await deux.donner([pdf(20), pdf(21)]); await deux.lancer();
  await deux.waitForFunction(()=> loLot.err || loLot.pause, null, { timeout:15000 });
  ok(/autre onglet/.test(await deux.texte()) && !deux.appels.includes('ouvrir'), 'un second onglet ne peut pas lancer un lot');
  await deux.photo('9-second-onglet');
  await deux.close();

  const tel = await ouvrir(nav, m);
  await tel.aller(); await tel.donner([pdf(7), pdf(8), pdf(30)]); await tel.lancer();
  await tel.waitForFunction(()=> loLot.err || loLot.pause || loLot.phase === 'fini', null, { timeout:15000 });
  ok(/Un autre appareil/.test(await tel.texte()) && !tel.appels.includes('ouvrir'), 'un second appareil non plus');
  await tel.context().close();

  let demande = 0;
  ok(await page.evaluate(()=> loEnCours()), 'le lot tourne encore au moment de fermer');
  page.on('dialog', d=>{ if(d.type() === 'beforeunload') demande++; d.dismiss(); });
  await page.close({ runBeforeUnload:true }); await page.waitForTimeout(600);
  egal([demande, page.isClosed()], [1, false], 'fermer l\'onglet demande confirmation, et refuser le garde ouvert');
  page.lent = 0; await page.finir();
  egal(await enLigne(m), [1, 2, 3, 4, 5, 6, 7, 8], 'le premier lot a fini sans être gêné');
  ok(await page.waitForSelector('#majbandeau', { timeout:5000 }).then(()=> true, ()=> false), 'le bandeau de mise à jour apparaît à la fin');
  await page.close({ runBeforeUnload:true }); await new Promise(f=> setTimeout(f, 800));
  egal([demande, page.isClosed()], [1, true], 'lot fini : l\'onglet se ferme sans question');
}

async function croises(nav, m){
  dire('\n§9 — Deux appareils lancent au même instant');
  await m.dire({ vide:1 });
  const a = await ouvrir(nav, m), b = await ouvrir(nav, m), l = [1, 2, 3, 4, 5, 6].map(n=> pdf(n));
  for(const p of [a, b]){ await p.aller(); await p.donner(l); p.lent = 80; }
  await Promise.all([a.lancer(), b.lancer()]);
  const arret = p=> p.waitForFunction(()=> loLot && !loLot.actif && (loLot.err || loLot.phase === 'fini' || loLot.pause), null, { timeout:40000 }).then(()=> p.evaluate(()=> loLot.err ? 'refus' : loLot.pause ? loLot.pause.cause : loLot.phase));
  const fins = await Promise.all([arret(a), arret(b)]);
  ok(fins.some(x=> x === 'ailleurs' || x === 'refus'), 'l\'un des deux au moins s\'arrête (' + fins.join(', ') + ')');
  const s = await m.dire(), n = s.chapitres.map(c=> c.numero);
  egal([new Set(n).size, new Set(s.objets.map(o=> o[0])).size], [n.length, s.objets.length], 'aucun chapitre et aucune planche en double');
  await a.context().close(); await b.context().close();
}

async function limites(nav, m){
  dire('\n§10 — Les vérifications Backblaze du jour');
  await m.dire({ vide:1 });
  const page = await ouvrir(nav, m);
  egal(await page.evaluate(()=>{ localStorage.removeItem('ms.scans.listes'); return scListes(); }), 0, 'compteur à zéro');
  await page.aller(); await page.donner([1, 2, 3].map(n=> pdf(n))); page.appels = [];
  await page.lancer(); await page.waitForFunction(()=> loLot.faits >= 1);
  page.pannePut = true; await page.pause('panne'); page.pannePut = false; await page.finir();
  const attendu = page.appels.filter(a=> a === 'confirmer' || a === 'reprendre').length;
  ok(page.appels.includes('reprendre'), 'une relance a eu lieu');
  egal(await page.evaluate(()=> scListes()), attendu, 'chaque vérification ET chaque reprise est comptée (' + attendu + ')');
  await page.entrer();
  egal(await page.evaluate(()=> scListes()), attendu, 'le compte survit à un rechargement');
  await page.evaluate(()=>{ localStorage.setItem('ms.scans.listes', JSON.stringify([scJour(), 1986])); });
  await page.aller(); await page.donner([4, 5].map(n=> pdf(n))); page.appels = [];
  await page.lancer(); await page.pause('listes');
  ok(!page.appels.includes('ouvrir') && await page.evaluate(()=> scListes() <= 2000), 'à 1 986, il s\'arrête : la part du contrôle de nuit est réservée');
  ok(/Limite du jour atteinte/.test(await page.texte()), 'et l\'écran l\'explique');
  await page.photo('10-limite-du-jour');
  /* Le lendemain. */
  await page.evaluate(()=>{ localStorage.setItem('ms.scans.listes', JSON.stringify(['2026-01-01', 1986])); loLot.pause.a = Date.now(); });
  await page.finir();
  egal(await enLigne(m), [1, 2, 3, 4, 5], 'le lendemain il reprend seul');

  dire('\n§11 — La place manque');
  await m.dire({ vide:1 });
  await page.entrer(); await page.aller(); await page.donner([1, 2, 3, 4].map(n=> pdf(n)));
  await page.lancer(); await page.waitForFunction(()=> loLot.faits >= 1);
  await m.dire({ plafond:1000 }); await page.pause('plein').catch(()=>{});
  ok(/Plus assez de place/.test(await page.texte()), 'arrêt propre, avec l\'explication');
  await m.dire({ plafond:9500000000 });
  await bouton(page, '#lotcorps', 'Reprendre').click(); await page.finir();
  egal(await enLigne(m), [1, 2, 3, 4], 'la place revenue, « Reprendre » finit le travail');

  await page.context().close();
}
async function fins(nav, m){
  const page = await ouvrir(nav, m);
  dire('\n§12 — Onglet fermé, mêmes fichiers rechoisis');
  await m.dire({ vide:1 });
  await page.entrer(); await page.aller(); await page.donner([1, 2, 3, 4, 5].map(n=> pdf(n)));
  page.lent = 200; await page.lancer(); await page.waitForFunction(()=> loLot.faits >= 2 && loLot.envoi && loLot.envoi.id);
  page.on('dialog', d=> d.accept());
  await page.entrer(); page.lent = 0; await page.waitForTimeout(500);
  await page.aller();
  ok(/interrompu/.test(await page.texte()), 'l\'ajout interrompu est dans la liste');
  await page.donner([1, 2, 3, 4, 5].map(n=> pdf(n)));
  ok(/À ajouter\s*[123] chapitre/.test(await page.texte()), 'ce qui est en ligne est sauté');
  await page.lancer(); await page.finir();
  const s = await m.dire();
  egal([await enLigne(m), s.chapitres.length, s.objets.length], [[1, 2, 3, 4, 5], 5, 10], 'le chapitre coupé est terminé, rien en double');

  dire('\n§13 — Pause, mémoire, envoi à l\'unité');
  await m.dire({ vide:1 }); await page.entrer(); await page.aller(); await page.donner([1, 2, 3, 4, 5, 6, 7].map(n=> pdf(n)));
  page.lent = 600; await page.lancer(); await page.waitForFunction(()=> loLot.faits >= 1);
  const prets = await page.evaluate(async ()=>{ let max = 0; for(let i = 0; i < 25; i++){ max = Math.max(max, loLot.items.filter(x=> x.prep).length); await new Promise(f=> setTimeout(f, 40)); } return max; });
  ok(prets <= 2, 'jamais plus de deux chapitres en mémoire (' + prets + ')');
  await bouton(page, '#lotcorps', 'Pause').click(); await page.pause('moi');
  const la = (await enLigne(m)).length; await page.waitForTimeout(700);
  egal((await enLigne(m)).length, la, 'en pause, rien ne part');
  await page.photo('11-en-pause');
  await page.evaluate(()=> go('mangas', { from:'profile' })); await page.waitForTimeout(500);
  ok(/Ajout en pause/.test(await page.texte('#lotmini')), '« Mes mangas » le rappelle');
  await page.photo('12-mes-mangas');
  await page.locator('.lotmini').click(); await page.waitForTimeout(500);
  await bouton(page, '#lotcorps', 'Reprendre').click(); page.lent = 0; await page.finir();
  egal(await enLigne(m), [1, 2, 3, 4, 5, 6, 7], 'reprise, et tout est là');
  ok(await page.evaluate(()=> !window.pirate), 'aucun nom hostile exécuté');
  egal(page.erreurs, [], 'aucune erreur JavaScript');
  await page.context().close();
}

/* LA RELECTURE DU 29/12 : chaque cas a d'abord échoué sur le code relu. */
async function depart(nav, m, l){ await m.dire({ vide:1, plafond:9500000000 }); const p = await ouvrir(nav, m); await p.aller(); await p.donner(l); return p; }
const serie = (...n)=> n.map(x=> pdf(x));
async function relecture(nav, m){
  dire('\n§14 — Pannes : le lot repart toujours');
  let p = await depart(nav, m, serie(1, 2, 3, 4)), fait = 0;
  p.avant = async (b, r, q)=>{
    if(b.action !== 'ouvrir' || fait++ !== 1) return false;
    await fetch(m.u + '/scans', { method:'POST', headers:{ Authorization:'Bearer oui' }, body:q.postData() });
    await r.fulfill({ status:502, headers:cors, json:{ erreur:'delai' } }); return true;
  };
  await p.lancer(); await p.finir();
  egal([await enLigne(m), (await m.dire()).chapitres.length], [[1, 2, 3, 4], 4], 'réservé, puis réponse 502 : il se reconnaît et continue');
  await p.context().close();

  p = await depart(nav, m, serie(1, 2, 3, 4));
  p.avant = async (b, r)=>{ if(b.action !== 'ouvrir' || b.numero !== 2) return false; await r.abort(); return true; };
  await p.lancer(); await p.finir();
  egal([await enLigne(m), await p.evaluate(()=> loTries(loLot, 'erreur').map(x=> x.n))], [[1, 3, 4], [2]], 'un seul chapitre coupe toujours : lui en erreur, les autres passent');
  await p.context().close();

  p = await depart(nav, m, serie(1, 2, 3, 4, 5, 6)); p.pannePut = true;
  await p.lancer(); await p.waitForFunction(()=> loLot.items.some(x=> x.tours)); p.pannePut = false; await p.finir();
  egal(await enLigne(m), [1, 2, 3, 4, 5, 6], 'Backblaze absent un long moment : tout repart sans un geste');
  await p.context().close();

  p = await depart(nav, m, serie(1, 2, 3, 4, 5, 6, 7, 8)); p.lent = 200;
  await p.lancer(); await p.waitForFunction(()=> loLot.faits >= 1);
  await p.evaluate(()=>{ window.lire = Blob.prototype.arrayBuffer; File.prototype.arrayBuffer = ()=> Promise.reject(new Error('disque')); });
  await p.pause('fichier');
  egal(await p.evaluate(()=> loCompte(loLot, 'erreur')), 0, 'disque débranché : pause, aucun chapitre condamné');
  await p.evaluate(()=>{ delete File.prototype.arrayBuffer; }); p.lent = 0;
  await bouton(p, '#lotcorps', 'Reprendre').click(); await p.finir();
  egal(await enLigne(m), [1, 2, 3, 4, 5, 6, 7, 8], 'rebranché : tout part');
  await p.context().close();
}
async function gestes(nav, m){
  dire('\n§15 — Gestes au mauvais moment');
  let p = await depart(nav, m, [pdf(1), pdf(2, CASSE)]);
  await p.lancer(); await p.finir();
  await p.evaluate(()=>{ envoiScan = { etape:'envoyer', total:1, fait:0, titre:'x', numero:9 }; });
  await bouton(p, '#lotcorps', 'Relancer').click(); await p.waitForTimeout(300);
  egal(await p.evaluate(()=> [loLot.phase, loLot.pause && loLot.pause.cause]), ['marche', 'attend'], 'relancé pendant un envoi à l\'unité : il attend, et le dit');
  await p.evaluate(()=>{ envoiScan = null; loLot.pause.a = Date.now(); }); await p.finir();
  ok(true, 'puis il repart seul');
  await p.context().close();

  p = await depart(nav, m, serie(1, 2, 3, 4, 5)); p.lent = 500;
  await p.evaluate(()=>{ window.veille = 0; Object.defineProperty(navigator, 'wakeLock', { value:{ request:async ()=>{ veille++; return { release:async ()=>{ veille--; }, addEventListener(){} }; } } }); montrerBandeauMaj(); });
  await p.lancer(); await p.waitForFunction(()=> loLot.envoi && loLot.envoi.etape === 'envoyer');
  ok(await p.evaluate(()=> !document.getElementById('majbandeau')), 'un bandeau de mise à jour déjà là s\'efface au lancement');
  p.coupe = true; await p.pause('reseau');
  egal(await p.evaluate(()=> veille), 1, 'réseau coupé : le Mac reste éveillé pendant l\'attente');
  await p.photo('8-connexion-coupee');
  await bouton(p, '#lotcorps', 'Rester en pause').click(); p.coupe = false; await p.waitForTimeout(1200);
  egal(await p.evaluate(()=> [loLot.pause.cause, loLot.actif, veille]), ['moi', false, 0], '« Rester en pause » : il ne repart pas');
  await bouton(p, '#lotcorps', 'Reprendre').click(); await p.waitForFunction(()=> loLot.envoi && loLot.envoi.etape === 'envoyer');
  await bouton(p, '#lotcorps', 'Pause').click(); p.coupe = true; await p.pause('moi'); p.coupe = false; await p.waitForTimeout(1200);
  ok(await p.evaluate(()=> !loLot.actif && loLot.phase === 'marche'), 'pause demandée, puis coupure : la pause tient');
  await p.context().close();

  p = await depart(nav, m, serie(1, 2));
  p.avant = async b=>{ if(b.action === 'etat') await new Promise(f=> setTimeout(f, 700)); return false; };
  await p.lancer(); await p.waitForTimeout(100); await p.evaluate(()=> loPrendreSerie('tv', 78)); await p.finir();
  egal(Array.from(new Set((await m.dire()).chapitres.map(c=> c.fiche_id || c.fiche))).concat(await p.evaluate(()=> loLot.serie.id)), [77, 77], 'la série ne change plus une fois lancé');
  egal(await p.evaluate(()=> [loMemeTitre('Ballon Bleu Kids', 'Ballon Bleu'), loMemeTitre('ballon-bleu', 'Ballon Bleu')]), [false, true], 'un titre qui en contient un autre ne passe pas pour lui');
  await p.context().close();

  p = await depart(nav, m, serie(1)); await p.lancer(); await p.finir();
  await bouton(p, '#lotcorps', 'Nouvel ajout').click(); await p.donner([pdf(2, DOUTE)].concat(serie(3, 4, 5, 6))); p.lent = 1500;
  await p.lancer(); await p.waitForFunction(()=> loLot.envoi && loCompte(loLot, 'verif') === 1);
  await p.evaluate(()=> go('chapitres', { type:'tv', fiche:77, from:'mangas' })); await p.waitForTimeout(500);
  p.evaluate(()=>{ scSupprimerChapitre(scEtatConnu().chapitres.find(c=> c.numero === 1).id); }); await p.waitForTimeout(400);
  await bouton(p, '#sheetin', 'Supprimer').click();
  ok(await p.waitForFunction(()=> !/Chapitre 1\n?Pas commencé/.test(document.getElementById('chpcorps').innerText), null, { timeout:6000 }).then(()=> true, ()=> false), 'supprimer un chapitre pendant un lot met l\'écran à jour');
  await p.evaluate(()=>{ window.max = 0; setInterval(()=>{ max = Math.max(max, loLot.items.filter(x=> x.prep).length); }, 10);
    const x = loLot.items.find(y=> y.n === 2); x.plan = [{ page:1, y0:0, y1:600 }]; x.etat = 'attente'; });
  p.lent = 100; await p.finir();
  egal(await p.evaluate(()=> max), 2, 'un chapitre validé en route ne fait pas une troisième préparation');
  await p.context().close();
}

(async ()=>{
  const nav = await chromium.launch(), base = 8790 + Math.floor(Math.random() * 100) * 10, voulu = process.env.SEUL;
  const file = [relecture, gestes, onglet, fins, limites, parcours, session, coupures, croises].map((f, i)=> ({ f, i })).filter(x=> !voulu || voulu === x.f.name);
  const p0 = await monde(base + 9), p = await JOURNAL.run([], ()=> ouvrir(nav, p0)); await dessiner(p); await p.context().close(); p0.tuer();
  await Promise.all([0, 1, 2, 3].map(async ()=>{
    for(let x = file.shift(); x; x = file.shift()){
      const log = [], m = await monde(base + x.i);
      await JOURNAL.run(log, async ()=>{ try{ await x.f(nav, m); }catch(e){ ok(false, x.f.name + ' interrompu : ' + String(e && e.stack || e).slice(0, 700)); } });
      m.tuer(); console.log(log.join('\n'));
    }
  }));
  await nav.close();
  console.log(soucis ? '\n' + soucis + ' échec(s)' : '\nTout passe.');
  process.exit(soucis ? 1 : 0);
})();
