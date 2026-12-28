/* ---------------------------------------------------------------------------
   SPEC-13 lot A — LA DÉCOUPE, rejouée sur des PDF dessinés par script.

     BASE=http://localhost:8099 node tests/spec13-decoupe.js

   Trois parties : les fichiers (lecteur + règle de coupe), l'état pur de la
   vérification, puis l'écran réel et ses retours. Les profils imitent les vrais
   chapitres mesurés le 28/12 (pages de 840 × 1200, bandes, doubles pages) ;
   ces fichiers-là restent sur la machine d'Adrien.
--------------------------------------------------------------------------- */
const { chromium } = require('playwright');
const { installerFabrique } = require('./fabrique-pdf.js');
const BASE = process.env.BASE || 'http://localhost:8099';

let soucis = 0;
function ok(cond, msg){ console.log((cond ? '   ✓ ' : '   ✗ ') + msg); if(!cond) soucis++; }
function egal(a, b, msg){
  const x = JSON.stringify(a), y = JSON.stringify(b);
  ok(x === y, msg + (x === y ? '' : ' — obtenu ' + x + ', attendu ' + y));
}
const suite = (a, b)=> Array.from({ length:b - a + 1 }, (_, i)=> a + i);

async function ouvrir(nav){
  const page = await nav.newPage({ viewport:{ width:390, height:844 }, hasTouch:true });
  page.erreurs = [];
  page.on('pageerror', e=> page.erreurs.push(e.message));
  await page.goto(BASE + '/index.html', { waitUntil:'networkidle' });
  await page.evaluate(installerFabrique);
  await page.evaluate(()=>{ window.sbFetch = async ()=> []; db.auth = { token:'x', uid:'moi' };
    localStorage.setItem('ms.scans.v1', 'moi'); });
  return page;
}

