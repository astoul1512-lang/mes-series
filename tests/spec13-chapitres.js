/* ---------------------------------------------------------------------------
   SPEC-13 lot B — LE STOCKAGE VU DE L'ÉCRAN.

     BASE=http://localhost:8099 node tests/spec13-chapitres.js

   L'app réelle, l'encodeur réel, la fonction `scans` réelle (tests/faux-scans.ts,
   il faut Deno) : seuls Supabase et Backblaze sont faux. Les planches sont
   dessinées par script. CAPTURES=<dossier> garde une image de chaque écran.
--------------------------------------------------------------------------- */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const { installerFabrique } = require('./fabrique-pdf.js');
const BASE = process.env.BASE || 'http://localhost:8099', CAPTURES = process.env.CAPTURES;
const maison = path.join(os.homedir(), '.deno/bin/deno'), DENO = fs.existsSync(maison) ? maison : 'deno';

let soucis = 0;
function ok(cond, msg){ console.log((cond ? '   ✓ ' : '   ✗ ') + msg); if(!cond) soucis++; }
function egal(a, b, msg){
  const x = JSON.stringify(a), y = JSON.stringify(b);
  ok(x === y, msg + (x === y ? '' : ' — obtenu ' + x + ', attendu ' + y));
}

async function monde(port){
  const p = spawn(DENO, ['run', '-A', path.join(__dirname, 'faux-scans.ts'), String(port)]);
  await new Promise((oui, non)=>{
    let err = '';
    p.stdout.on('data', d=> /pret/.test(d) && oui());
    p.stderr.on('data', d=> err += d); p.on('error', non); p.on('exit', c=> non(new Error('faux serveur arrêté (' + c + ') ' + err.slice(0, 500))));
  });
  const u = 'http://127.0.0.1:' + port;
  return { u, tuer:()=>{ p.removeAllListeners('exit'); p.kill(); }, dire:q=> fetch(u + '/ctl', { method:'POST', body:JSON.stringify(q || {}) }).then(r=> r.json()) };
}

const CHAPITRE = async ()=> fPdf([await fImage([1], 420, 600), await fImage([2], 845, 600),
  await fImage(fSuite(3, 7), 420, 600), await fImage([8], 420, 600)]);
const AUTRE = async ()=> fPdf([await fImage([9], 420, 600), await fImage([5], 845, 600), await fImage(fSuite(13, 17), 420, 600), await fImage([4], 420, 600)]);

async function ouvrir(nav, m, jeton, uid){
  const ctx = await nav.newContext({ viewport:{ width:390, height:844 }, hasTouch:true, deviceScaleFactor:CAPTURES ? 2 : 1, serviceWorkers:'block' });
  const page = await ctx.newPage();
  page.erreurs = []; page.puts = 0; page.scans = 0; page.couper = null; page.perdre = null;
  page.on('pageerror', e=> page.erreurs.push(e.message));
  const cors = { 'access-control-allow-origin':'*', 'access-control-allow-headers':'*', 'access-control-allow-methods':'*' };
  await page.route(/\.supabase\.co\//, async r=>{
    const q = r.request(), url = q.url();
    if(q.method() === 'OPTIONS') return r.fulfill({ status:200, headers:cors });
    if(/rpc\/scans_autorise/.test(url)) return r.fulfill({ headers:cors, json:q.headers().authorization === 'Bearer oui' });
    /* TMDB en panne, et non vide : une réponse vide effacerait le nom des séries. */
    if(/functions\/v1\/tmdb/.test(url)) return r.fulfill({ status:503, headers:cors, json:{} });
    if(/rpc\/scans_noter_lecture/.test(url)){
      const x = await fetch(m.u + '/noter', { method:'POST', headers:{ Authorization:q.headers().authorization }, body:q.postData() });
      return r.fulfill({ status:x.status, headers:cors, json:await x.json() });
    }
    if(!/functions\/v1\/scans/.test(url)) return r.fulfill({ headers:cors, json:[] });
    page.scans++;
    const x = await fetch(m.u + '/scans', { method:'POST', headers:{ Authorization:q.headers().authorization }, body:q.postData() });
    const t = await x.text();
    if(page.perdre && q.postData().indexOf(page.perdre) > 0){ page.perdre = null; return r.abort(); }
    return r.fulfill({ status:x.status, headers:Object.assign({ 'content-type':'application/json' }, cors), body:t });
  });
  await page.route(/backblazeb2\.com\//, async r=>{
    const q = r.request();
    if(q.method() === 'OPTIONS') return r.fulfill({ status:200, headers:cors });
    if(q.method() === 'PUT' && page.couper !== null && page.puts >= page.couper) return r.abort();
    if(q.method() === 'PUT') page.puts++;
    if(page.lent) await new Promise(f=> setTimeout(f, page.lent));
    const x = await fetch(m.u + '/b2?u=' + encodeURIComponent(q.url()), { method:q.method(), headers:{ 'x-type':q.headers()['content-type'] || '' }, body:q.method() === 'PUT' ? q.postDataBuffer() : undefined });
    return r.fulfill({ status:x.status, headers:Object.assign({ 'content-type':'image/webp' }, cors), body:Buffer.from(await x.arrayBuffer()) });
  });
  page.entrer = async ()=>{
    await page.goto(BASE + '/index.html', { waitUntil:'load' });
    await page.waitForFunction(()=> typeof db !== 'undefined' && !document.body.classList.contains('booting'));
    await page.evaluate(installerFabrique);
    await page.evaluate(([jeton, uid])=>{
      localStorage.setItem('ms.dev.v1', '1'); localStorage.setItem('ms.scans.tri', 'debut');
      db.auth = { token:jeton, uid:uid, email:'essai@example.invalid' }; db.proprio = uid;
      db.shows = { 77:{ id:77, name:'Ao Ashi', seasons:[] }, 78:{ id:78, name:'One Piece', seasons:[] }, 79:{ id:79, name:'<img src=x onerror=window.pirate=1>', seasons:[] } };
      go('settings');
    }, [jeton, uid]);
    await page.waitForTimeout(500);
  };
  page.chapitres = async ()=>{ await page.evaluate(()=> go('mangas', { from:'profile' })); await page.waitForSelector('.chpplace'); await page.waitForTimeout(450); };
  page.serie = async (id)=>{ await page.evaluate(id=> go('chapitres', { type:'tv', fiche:id || 77, from:'mangas' }), id); await page.waitForSelector('.chpligne'); await page.waitForTimeout(450); };
  page.menu = async sorte=>{ await page.locator((sorte || '') + ' .mgaplus').first().click(); await page.waitForTimeout(350); };
  page.pdf = async (champ, nom, fab)=>{
    const o = await page.evaluate('(async()=>Array.from(await (' + fab + ')()))()');
    await page.setInputFiles(champ, { name:nom, mimeType:'application/pdf', buffer:Buffer.from(o) });
  };
  page.photo = async nom=>{ if(CAPTURES){ await page.waitForTimeout(450); await page.screenshot({ path:path.join(CAPTURES, nom + '.png') }); } };
  page.lireTexte = s=> page.locator(s).innerText();
  await page.entrer();
  return page;
}
const bouton = (page, dans, texte)=> page.locator(dans + ' button', { hasText:texte }).first();
async function decouper(page, nom, fab){
  if(await page.evaluate(()=> view) !== 'mangas') await page.chapitres();
  await bouton(page, '#chpcorps', 'Ajouter un chapitre').click(); await page.waitForTimeout(450);
  await page.pdf('#scfic', nom, fab || CHAPITRE);
  await page.waitForSelector('.scnvig');
  await page.locator('.scnvalider .btn').click(); await page.waitForSelector('#chpok');
}
const attendre = (page, texte)=> page.waitForFunction(t=> new RegExp(t).test((document.getElementById('chpenvoi') || {}).innerText || ''), texte, { timeout:20000 });