async function fichiers(nav){
  const page = await ouvrir(nav);
  const passe = f=> page.evaluate('(' + f + ')()');
  let r;

  console.log('\n§1 — Le mélange pages, bandes et doubles pages');
  r = await passe(async ()=> fPasse([
    await fImage([1], 420, 600), await fImage([2], 420, 600), await fImage([3], 845, 600),
    await fImage(fSuite(4, 11), 420, 600, { liens:{ 1:'encre' } }), await fImage([12], 420, 600),
    await fImage(fSuite(13, 15), 420, 600) ]));
  egal(r.rangs, suite(1, 15), 'quinze planches, dans l\'ordre, lues sur les pixels');
  egal([r.H, r.bandes, r.doubles], [600, 2, 1], 'H = 600, deux bandes, une double page gardée entière');
  egal(r.regarder, ['4@1200:encre+continu'], 'une seule coupe à regarder, celle que l\'encre traverse');

  console.log('\n§2 — Le second contrôle : un dessin gris coupé en deux');
  r = await passe(async ()=> fPasse([await fImage([1], 420, 600), await fImage([2, 3, 4], 420, 600, { liens:{ 0:'gris' } })]));
  egal(r.regarder, ['2@600:continu'], 'le ciel gris est signalé, la coupe blanche ne l\'est pas');

  console.log('\n§3 — Une bande qui n\'est pas un multiple de H');
  r = await passe(async ()=> fPasse([await fImage([1], 420, 600), await fImage([2], 420, 600), await fImage([3, 4, 5, 6], 420, 630)]));
  egal(r.rangs, suite(1, 6), 'coupée à sa propre cadence (630), sans rien perdre');
  egal(r.regarder.length, 3, 'et chacune de ces coupes devinées est à regarder');

  console.log('\n§4 — La tolérance ne se cumule pas');
  r = await passe(async ()=> fPasse([await fImage([1], 420, 600), await fImage(fSuite(2, 13), 420, 602)]));
  egal(r.coupes[10], 602 * 11, 'la onzième coupe tombe à 6622, pas à 6600');
  egal(r.regarder, [], 'et rien n\'est signalé');

  console.log('\n§5 — Un webtoon reste entier');
  r = await passe(async ()=> fPasse([await fContinu(420, 5000)]));
  egal([r.n, r.continu, r.alertes], [1, true, ['1:continu']], 'une planche, et l\'écran le dit');

  console.log('\n§6 — Rien que des bandes');
  r = await passe(async ()=> fPasse([await fImage(fSuite(1, 6), 420, 600), await fImage(fSuite(7, 10), 420, 600)]));
  egal(r.rangs, suite(1, 10), 'dix planches retrouvées sans page de référence');

  console.log('\n§7 — Page deux fois plus haute que les autres');
  r = await passe(async ()=> fPasse([await fImage([1], 420, 600), await fImage([2], 420, 600), await fImage([3], 845, 1200)]));
  egal([r.n, r.alertes], [3, ['3:haute']], 'gardée entière, et signalée');

  console.log('\n§8 — Une page illisible ne disparaît jamais en silence');
  r = await passe(async ()=>{
    const a = await fImage([1], 420, 600), b = await fImage([2], 420, 600), c = await fImage([3], 420, 600);
    const coupe = { w:b.w, h:b.h, o:b.o.slice(0, b.o.length >> 1) };
    const l = {};
    l.coupee = await fPasse([a, coupe, c]);
    l.deux = await fPasse([a, { images:[b, c] }, c]);
    l.vide = await fPasse([a, { images:[], contenu:'' }, c]);
    l.format = await fPasse([a, { images:[b], filtre:'/Filter/JPXDecode' }, c]);
    l.compte = await fPasse([a, c], { annonce:3 });
    l.texte = await fPasse([a, { images:[b], texte:'Bonjour' }, c]);
    l.protege = await fPasse([a], { protege:true });
    const o = await fPdf([a, b]);
    const essai = async x=>{ try{ await scAnalyser(x, { sansImages:true }); return 'rien'; }catch(e){ return e.code || 'inconnu'; } };
    l.pas = await essai(new TextEncoder().encode('bonjour'));
    l.tronque = await essai(o.slice(0, 900));
    return l;
  });
  egal([r.coupee.rangs, r.coupee.refus], [[1, 3], ['2:coupee']], 'JPEG incomplet : la page 2 est nommée');
  egal(r.deux.refus, ['2:plusieurs'], 'deux images sur une page : refusée');
  egal(r.vide.refus, ['2:sans-image'], 'page sans image : refusée');
  egal(r.format.refus, ['2:format'], 'image qui n\'est pas un JPEG : refusée');
  egal(r.compte.refus, ['0:compte'], 'un PDF qui annonce plus de pages qu\'il n\'en contient est signalé');
  egal([r.texte.refus, r.texte.alertes], [[], ['2:texte']], 'texte posé par-dessus l\'image : signalé');
  egal(r.protege.erreur, 'protege', 'PDF protégé : refusé tout de suite');
  egal(r.pas, 'pas-pdf', 'un fichier qui n\'est pas un PDF est refusé');
  ok(r.tronque !== 'rien' && r.tronque !== 'inconnu', 'un PDF tronqué donne une erreur nommée (' + r.tronque + ')');

  console.log('\n§9 — L\'ordre vient de l\'arbre des pages, quelle que soit l\'écriture');
  r = await passe(async ()=>{
    const l = []; for(let i = 1; i <= 12; i++) l.push(await fImage([i], 210, 300));
    return { desordre:await fPasse(l, { desordre:true }), moderne:await fPasse(l, { moderne:true }), abime:await fPasse(l, { abime:true }) };
  });
  egal(r.desordre.rangs, suite(1, 12), 'objets écrits à l\'envers');
  egal(r.moderne.rangs, suite(1, 12), 'objets compressés, table en flux');
  egal(r.abime.rangs, suite(1, 12), 'table abîmée : reconstruite');

  console.log('\n§10 — Le JPEG d\'origine ressort octet pour octet');
  r = await passe(async ()=>{
    const a = await fImage([5], 420, 600), lu = await scLirePages(await fPdf([a]));
    const o = lu.pages[0].octets;
    return o.length === a.o.length && o.every((v, i)=> v === a.o[i]);
  });
  ok(r === true, 'aucune recompression');

  console.log('\n§11 — Numéro, titre et tri lus dans le nom');
  r = await passe(()=>({
    n:['Ao Ashi - Chapitre 5.pdf', 'One Piece - Chapitre 1010.pdf', 'Serie Ch. 10.5.pdf', 'Tome 3 - 27.pdf', 'Scan.pdf'].map(scNumero),
    t:scTitre('Ao Ashi - Chapitre 5.pdf'), tri:scTrier(['C - Chapitre 10.pdf', 'C.pdf', 'C - Chapitre 10,5.pdf', 'C - Chapitre 2.pdf']) }));
  egal(r.n, [5, 1010, 10.5, 27, null], 'les numéros, décimale comprise, et rien d\'inventé');
  egal(r.t, 'Ao Ashi', 'le titre');
  egal(r.tri, ['C - Chapitre 2.pdf', 'C - Chapitre 10.pdf', 'C - Chapitre 10,5.pdf', 'C.pdf'], '2 avant 10');

  console.log('\n§12 — Les gestes ne modifient pas l\'état d\'avant');
  r = await passe(()=>{
    const e = { planches:[[0, 10], [10, 20], [20, 30]].map((b, i)=>({ id:'p' + i, page:1, y0:b[0], y1:b[1], w:8, src:'x' })),
      coupes:[{ id:'a', page:1, y:10, vue:false }, { id:'b', page:1, y:20, vue:false }] };
    const avant = JSON.stringify(e), id = x=> x.planches.map(p=> p.y0 + '-' + p.y1).join(' ');
    const rec = scEtatRecolle(e, 'a'), ret = scEtatRetire(e, ['p2']);
    return { rec:id(rec), doutesRec:scDoutes(rec).map(c=> c.id), ret:scDoutes(ret).map(c=> c.id),
      dep:id(scEtatDeplace(e, 'p0', 1)), bord:scEtatDeplace(e, 'p0', -1) === e, vue:scDoutes(scEtatVue(e, 'a')).map(c=> c.id),
      deux:id(scEtatRecolle(rec, 'b')), intact:JSON.stringify(e) === avant };
  });
  egal([r.rec, r.doutesRec], ['0-20 20-30', ['b']], 'recoller fond les deux planches');
  egal(r.deux, '0-30', 'deux recollages de suite rendent la bande entière');
  egal(r.ret, ['a'], 'une coupe dont une planche est retirée ne se pose plus');
  egal([r.dep, r.bord, r.vue], ['10-20 0-10 20-30', true, ['b']], 'déplacer, buter au bord, garder');
  ok(r.intact, 'l\'état de départ n\'a pas bougé : « Annuler » est exact');
  egal(page.erreurs, [], 'aucune erreur JavaScript');
  await page.close();
}