async function autre(nav, m){
  console.log('\n§1 — Un autre compte, outils de développement affichés');
  const page = await ouvrir(nav, m, 'non', '00000000-0000-4000-8000-000000000002');
  await page.evaluate(()=>{ go('profile'); }); await page.waitForTimeout(400);
  await page.evaluate(()=>{ go('settings'); }); await page.waitForTimeout(400);
  /* Pas `body` : il porte aussi les balises <script>, dont le nom du fichier. */
  const t = await page.evaluate(()=> document.getElementById('app').innerHTML);
  ok(/Banc d'essai IA/.test(t) && !/chapitre|manga|découpe/i.test(t), 'ni bouton, ni lien, ni message dans les Réglages');
  await page.screenshot(CAPTURES ? { path:path.join(CAPTURES, '9-autre-compte.png'), fullPage:true } : {});
  for(const v of ['mangas', 'chapitres', 'decoupe', 'lecteur']){
    await page.evaluate(v=> go(v), v); await page.waitForTimeout(400);
    ok(!/chapitre|manga|PDF/i.test(await page.evaluate(()=> document.getElementById('app').innerText)), 'forcer l\'écran « ' + v + ' » montre les Réglages');
  }
  egal(page.scans, 0, 'aucun appel à la fonction');
  /* Le compte inscrit laisse sa place : la porte se referme sans réseau. */
  ok(await page.evaluate(()=>{ localStorage.setItem('ms.scans.v1', 'quelqu-un-d-autre'); return !scansOuverts(); }), 'l\'accès d\'un autre compte sur le même appareil ne sert pas');
  egal(page.erreurs, [], 'aucune erreur JavaScript');
}

async function parcours(nav, m){
  console.log('\n§2 — Ajouter un chapitre, du PDF à la liste');
  const page = await ouvrir(nav, m, 'oui', '00000000-0000-4000-8000-000000000001');
  await page.evaluate(()=> go('profile')); await page.waitForTimeout(400);
  await page.evaluate(()=> go('discover')); await page.waitForTimeout(400);
  await page.evaluate(()=> go('profile')); await page.waitForTimeout(400);
  await page.locator('.mgacces').click(); await page.waitForSelector('.chpplace');
  await decouper(page, 'Ao Ashi - Chapitre 12.pdf');
  ok(/Ao Ashi/.test(await page.lireTexte('.chpserie.on')), 'la bonne série est proposée, déjà choisie');
  await page.photo('1-choix-serie');
  await page.locator('#chpcherche').fill('img');
  ok(await page.locator('.chpserie').count() === 1 && await page.evaluate(()=> !window.pirate), 'la recherche filtre, et un nom hostile est échappé');
  await page.locator('#chpcherche').fill('');
  page.lent = CAPTURES ? 500 : 0;
  await page.locator('#chpok').click();
  if(CAPTURES){ await attendre(page, 'Envoi : [2-6] sur 8'); await page.screenshot({ path:path.join(CAPTURES, '2-envoi.png') }); }
  await attendre(page, '8 planches enregistrées');
  page.lent = 0;
  let s = await m.dire();
  egal([s.chapitres.length, s.chapitres[0].etat, s.chapitres[0].fiche_id, s.chapitres[0].numero, s.objets.length], [1, 'pret', 77, 12, 8], 'huit planches chez Backblaze, chapitre prêt');
  ok(await page.evaluate(async ()=> (await (await caches.open('scans-planches')).keys()).length === 0), 'rien ne reste sur l\'appareil');
  await bouton(page, '#chpenvoi', 'Mes chapitres').click(); await page.waitForTimeout(950);
  egal(await page.evaluate(()=> view), 'chapitres', 'retour à la liste');
  ok(/Chapitre 12/.test(await page.lireTexte('#chpcorps')) && /8 planches/.test(await page.lireTexte('#chpcorps')), 'le chapitre y est');
  await bouton(page, '#chpenvoi', 'Fermer').click();

  console.log('\n§3 — Le même chapitre une seconde fois');
  await decouper(page, 'Ao Ashi - Chapitre 12.pdf');
  await page.locator('#chpok').click(); await attendre(page, 'Envoi arrêté');
  ok(/déjà enregistré/.test(await page.lireTexte('#chpenvoi')), 'refusé, avant de compresser');
  await bouton(page, '#chpenvoi', 'Fermer').click(); await page.waitForTimeout(300);
  egal(await page.locator('.scnvig').count(), 8, 'fermer rend la découpe, intacte');
  await page.evaluate(()=> goBack()); await page.waitForTimeout(950);

  console.log('\n§4 — Envoi coupé, app rechargée, reprise');
  page.puts = 0; page.couper = 3;
  await page.evaluate(()=>{ scan = { phase:'choix' }; });
  await decouper(page, 'Ao Ashi - Chapitre 13.pdf');
  await page.locator('#chpok').click(); await attendre(page, 'Envoi arrêté');
  ok(/connexion est coupée/.test(await page.lireTexte('#chpenvoi')), 'l\'erreur se lit');
  await page.photo('3-envoi-arrete');
  s = await m.dire();
  egal([s.chapitres[1].etat, s.objets.length], ['envoi', 11], 'jamais marqué prêt');
  page.couper = null; page.puts = 0;
  await page.entrer(); await page.serie();
  ok(/Envoi coupé, à reprendre/.test(await page.lireTexte('#chpcorps')), 'la liste le dit');
  await page.photo('4-reprise');
  await page.locator('.chpcoupe .mgaouvre').click();
  await attendre(page, '8 planches enregistrées');
  egal([page.puts, (await m.dire()).chapitres[1].etat], [5, 'pret'], 'seules les cinq manquantes sont reparties');
  await bouton(page, '#chpenvoi', 'Fermer').click();

  console.log('\n§5 — L\'appareil a perdu les images : le même PDF, et lui seul');
  page.couper = 2; page.puts = 0;
  await decouper(page, 'Ao Ashi - Chapitre 14.pdf');
  await page.locator('#chpok').click(); await attendre(page, 'Envoi arrêté');
  page.couper = null; page.puts = 0;
  await page.evaluate(()=> caches.delete('scans-planches'));
  await page.entrer(); await page.serie();
  await page.menu('.chpcoupe');
  await bouton(page, '#sheetin', 'Reprendre').click();
  await attendre(page, 'Rechoisis le même PDF');
  await page.photo('5-rechoisir-pdf');
  await page.pdf('#chpfic', 'autre.pdf', AUTRE); await attendre(page, 'Envoi arrêté');
  ok(/ne donne pas les mêmes planches/.test(await page.lireTexte('#chpenvoi')) && page.puts === 0, 'un autre PDF est refusé, rien n\'est envoyé');
  await bouton(page, '#chpenvoi', 'Reprendre').click(); await attendre(page, 'Rechoisis le même PDF');
  await page.pdf('#chpfic', 'le-bon.pdf', CHAPITRE); await attendre(page, '8 planches enregistrées');
  egal([page.puts, (await m.dire()).chapitres[2].etat], [6, 'pret'], 'le bon PDF refait les six manquantes à l\'octet près');
  await bouton(page, '#chpenvoi', 'Fermer').click();

  console.log('\n§6 — La réponse du serveur se perd en route');
  page.perdre = '"ouvrir"'; page.puts = 0;
  await decouper(page, 'Ao Ashi - Chapitre 15.pdf');
  await page.locator('#chpok').click(); await attendre(page, 'Envoi arrêté');
  await bouton(page, '#chpenvoi', 'Reprendre').click(); await attendre(page, '8 planches enregistrées');
  egal((await m.dire()).chapitres.length, 4, 'l\'envoi se termine, sans chapitre en double');
  await page.serie();
  await page.photo('6-mes-chapitres');

  console.log('\n§7 — Corriger un chapitre enregistré');
  await page.evaluate(()=> scRangerEnvoi()); await page.waitForTimeout(200);
  /* Une découpe en attente : l'app pose la question avant de l'abandonner. */
  await page.evaluate(()=>{ scan = { phase:'pret', titre:'Autre', etat:{ planches:[], coupes:[] } }; });
  await page.menu();
  await bouton(page, '#sheetin', 'Voir et corriger').click(); await page.waitForTimeout(350);
  await bouton(page, '#sheetin', 'Continuer').click(); await page.waitForSelector('.scnvig');
  await page.waitForFunction(()=> [...document.querySelectorAll('.scnvig img')].every(i=> i.naturalWidth > 0), null, { timeout:8000 }).catch(()=>{});
  ok(await page.evaluate(()=> [...document.querySelectorAll('.scnvig img')].every(i=> i.naturalWidth > 0)), 'les planches enregistrées s\'affichent : ce sont de vraies images');
  ok(await page.locator('.scnvalider .btn').isDisabled(), 'rien à enregistrer tant que rien n\'a changé');
  const avant = (await m.dire()).chapitres[0].planches.map(p=> p.c);
  await page.locator('.scnvig').nth(2).click(); await page.locator('.scnvig').nth(3).click();
  await page.photo('7-corriger');
  await bouton(page, '.scnactions', 'Recoller').click();
  egal(await page.locator('.scnvig').count(), 7, 'deux planches recollées');
  await page.locator('.scnvig').nth(0).click(); await bouton(page, '.scnactions', 'Plus tard').click(); await page.locator('.scnvig').nth(1).click();
  await page.locator('.scnvig').nth(6).click(); await bouton(page, '.scnactions', 'Retirer').click();
  await page.locator('.scnvalider .btn').click(); await page.waitForTimeout(350);
  await bouton(page, '#sheetin', 'Enregistrer').click(); await page.waitForTimeout(700);
  s = await m.dire();
  egal([s.chapitres[0].planches.map(p=> avant.indexOf(p.c) + (p.g ? 'g' : '')), s.chapitres[0].nb, s.objets.length],
    [['1', '0', '2', '3g', '4', '5', '6'], 6, 31], 'ordre, recollage et retrait enregistrés');
  await page.evaluate(()=> history.back()); await page.waitForTimeout(950);
  egal(await page.evaluate(()=> view), 'chapitres', 'le balayage ramène à la liste');
  await page.menu();
  await bouton(page, '#sheetin', 'Voir et corriger').click(); await page.waitForSelector('.scnvig'); await page.waitForTimeout(400);
  await page.evaluate(()=> history.back()); await page.waitForTimeout(950);
  egal(await page.evaluate(()=> view), 'chapitres', 'et aussi sans question posée');

  console.log('\n§8 — Supprimer pendant une panne, puis débloquer un écart');
  await m.dire({ panne:{ panneEffacer:true } });
  await page.menu();
  await bouton(page, '#sheetin', 'Supprimer').click(); await page.waitForTimeout(350);
  await bouton(page, '#sheetin', 'Supprimer').click(); await page.waitForTimeout(700);
  ok(/Suppression en attente/.test(await page.lireTexte('#chpcorps')), 'la suppression inachevée se voit');
  await m.dire({ panne:{}, perdu:12000000 });
  await page.evaluate(()=> scReverifier()); await page.waitForSelector('.chpbloc');
  ok(/12 Mo de plus/.test(await page.lireTexte('.chpbloc')) && /1 fichier inconnu/.test(await page.lireTexte('.chpbloc')), 'l\'écart est expliqué');
  await page.waitForTimeout(2600); await page.photo('8-bloque');
  await bouton(page, '.chpbloc', 'Supprimer les fichiers').click(); await page.waitForTimeout(350);
  await bouton(page, '#sheetin', 'Supprimer').click(); await page.waitForTimeout(700);
  s = await m.dire();
  egal([await page.locator('.chpbloc').count(), s.garde.ecart, s.objets.some(o=> /perdu/.test(o[0]))], [0, 0, false], 'débloqué, le fichier inconnu est parti');

  console.log('\n§9 — Plus de place');
  await m.dire({ plafond:1000 });
  await page.evaluate(()=>{ scan = { phase:'choix' }; });
  await decouper(page, 'Ao Ashi - Chapitre 16.pdf');
  await page.locator('#chpok').click(); await attendre(page, 'Envoi arrêté');
  ok(/plus assez de place/.test(await page.lireTexte('#chpenvoi')), 'le refus dit ce qui manque');
  ok(await page.evaluate(()=> document.documentElement.scrollWidth <= innerWidth), 'rien ne déborde en largeur');
  egal(page.erreurs, [], 'aucune erreur JavaScript');
}

/* RELECTURE DU 28/12 — un cas par défaut trouvé par quelqu'un qui n'avait pas écrit
   le code. Chacun était vrai avant sa correction. */
async function relecture(nav, m){
  console.log('\n§11 — Les défauts trouvés à la relecture');
  const page = await ouvrir(nav, m, 'oui', '00000000-0000-4000-8000-000000000001');
  await page.evaluate(()=> localStorage.setItem('ms.scans.v1', db.auth.uid));
  await page.chapitres();
  egal([await page.evaluate(()=> [scMo(0), scMo(20000), scMo(12e6)]), /^0 Mo/.test(await page.lireTexte('.chpplace'))], [['0 Mo', '0,1 Mo', '12 Mo'], true], 'rien de stocké se lit « 0 Mo »');

  page.couper = 3; page.puts = 0;
  await decouper(page, 'Ao Ashi - Chapitre 21.pdf');
  await page.locator('#chpok').click(); await attendre(page, 'Envoi arrêté');
  await page.serie();
  egal(await page.locator('.chpcoupe').count(), 1, 'le chapitre coupé est dans la liste tout de suite');

  /* Cache perdu, puis la carte « rechoisis le PDF » vue depuis l'écran d'ajout. */
  page.couper = null;
  await page.evaluate(()=> caches.delete('scans-planches'));
  await page.chapitres();
  await page.evaluate(()=>{ envoiScan.blobs = {}; scRelancer(); }); await attendre(page, 'Rechoisis le même PDF');
  await bouton(page, '#chpcorps', 'Ajouter un chapitre').click(); await page.waitForTimeout(450);
  const [choix] = await Promise.all([page.waitForEvent('filechooser', { timeout:4000 }).catch(()=> null), bouton(page, '#chpenvoi', 'Choisir le PDF').click()]);
  ok(choix && typeof choix.setFiles === 'function', '« Choisir le PDF » ouvre le sélecteur sur l\'écran d\'ajout aussi');
  await page.evaluate(()=> goBack()); await page.waitForTimeout(700);

  await page.serie(); await page.menu('.chpcoupe');
  await bouton(page, '#sheetin', 'Supprimer').click(); await page.waitForTimeout(350);
  await bouton(page, '#sheetin', 'Supprimer').click(); await page.waitForTimeout(700);
  await page.chapitres();
  await bouton(page, '#chpcorps', 'Ajouter un chapitre').click(); await page.waitForTimeout(450);
  egal(await page.locator('.scnchoix').count(), 1, 'supprimer un envoi coupé rend l\'écran d\'ajout, pas un écran vide');
  await page.evaluate(()=> goBack()); await page.waitForTimeout(700);

  await decouper(page, 'Ao Ashi - Chapitre 21.pdf');
  await page.locator('#chpok').click(); await attendre(page, '8 planches enregistrées');
  ok(true, 'le même numéro se renvoie aussitôt après sa suppression');
  await bouton(page, '#chpenvoi', 'Ajouter un autre').click(); await page.waitForTimeout(300);
  await page.evaluate(()=> goBack()); await page.waitForTimeout(700);

  /* Une découpe refusée, puis un autre envoi repris par-dessus. */
  page.couper = 2; page.puts = 0;
  await decouper(page, 'Ao Ashi - Chapitre 22.pdf');
  await page.locator('#chpok').click(); await attendre(page, 'Envoi arrêté');
  page.couper = null; await page.evaluate(()=> scRangerEnvoi());
  const plafond = (await m.dire()).garde.plafond;
  await m.dire({ plafond:1 });
  await page.evaluate(()=> goBack()); await page.waitForTimeout(700);
  await decouper(page, 'Ao Ashi - Chapitre 23.pdf');
  await page.locator('#chpok').click(); await attendre(page, 'Envoi arrêté');
  await m.dire({ plafond:plafond });
  await page.evaluate(()=> goBack()); await page.waitForTimeout(700);
  await page.serie(); await page.menu('.chpcoupe');
  await bouton(page, '#sheetin', 'Reprendre').click(); await attendre(page, '8 planches enregistrées');
  egal(await page.evaluate(()=> [scan.phase, scan.numero, scan.etat && scan.etat.planches.length]), ['pret', 23, 8], 'la découpe refusée survit à la reprise d\'un autre chapitre');
  await page.menu();
  await bouton(page, '#sheetin', 'Voir et corriger').click(); await page.waitForTimeout(350);
  ok(/découpe n'est pas enregistrée/.test(await page.lireTexte('#sheetin')), 'et l\'app demande avant de l\'abandonner');
  await bouton(page, '#sheetin', 'Continuer').click(); await page.waitForSelector('.scnvig');

  /* Un geste pendant l'enregistrement. */
  await page.locator('.scnvig').nth(0).click(); await bouton(page, '.scnactions', 'Plus tard').click();
  const r = await page.evaluate(async ()=>{ const p = scCorriger(), a = scan.etat; scan.sel = [a.planches[0].id]; scDeplacer(1); const b = scan.etat; await p; return [a === b, scan.passe.length]; });
  egal(r, [true, 0], 'un geste pendant l\'enregistrement est refusé, pas perdu');
  await page.evaluate(()=>{ scan.sel = [scan.etat.planches[0].id]; scDeplacer(1); });
  await page.evaluate(()=> goBack()); await page.waitForTimeout(700);
  await page.locator('header button[aria-label="Ajouter un chapitre"]').click(); await page.waitForTimeout(350);
  ok(/corrections ne sont pas enregistrées/.test(await page.lireTexte('#sheetin')), 'des corrections en attente ne partent pas sans question');
  await bouton(page, '#sheetin', 'Continuer').click(); await page.waitForSelector('.scnchoix');

  /* Avant de compresser, pas après. */
  egal(await page.evaluate(()=> ['12', '10.5', '10.55', '10.555', '100000'].map(v=> SC_NUMERO.test(v))), [true, true, true, false, false], 'un numéro que le serveur refuserait est refusé tout de suite');
  const grand = await page.evaluate(async ()=>{
    const c = scToile(1500, 12000), x = c.getContext('2d'); x.fillStyle = '#888'; x.fillRect(0, 0, 1500, 12000);
    const page = { n:1, w:1500, h:12000, octets:new Uint8Array(await (await new Promise(f=> c.toBlob(f, 'image/jpeg'))).arrayBuffer()) };
    page.jpeg = scLireJpeg(page.octets);
    const o = scOuvrier(), e = await scCompresser(o, page, 0, 12000), m = await scCompresser(o, page, 0, 11900).catch(x=> x.code); o.fermer(); return [e.t, m];
  });
  egal(grand, ['j', 'trop-longue'], 'une image trop grande pour l\'iPhone garde son original, ou le dit');
  await page.evaluate(async ()=>{ await scGarder('parti', 'x', new Blob(['a'])); await chargerChapitres(true); }); await page.waitForTimeout(300);
  egal(await page.evaluate(async ()=> (await (await caches.open('scans-planches')).keys()).length), 0, 'les images d\'un chapitre disparu quittent l\'appareil');
  egal(page.erreurs, [], 'aucune erreur JavaScript');
}

async function bruit(nav, m){
  console.log('\n§10 — Un navigateur qui modifie les pixels, et la mise en veille');
  const page = await ouvrir(nav, m, 'oui', '00000000-0000-4000-8000-000000000001');
  await page.evaluate(()=> localStorage.setItem('ms.scans.v1', db.auth.uid));
  await page.chapitres();
  ok(await page.evaluate(()=> scPixelsFideles()), 'ce navigateur-ci est fidèle');
  /* Le bruit mesuré sur l'iPhone : un écart d'au plus 3, sur la moitié des points. */
  await page.evaluate(()=>{ const g = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function(){ const r = g.apply(this, arguments); for(let i = 0; i < r.data.length; i += 8) r.data[i] ^= 1; return r; }; });
  await bouton(page, '#chpcorps', 'Ajouter un chapitre').click(); await page.waitForTimeout(450);
  await page.pdf('#scfic', 'Ao Ashi - Chapitre 20.pdf', CHAPITRE); await page.waitForSelector('.banner');
  ok(/modifie les images/.test(await page.lireTexte('.banner')) && /navigation normale/.test(await page.lireTexte('.banner')), 'refusé, avec la marche à suivre');
  egal(await page.locator('.scnvig').count(), 0, 'le PDF n\'est même pas lu');
  await page.photo('0-refus-pixels');
  const r = await page.evaluate(async ()=>{
    const vrai = Date.now, t = vrai(); let saut = 0; Date.now = ()=> vrai() + saut;
    const veille = scPatience(new Promise(f=> setTimeout(()=> f('fini'), 1500)), 4000, 'bloquée');
    setTimeout(()=>{ saut = 600000; }, 700);
    const a = await veille.catch(e=> e.code); Date.now = vrai;
    const b = await scPatience(new Promise(()=>{}), 900, 'bloquée').catch(e=> e.code);
    return [a, b];
  });
  egal(r, ['fini', 'delai'], 'dix minutes de veille ne sont pas une panne ; un vrai blocage, si');
  egal(page.erreurs, [], 'aucune erreur JavaScript');
}

(async ()=>{
  const nav = await chromium.launch(), port = 20000 + process.pid % 20000;
  const ms = await Promise.all([monde(port), monde(port + 1), monde(port + 2), monde(port + 3)]);
  const l = await Promise.allSettled([autre(nav, ms[0]), parcours(nav, ms[1]), bruit(nav, ms[2]), relecture(nav, ms[3])]);
  l.forEach(x=>{ if(x.status === 'rejected') ok(false, 'parcours interrompu : ' + String(x.reason).slice(0, 700)); });
  ms.forEach(m=> m.tuer()); await nav.close();
  console.log(soucis ? '\n' + soucis + ' échec(s)' : '\nTout passe.');
  process.exit(soucis ? 1 : 0);
})().catch(e=>{ console.error(e); process.exit(1); });