/* Choisir un fichier comme le fait la personne : par le champ, pas par la
   fonction. Le PDF fabriqué dans la page en ressort par ses octets. */
async function choisir(page, nom, fab){
  const o = await page.evaluate('(async()=>Array.from(await (' + fab + ')()))()');
  await page.setInputFiles('#scfic', { name:nom, mimeType:'application/pdf', buffer:Buffer.from(o) });
}
const CHAPITRE = async ()=> fPdf([await fImage([1], 420, 600), await fImage([2], 845, 600),
  await fImage(fSuite(3, 10), 420, 600, { liens:{ 1:'encre', 4:'gris' } }), await fImage([11], 420, 600)]);

async function ecran(nav, mode){
  console.log('\n§13 — L\'écran, retour par ' + (mode === 'fleche' ? 'la flèche ←' : 'le balayage'));
  const page = await ouvrir(nav);
  const pause = ms=> page.waitForTimeout(ms);
  const retour = async ()=>{ await page.evaluate(m=> m === 'fleche' ? goBack() : history.back(), mode); await pause(950); };
  const vue = ()=> page.evaluate(()=> view);
  const n = ()=> page.locator('.scnvig').count();
  const texte = s=> page.locator(s).innerText();

  await page.evaluate(()=>{ go('settings'); }); await pause(500);
  await page.evaluate(()=>{ go('decoupe', { from:'settings' }); }); await pause(500);
  ok(await page.locator('.scnchoix').isVisible(), 'sans fichier : le choix du PDF');
  await choisir(page, 'Essai - Chapitre 7.pdf', CHAPITRE);
  await page.waitForSelector('.scnvig');
  egal(await n(), 11, 'onze planches');
  ok(/4\s*pages dans le PDF/.test(await texte('.scnbilan')) && /11\s*planches/.test(await texte('.scnbilan')), 'le bilan : 4 pages → 11 planches');
  ok(/2 coupes à regarder/.test(await texte('#scncorps')) && /Les 5 autres tombent net/.test(await texte('#scncorps')), '2 à regarder, les 5 autres nettes');
  ok(await page.evaluate(()=> document.documentElement.scrollWidth <= innerWidth), 'rien ne déborde en largeur');
  ok(await page.evaluate(()=> [...document.querySelectorAll('.scnvig img')].every(i=> i.naturalWidth > 0)), 'toutes les vignettes sont là');

  await page.locator('.scncoupe .btn.ghost').first().click();
  /* La vignette se refait depuis la page d'origine : on attend l'image, pas un délai. */
  await page.waitForFunction(()=> [...document.querySelectorAll('.scnvig img')].every(i=> i.naturalWidth > 0), null, { timeout:8000 }).catch(()=>{});
  egal(await n(), 10, 'Recoller : dix planches');
  ok(await page.evaluate(()=> [...document.querySelectorAll('.scnvig img')].every(i=> i.naturalWidth > 0)), 'la planche recollée a retrouvé une vignette');
  await page.locator('.scnactions .btn', { hasText:'Annuler' }).click();
  egal([await n(), await page.locator('.scncoupe').count()], [11, 2], 'Annuler : onze planches, deux coupes');

  await page.locator('.scncoupe .btn:not(.ghost)').first().click();
  await page.locator('.scncoupe .btn:not(.ghost)').first().click();
  ok(/Toutes les coupes sont bonnes/.test(await texte('#scncorps')), '« C\'est bon » deux fois : plus rien à regarder');

  /* Le nœud doit SURVIVRE au geste : une grille reconstruite clignoterait. */
  await page.evaluate(()=>{ document.querySelectorAll('.scnvig')[3].temoin = 1; });
  await page.locator('.scnvig').nth(0).click();
  ok(await page.locator('.scnactions .btn', { hasText:'Plus tôt' }).isDisabled(), 'la première planche ne peut pas remonter');
  const id0 = await page.locator('.scnvig').nth(0).getAttribute('data-pl');
  await page.locator('.scnactions .btn', { hasText:'Plus tard' }).click();
  egal(await page.locator('.scnvig').nth(1).getAttribute('data-pl'), id0, 'Plus tard : elle est deuxième');
  ok(await page.evaluate(()=> document.querySelectorAll('.scnvig')[3].temoin === 1), 'les vignettes n\'ont pas été reconstruites');

  await page.locator('.scnactions .btn', { hasText:'Agrandir' }).click();
  await page.waitForSelector('.scngrand'); await pause(400);
  await retour();
  egal([await vue(), await page.evaluate(()=> document.getElementById('sheet').classList.contains('show') || document.getElementById('sheet').classList.contains('open'))],
    ['decoupe', false], 'le retour ferme la planche agrandie, et reste sur l\'écran');

  await page.locator('.scnvig').nth(5).click();
  await page.locator('.scnactions .btn', { hasText:'Retirer 2 planches' }).click();
  egal(await n(), 9, 'deux planches retirées d\'un coup');

  await retour();
  egal(await vue(), 'settings', 'le retour ramène aux Réglages');
  await page.evaluate(()=>{ go('decoupe', { from:'settings' }); }); await pause(600);
  egal(await n(), 9, 'revenir retrouve les corrections');

  await page.locator('.scnvalider .btn').click(); await pause(400);
  ok(/De quelle série/.test(await texte('#sheetin')) && /Chapitre 7 · 9 planches/.test(await texte('#sheetin')), 'Valider demande la série');
  await retour();
  egal([await vue(), await n()], ['decoupe', 9], 'le retour ferme la question, la découpe est intacte');

  console.log('   — un chapitre incomplet, un nom hostile');
  await choisir(page, '<img src=x onerror=window.pirate=1> Chapitre 3.pdf', async ()=>{
    const a = await fImage([1], 420, 600), b = await fImage([2], 420, 600);
    return fPdf([a, { w:b.w, h:b.h, o:b.o.slice(0, 2000) }, a]);
  });
  await page.waitForSelector('.scnrefus');
  ok(/Page 2 : son image est incomplète/.test(await texte('.scnrefus')), 'la page refusée est nommée');
  ok(await page.locator('.scnvalider .btn').isDisabled(), 'on ne peut pas valider');
  await choisir(page, 'x.pdf', async ()=> new TextEncoder().encode('non'));
  await page.waitForSelector('.banner');
  ok(/n'est pas un PDF/.test(await texte('#scncorps')), 'un faux PDF le dit, et laisse choisir un autre fichier');
  ok(await page.evaluate(()=> !window.pirate), 'le nom du fichier est échappé');
  egal(page.erreurs, [], 'aucune erreur JavaScript');
  await page.close();
}

(async ()=>{
  const nav = await chromium.launch();
  /* Trois pages indépendantes, menées ensemble. */
  const l = await Promise.allSettled([fichiers(nav), ecran(nav, 'fleche'), ecran(nav, 'popstate')]);
  l.forEach(x=>{ if(x.status === 'rejected') ok(false, 'parcours interrompu : ' + String(x.reason).slice(0, 600)); });
  await nav.close();
  console.log(soucis ? '\n' + soucis + ' échec(s)' : '\nTout passe.');
  process.exit(soucis ? 1 : 0);
})();
