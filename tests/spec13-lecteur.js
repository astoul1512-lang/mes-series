/* ---------------------------------------------------------------------------
   SPEC-13 lots C1 et C2 — TROUVER UN CHAPITRE ET LE LIRE.

     BASE=http://localhost:8099 node tests/spec13-lecteur.js

   L'app réelle et la fonction `scans` réelle (tests/faux-scans.ts, il faut Deno).
   Les gestes sont de VRAIS touchers, envoyés par le protocole du navigateur : ils
   passent par `touchstart` (le retour) ET `pointerdown` (les pages) comme sur
   l'iPhone. Appeler `lcAller` aurait sauté la question que ce lot pose : à qui
   appartient le doigt ? Planches dessinées par script. CAPTURES=<dossier> garde
   une image de chaque écran.
--------------------------------------------------------------------------- */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const BASE = process.env.BASE || 'http://localhost:8099', CAPTURES = process.env.CAPTURES;
const maison = path.join(os.homedir(), '.deno/bin/deno'), DENO = fs.existsSync(maison) ? maison : 'deno';
const MOI = '00000000-0000-4000-8000-000000000001', AUTRE_COMPTE = '00000000-0000-4000-8000-000000000002';

async function monde(port){
  const p = spawn(DENO, ['run', '-A', path.join(__dirname, 'faux-scans.ts'), String(port)]);
  await new Promise((oui, non)=>{ p.stdout.on('data', d=> /pret/.test(d) && oui()); p.on('error', non); p.on('exit', c=> non(new Error('faux serveur arrêté ' + c))); });
  const u = 'http://127.0.0.1:' + port;
  return { u, tuer:()=>{ p.removeAllListeners('exit'); p.kill(); }, dire:q=> fetch(u + '/ctl', { method:'POST', body:JSON.stringify(q || {}) }).then(r=> r.json()) };
}
const cors = { 'access-control-allow-origin':'*', 'access-control-allow-headers':'*', 'access-control-allow-methods':'*' };
let PLANCHES = null, PAYSAGE = null;
/* Des planches inventées : des cases, des bulles, un grand numéro. */
async function dessiner(nav){
  const page = await nav.newPage();
  const faire = (n, w, h)=> page.evaluate(([n, w, h])=>{
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    x.fillStyle = '#f6f3ec'; x.fillRect(0, 0, w, h); x.strokeStyle = '#111'; x.lineWidth = 5;
    [[.05,.04,.9,.28],[.05,.35,.43,.3],[.52,.35,.43,.3],[.05,.68,.9,.28]].forEach((r, i)=>{ x.fillStyle = ['#d8dbe3','#c3c9d6','#e6e0d2','#b7bfce'][(i + n) % 4];
      x.fillRect(r[0]*w, r[1]*h, r[2]*w, r[3]*h); x.strokeRect(r[0]*w, r[1]*h, r[2]*w, r[3]*h); });
    x.fillStyle = '#fff'; x.beginPath(); x.ellipse(w*.3, h*.13, w*.18, h*.06, 0, 0, 7); x.fill(); x.stroke();
    x.fillStyle = '#111'; x.font = 'bold ' + Math.round(h*.2) + 'px sans-serif'; x.textAlign = 'center'; x.fillText(n, w/2, h*.9);
    return { w, h, b64:c.toDataURL('image/jpeg', .7).split(',')[1] };
  }, [n, w, h]);
  PLANCHES = []; for(let i = 1; i <= 12; i++) PLANCHES.push(await faire(i, 420, 600));
  PAYSAGE = await faire(3, 840, 600);
  await page.close();
}
const uuid = n=> '00000000-0000-4000-9000-' + String(n).padStart(12, '0');
const chap = (numero, q)=> Object.assign({ id:uuid(numero * 10), type:'tv', fiche:77, numero:numero, planches:PLANCHES.slice(0, 6) }, q);

async function ouvrir(nav, m, jeton, uid, journal, opts){
  const ctx = await nav.newContext(Object.assign({ viewport:{ width:390, height:844 }, hasTouch:true, deviceScaleFactor:CAPTURES ? 2 : 1, serviceWorkers:'block' }, opts));
  const page = await ctx.newPage(), t = { page, erreurs:[], b2:0, scans:[], notes:0, coupe:false, b2coupe:null, lent:0, noterPanne:false, autorise:0 };
  t.ok = (cond, msg)=>{ journal.push((cond ? '   ✓ ' : '   ✗ ') + msg); if(!cond) journal.soucis++; };
  t.egal = (a, b, msg)=>{ const x = JSON.stringify(a), y = JSON.stringify(b); t.ok(x === y, msg + (x === y ? '' : ' — obtenu ' + x + ', attendu ' + y)); };
  page.on('pageerror', e=> t.erreurs.push(e.message));
  await page.route(/\.supabase\.co\//, async r=>{
    const q = r.request(), url = q.url();
    if(t.coupe) return r.abort();
    if(q.method() === 'OPTIONS') return r.fulfill({ status:200, headers:cors });
    if(/rpc\/scans_autorise/.test(url)){ t.autorise++; return r.fulfill({ headers:cors, json:q.headers().authorization === 'Bearer oui' }); }
    if(/functions\/v1\/tmdb/.test(url)) return r.fulfill({ status:503, headers:cors, json:{} });
    const vers = /rpc\/scans_noter_lecture/.test(url) ? '/noter' : /functions\/v1\/scans/.test(url) ? '/scans' : '';
    if(!vers) return r.fulfill({ headers:cors, json:[] });
    if(vers === '/noter') t.notes++; else t.scans.push(JSON.parse(q.postData()));
    /* `avant` peut répondre à la place du serveur, `apres` retarde sa réponse. */
    const autre = t.avant && await t.avant(vers, q);
    if(autre) return r.fulfill(Object.assign({ headers:cors }, autre)).catch(()=>{});
    const x = await fetch(m.u + vers, { method:'POST', headers:{ Authorization:q.headers().authorization }, body:q.postData() }).catch(()=> null);
    if(!x) return r.abort().catch(()=>{});      // parcours fini, son faux serveur est arrêté : un dernier envoi ne fait pas tomber les autres
    const corps = await x.text();
    if(t.apres) await t.apres(vers, q);
    return r.fulfill({ status:x.status, headers:Object.assign({ 'content-type':'application/json' }, cors), body:corps }).catch(()=>{});
  });
  await page.route(/backblazeb2\.com\//, async r=>{
    const q = r.request();
    if(t.coupe || (t.b2coupe !== null && t.b2 >= t.b2coupe)) return r.abort();
    const rang = ++t.b2;
    if(t.lent && rang > 1) await new Promise(f=> setTimeout(f, t.lent));
    const x = await fetch(m.u + '/b2?u=' + encodeURIComponent(q.url())).catch(()=> null);
    if(!x) return r.abort().catch(()=>{});
    return r.fulfill({ status:x.status, headers:Object.assign({ 'content-type':'image/webp' }, cors), body:Buffer.from(await x.arrayBuffer()) }).catch(()=>{});
  });
  t.entrer = async connu=>{
    await page.goto(BASE + '/index.html', { waitUntil:'load' });
    await page.waitForFunction(()=> typeof db !== 'undefined' && !document.body.classList.contains('booting'));
    await page.evaluate(([jeton, uid, connu, chaine])=>{
      if(connu) localStorage.setItem('ms.scans.v1', uid);
      /* L'enchaînement est coupé hors du §14 : il prépare le chapitre suivant, et les
         parcours d'avant comptent les planches téléchargées. */
      if(!chaine) localStorage.setItem('ms.scans.reglages', '{"chaine":false}');
      db.auth = { token:jeton, uid:uid, email:'essai@example.invalid' }; db.proprio = uid;
      const S = (id, name, q)=> Object.assign({ id:id, name:name, seasons:[], genres:[], genre_ids:[], origin:['US'] }, q), A = { genres:['Animation'], genre_ids:[16], origin:['JP'], lang:'ja' };
      db.shows = { 77:S(77, 'Ballon Bleu', A), 78:S(78, 'Cap au Large', A), 79:S(79, '<img src=x onerror=window.pirate=1>', A), 80:S(80, 'Bureau des Pluies') };
      db.movies = { 90:{ id:90, title:'Le Dernier Phare', genres:[], genre_ids:[] }, 91:{ id:91, title:'Autre Film', genres:[], genre_ids:[] } };
      go('profile');
    }, [jeton, uid, connu, t.chaine]);
    await page.waitForTimeout(400);
  };
  t.va = async (v, p)=>{ await page.evaluate(([v, p])=> go(v, p), [v, p]); await page.waitForTimeout(450); };
  t.serie = ()=> t.va('chapitres', { type:'tv', fiche:77, from:'mangas' });
  t.texte = s=> page.locator(s || '#app').first().innerText();
  t.photo = async nom=>{ if(CAPTURES){ await page.waitForTimeout(350); await page.screenshot({ path:path.join(CAPTURES, nom + '.png') }); } };
  t.vue = ()=> page.evaluate(()=> view);
  t.lit = async i=>{ await page.waitForFunction(i=> lc && lc.phase === 'pret' && (i === undefined || lc.i === i) && (lc.i >= lc.pl.length || document.querySelector('[data-i="' + lc.i + '"] img')), i, { timeout:8000 }); await page.waitForTimeout(330); };
  t.ou = ()=> page.evaluate(()=> [lc.id, lc.i, +lc.z.toFixed(1)]);
  t.plein = ()=> page.waitForFunction(()=> lc && lcComplet(lc.id), null, { timeout:8000 });
  const cdp = await ctx.newCDPSession(page);
  const envoyer = (type, pts)=> cdp.send('Input.dispatchTouchEvent', { type, touchPoints:pts.map(([x, y], id)=> ({ x, y, id })) });
  t.brut = envoyer;
  /* Un ou plusieurs doigts, d'un point à un autre. */
  t.doigts = async (de, a, ms)=>{
    await envoyer('touchStart', de);
    for(let k = 1; k <= 8; k++){ await envoyer('touchMove', de.map((d, i)=> [d[0] + (a[i][0] - d[0]) * k / 8, d[1] + (a[i][1] - d[1]) * k / 8])); await page.waitForTimeout((ms || 160) / 8); }
    await envoyer('touchEnd', []); await page.waitForTimeout(420);
  };
  t.glisse = (x, y, x2, y2, ms)=> t.doigts([[x, y]], [[x2, y2]], ms);
  t.tape = async (x, y, attendre)=>{ await envoyer('touchStart', [[x, y]]); await envoyer('touchEnd', []); await page.waitForTimeout(attendre === undefined ? 420 : attendre); };
  t.bouton = (dans, texte)=> page.locator(dans + ' button', { hasText:texte }).first();
  t.fin = ()=> t.egal(t.erreurs, [], 'aucune erreur JavaScript');
  return t;
}

/* ------------------------------------------------------------------------ */
async function autre(nav, m, j){
  j.push('\n§1 — Un autre compte ne voit rien');
  await m.dire({ chapitres:[chap(1), chap(2, { type:'movie', fiche:90 })] });
  const t = await ouvrir(nav, m, 'non', AUTRE_COMPTE, j); await t.entrer(); const { page } = t;
  for(const [v, p] of [['profile'], ['settings'], ['show', { id:77 }], ['movie', { id:90 }], ['profile']]){
    await t.va(v, p);
    /* Le nom de l'app contient « Séries », jamais « manga ». */
    t.ok(!/manga|chapitre|mga|lct/i.test(await page.evaluate(()=> document.getElementById('app').innerHTML)), 'rien sur « ' + v + ' », pas même une balise vide');
  }
  t.egal([t.autorise, t.scans.length], [1, 0], 'une seule question au serveur pour tous ces écrans, aucun appel à la fonction');
  await page.reload(); await t.entrer(); await t.va('profile');
  t.egal(t.autorise, 1, 'et pas une de plus à l\'ouverture suivante : « non » se retient');
  t.fin();
}

async function trouver(nav, m, j){
  j.push('\n§2 — Le bouton, « Mes mangas », la fiche');
  const lu = (p, q)=> Object.assign({ planche:p, cle:null, maj:1000, lu:false, lu_maj:0 }, q);
  await m.dire({ chapitres:[chap(1, { lecture:lu(5, { lu:true, lu_maj:1100 }) }), chap(2, { lecture:lu(2, { maj:5000 }) }), chap(3), chap(5),
    chap(7, { fiche:78, id:uuid(701) }), chap(1, { type:'movie', fiche:90, id:uuid(901) }), chap(4, { fiche:79, id:uuid(791), lecture:lu(5, { lu:true, lu_maj:900 }) })] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t;
  await t.entrer(); await page.waitForTimeout(300);
  await t.va('discover'); await t.va('profile'); await page.waitForTimeout(400); await t.va('discover');
  /* Le bouton est là dès le premier rendu, avant toute réponse. */
  t.coupe = true;
  const r = await page.evaluate(()=>{ go('profile'); const b = document.querySelector('.mgacces'); return b && [b.innerText.replace(/\s+/g, ' ').trim(), b.getBoundingClientRect().top]; });
  t.ok(r && /Mes mangas Ballon Bleu · chapitre 2/.test(r[0]), 'le bouton est là au premier rendu, sans réseau : ' + (r && r[0]));
  t.coupe = false; await page.evaluate(()=> chargerChapitres(true)); await page.waitForTimeout(500);
  t.egal(await page.evaluate(()=> document.querySelector('.mgacces').getBoundingClientRect().top), r && r[1], 'il ne bouge pas quand la réponse arrive');
  await t.photo('01-profil');
  await t.va('settings'); t.ok(!/Mes chapitres/.test(await t.texte()), '« Mes chapitres » a quitté les Réglages');
  await t.va('profile'); await page.locator('.mgacces').click(); await page.waitForTimeout(500);
  const x = (await t.texte('#chpcorps')).replace(/\s+/g, ' ');
  t.ok(/Ballon Bleu 4 chapitres · 1 lu Ch\. 2 · planche 3\/6/.test(x), 'une ligne par série, avec la planche exacte');
  t.ok(/Tu es à jour/.test(x) && /Le Dernier Phare/.test(x) && /pas commencé/.test(x), 'à jour, film, pas commencé : chacun son mot');
  t.ok(await page.evaluate(()=> !window.pirate), 'un nom hostile est échappé');
  t.ok(await page.evaluate(()=> document.documentElement.scrollWidth <= innerWidth), 'rien ne déborde en largeur');
  await t.photo('02-mes-mangas');
  await page.locator('.mgacarte .mgaouvre').first().click(); await page.waitForTimeout(500);
  t.ok(/Il te manque le chapitre 4/.test(await t.texte('#chpcorps')), 'le trou entre 3 et 5 se voit dans la liste');
  t.egal((await page.locator('.chpligne b').allInnerTexts()).map(s=> s.replace(/\D/g, '')), ['5', '3', '2', '1'], 'les plus récents d\'abord');
  await t.photo('03-chapitres');
  await t.bouton('.mgatri', 'Plus récents').click();
  t.egal((await page.locator('.chpligne b').allInnerTexts()).map(s=> s.replace(/\D/g, '')), ['1', '2', '3', '5'], 'ou depuis le début');

  await t.va('show', { id:77 });
  t.ok(/Chapitre 2/.test(await t.texte('.mgafiche')) && /Planche 3 sur 6/.test(await t.texte('.mgafiche')), 'fiche d\'un animé : où j\'en suis');
  await page.locator('.mgafiche').scrollIntoViewIfNeeded(); await t.photo('04-fiche');
  await m.dire({ chapitres:[chap(9, { fiche:80, id:uuid(801) })] });
  await t.va('show', { id:80 }); t.egal(await page.locator('.mgafiche').count(), 0, 'une série qui n\'est pas un animé, sans chapitre : rien');
  await page.evaluate(()=> chargerChapitres(true)); await t.va('profile'); await t.va('show', { id:80 });
  t.egal(await page.locator('.mgafiche').count(), 1, 'dès qu\'elle a un chapitre : le bloc');
  await t.va('movie', { id:90 }); t.egal(await page.locator('.mgafiche').count(), 1, 'un film qui a un chapitre : le bloc');
  await t.va('movie', { id:91 }); t.egal(await page.locator('.mgafiche').count(), 0, 'un film qui n\'en a pas : rien');
  await page.evaluate(()=>{ mesChapitres.etat.chapitres = mesChapitres.etat.chapitres.filter(c=> c.fiche !== 78); });
  await t.va('show', { id:78 }); t.ok(/Lis-le ici aussi/.test(await t.texte('.mgafiche')), 'un animé sans chapitre : proposer d\'en ajouter un');
  await page.locator('.mgafiche').scrollIntoViewIfNeeded(); await t.photo('05-fiche-vide');
  t.fin();
}

async function gestes(nav, m, j){
  j.push('\n§3 — Lire : la première planche, les gestes, le zoom');
  await m.dire({ chapitres:[chap(1, { planches:PLANCHES }), chap(2)] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; await t.entrer(true); await t.serie();
  t.lent = 900;
  await page.locator('.chpligne .mgaouvre').last().click(); await t.lit(0);
  t.egal(await page.evaluate(()=> Object.values(lc.img).filter(x=> x.e === 'local').length), 1, 'la première planche s\'affiche alors qu\'elle est seule arrivée');
  await t.photo('06-lecteur');
  t.lent = 0; await t.plein();
  await t.tape(350, 420); t.egal((await t.ou())[1], 1, 'toucher à droite : planche suivante');
  await t.tape(40, 420); t.egal((await t.ou())[1], 0, 'toucher à gauche : planche précédente');
  await t.glisse(300, 420, 120, 425); t.egal((await t.ou())[1], 1, 'glisser vers la gauche : la suivante, qui était à droite');
  await t.glisse(120, 420, 300, 425); t.egal([(await t.ou())[1], await t.vue()], [0, 'lecteur'], 'glisser vers la droite, parti du milieu : la précédente');
  await t.glisse(35, 420, 260, 425); t.egal([(await t.ou())[1], await t.vue()], [0, 'lecteur'], 'à la première planche, glisser vers la droite ne quitte pas');
  await t.glisse(200, 420, 175, 425, 400); t.egal((await t.ou())[1], 0, 'un petit mouvement lent ne tourne pas');
  await t.glisse(200, 300, 215, 600); t.egal((await t.ou())[1], 0, 'un mouvement vertical non plus');
  await t.tape(350, 420, 60); await t.tape(350, 420); t.egal((await t.ou())[1], 2, 'deux touchers rapides à droite : deux planches, pas un zoom');
  await t.tape(195, 420); t.ok(await page.evaluate(()=> document.getElementById('lctecran').classList.contains('lctnu')), 'toucher le centre cache les barres'); await t.photo('07-plein-ecran');
  await t.tape(195, 420, 80); await t.tape(195, 420); t.egal((await t.ou()).slice(1), [2, 2.2], 'deux touchers au centre : zoom');
  t.ok(await page.evaluate(()=> document.getElementById('lctecran').classList.contains('lctnu')), 'sans faire clignoter les barres');
  await t.photo('08-zoom');
  const av = await page.evaluate(()=> lc.x); await t.glisse(300, 420, 200, 425);
  t.ok(await page.evaluate(()=> lc.x) < av && (await t.ou())[1] === 2, 'zoomé, le doigt déplace la planche et ne tourne pas');
  await t.glisse(10, 420, 300, 425); t.egal([await t.vue(), (await t.ou())[1]], ['lecteur', 2], 'zoomé, même parti du bord, il ne quitte pas');
  await t.glisse(380, 420, 10, 425); await t.glisse(380, 420, 10, 425);
  t.ok(await page.evaluate(()=>{ const i = document.querySelector('[data-i="2"] .lctimg').getBoundingClientRect(); return i.right >= innerWidth - 1; }), 'la planche ne quitte jamais les bords');
  await t.tape(195, 420, 80); await t.tape(195, 420); t.egal((await t.ou())[2], 1, 'deux touchers : retour à la taille normale');
  await t.doigts([[170, 420], [220, 420]], [[90, 420], [300, 420]]); t.ok((await t.ou())[2] > 2.5 && (await t.ou())[1] === 2, 'écarter deux doigts agrandit, sans tourner');
  await t.doigts([[60, 420], [330, 420]], [[180, 420], [210, 420]]); t.egal((await t.ou())[2], 1, 'les resserrer rend la taille normale');
  await t.doigts([[200, 420], [300, 420]], [[40, 420], [140, 420]]); t.egal((await t.ou())[1], 2, 'deux doigts qui glissent ensemble ne tournent pas');
  await page.evaluate(()=> render()); await page.waitForTimeout(150); t.egal((await t.ou())[1], 2, 'une synchronisation ne remet pas le lecteur à zéro');
  t.ok(await page.locator('.lctpage').count() <= 3, 'jamais plus de trois planches dans la page');
  await t.tape(195, 420); await page.locator('#lctcurseur').evaluate(e=>{ e.value = 9; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); });
  await t.lit(8); t.ok(/9 sur 12/.test(await t.texte('#lctbas')), 'la barre saute à la planche 9');
  t.ok(await page.evaluate(()=> Object.values(lc.img).filter(x=> x.url).length) <= 5, 'les images lointaines rendent leur mémoire');
  await t.glisse(10, 420, 300, 425); await page.waitForTimeout(700);
  t.egal(await t.vue(), 'chapitres', 'glisser depuis le bord gauche : retour à la liste');
  t.ok(/Planche 9 sur 12/.test(await t.texte('#chpcorps')), 'la liste dit la planche 9');
  t.egal(await page.locator('.mgavig img').count(), 1, 'le chapitre lu a sa vignette');
  t.fin();
}

async function fins(nav, m, j){
  j.push('\n§4 — Fin de chapitre, chapitre manquant, relire');
  await m.dire({ chapitres:[chap(2, { planches:[PLANCHES[0], PLANCHES[1], PAYSAGE] }), chap(3), chap(5)] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; await t.entrer(true); await t.serie();
  const droite = async n=>{ for(let i = 0; i < n; i++) await t.tape(350, 700); };
  await page.locator('.chpligne .mgaouvre').last().click(); await t.lit(0); await t.plein();
  t.ok(!await page.locator('#lcttourner').isVisible(), 'pas de « Tourner » sur une planche en hauteur');
  await droite(2); await t.lit(2);
  await page.locator('#lcttourner').click(); await page.waitForTimeout(300);
  t.ok(await page.evaluate(()=>{ const r = document.querySelector('[data-i="2"] .lctimg').getBoundingClientRect(); return r.height > r.width && r.height > 500 && r.left >= -1 && r.right <= innerWidth + 1; }), 'une double page se tourne et remplit l\'écran');
  await t.photo('09-tournee');
  t.ok(await page.evaluate(id=> mgLecture(scChapitre(id)).lu, uuid(20)), 'la dernière planche affichée marque le chapitre « lu »');
  await t.glisse(195, 600, 200, 300); t.egal((await t.ou())[1], 3, 'tournée, glisser vers son début avance : écran de fin');
  t.ok(/Chapitre 2 terminé/.test(await t.texte('.lctfin')) && /Chapitre suivant/.test(await t.texte('.lctfin')) && /Mes chapitres/.test(await t.texte('.lctfin')), 'écran de fin : « Chapitre suivant » et « Mes chapitres »');
  await t.photo('10-fin');
  await t.bouton('.lctfin', 'Chapitre suivant').click(); await t.lit(0); t.egal((await t.ou())[0], uuid(30), 'le 3 s\'ouvre');
  await droite(6); await page.waitForTimeout(200);
  t.ok(/Il te manque le chapitre 4/.test(await t.texte('.lctfin')) && !/Chapitre suivant/.test(await t.texte('.lctfin')), 'le 4 manque : c\'est dit AVANT d\'ouvrir le 5');
  await t.photo('11-manque');
  await t.bouton('.lctfin', 'Lire quand même').click(); await t.lit(0); t.egal((await t.ou())[0], uuid(50), 'puis le 5 s\'ouvre');
  await droite(6); await page.waitForTimeout(200); t.ok(/Tu es à jour/.test(await t.texte('.lctfin')) && /Ajouter un chapitre/.test(await t.texte('.lctfin')), 'plus rien après : « Tu es à jour »');
  await t.photo('12-a-jour');
  await t.bouton('.lctfin', 'Mes chapitres').click(); await page.waitForTimeout(900);
  t.egal([await t.vue(), await page.evaluate(()=> cibleRetour())], ['chapitres', 'profile'], '« Mes chapitres » rend la liste, et le retour ne rouvre pas les chapitres lus : l\'écran d\'avant est le profil');
  await page.evaluate(()=> mgReprendre('tv', 77)); await page.waitForTimeout(1200);
  t.ok(/Tu es à jour/.test(await t.texte('#sheetin')) && /Ajouter/.test(await t.texte('#sheetin')), '« Reprendre » quand tout est lu : à jour, et ajouter');
  await page.evaluate(()=> closeSheet()); await page.waitForTimeout(500);

  await page.locator('.chpligne .mgaouvre').last().click(); await t.lit(0); t.egal((await t.ou())[1], 0, 'relire un chapitre lu : première planche');
  await droite(1); await page.evaluate(()=> mgEnvoyer()); await page.waitForTimeout(300); await page.evaluate(()=> goBack()); await page.waitForTimeout(900);
  t.egal((await m.dire()).chapitres.map(c=> !!(c.lecture && c.lecture.lu)), [true, true, true], 'et il reste « lu », en base aussi');
  await page.locator('.mgaplus').first().click(); await page.waitForTimeout(350); await t.photo('13-menu');
  await t.bouton('#sheetin', 'Marquer comme non lu').click(); await page.waitForTimeout(500);
  t.egal((await m.dire()).chapitres[2].lecture.lu, false, 'marqué non lu à la main : la base le retient');
  await page.evaluate(()=> mgReprendre('tv', 77)); await page.waitForTimeout(1300);
  t.ok(/Il te manque le chapitre 4/.test(await t.texte('#sheetin')), '« Reprendre » saute le 4 : il prévient d\'abord');
  await t.photo('14-reprendre-manque');
  t.fin();
}

async function reprise(nav, m, j){
  j.push('\n§5 — Reprendre : ici, ailleurs, hors connexion');
  await m.dire({ chapitres:[chap(1), chap(2)] });
  const t = await ouvrir(nav, m, 'oui', MOI, j), u = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t;
  await t.entrer(true); await t.serie();
  await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await t.plein();
  await t.tape(350, 420); await t.tape(350, 420); await t.tape(350, 420);
  await page.evaluate(()=> goBack()); await page.waitForTimeout(900);
  t.egal((await m.dire()).chapitres[0].lecture.planche, 3, 'quitter la lecture envoie la planche');
  await u.entrer(true); await u.va('mangas', { from:'profile' }); await u.page.waitForSelector('.mgalire');
  await u.page.locator('.mgalire').first().click(); await u.lit(3); t.egal((await u.ou()).slice(0, 2), [uuid(10), 3], 'un autre appareil reprend à la planche exacte');
  const vus = t.b2, demandes = t.scans.filter(x=> x.action === 'lire').length;
  await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(3);
  t.egal([t.b2, t.scans.filter(x=> x.action === 'lire').length], [vus, demandes], 'rouvrir un chapitre présent ici ne télécharge et ne compte rien');
  /* L'autre appareil avance pendant que celui-ci est ouvert. */
  await u.tape(350, 420); await u.page.evaluate(()=> mgEnvoyer()); await u.page.waitForTimeout(300);
  await page.evaluate(()=> chargerChapitres(true)); await page.waitForTimeout(400);
  t.egal((await t.ou())[1], 3, 'lu ailleurs : la planche ne bouge pas sous le doigt');
  t.ok(/Aller à la planche 5/.test(await t.texte('#lctailleurs')), 'mais l\'app propose d\'y aller'); await t.photo('15-ailleurs');
  await t.bouton('#lctailleurs', 'Aller').click(); await t.lit(4);

  /* Hors connexion : lu ici, plus tard que l'autre appareil. */
  t.coupe = true; await page.evaluate(()=> render()); await t.tape(350, 420); await page.evaluate(()=> mgEnvoyer()); await page.waitForTimeout(400);
  await page.reload(); await t.entrer(true); await t.serie();
  await page.evaluate(id=> lcOuvrir(id), uuid(10)); await page.waitForTimeout(800);
  t.egal((await t.ou()).slice(0, 2), [uuid(10), 0], 'sans réseau, app relancée : le chapitre présent s\'ouvre (fini, donc au début)');
  t.ok(await page.evaluate(id=> mgLecture(scChapitre(id)).lu, uuid(10)), 'la lecture faite hors connexion n\'est pas perdue');
  await page.evaluate(()=> goBack()); await page.waitForTimeout(800);
  await page.evaluate(id=> lcOuvrir(id), uuid(20)); await page.waitForTimeout(700);
  t.ok(/ne s'ouvre pas/.test(await t.texte('#lctbande')) && /Ballon Bleu · 1/.test(await t.texte('#lctbande')), 'un chapitre absent le dit, et propose ceux qui sont là'); await t.photo('16-hors-ligne');
  t.coupe = false; await page.evaluate(()=> mgEnvoyer()); await page.waitForTimeout(500);
  t.egal((await m.dire()).chapitres[0].lecture.lu, true, 'le réseau revenu, la lecture part');
  await t.bouton('#lctbande', 'Réessayer').click(); await t.lit(0); t.ok(true, '« Réessayer » ouvre le chapitre');

  /* Une coupure au milieu du chapitre. */
  await page.evaluate(()=> goBack()); await page.waitForTimeout(800);
  await page.evaluate(async ()=>{ for(const id of Object.keys(lcIndex())) await lcJeterChapitre(id); });
  t.b2 = 0; t.b2coupe = 3; await page.evaluate(id=> lcOuvrir(id), uuid(20)); await t.lit(0); await page.waitForTimeout(500);
  for(let i = 0; i < 4; i++) await t.tape(350, 420);
  t.ok(/non chargée/.test(await page.locator('[data-i="4"]').innerText()), 'une planche jamais arrivée le dit, avec « Réessayer »'); await t.photo('17-non-chargee');
  t.b2coupe = null; await page.locator('[data-i="4"] button').click(); await t.lit(4); await t.plein();
  t.egal(t.b2, 6, 'seules les planches manquantes sont redemandées');
  /* iOS efface le cache sans prévenir. */
  await page.evaluate(()=> goBack()); await page.waitForTimeout(800);
  await page.evaluate(()=> caches.delete('scans-lecture')); t.b2 = 0;
  await page.evaluate(id=> lcOuvrir(id), uuid(20)); await t.lit(4); await t.plein(); t.egal(t.b2, 6, 'planches effacées par l\'iPhone : reprises, à la bonne planche');
  t.fin(); t.egal(u.erreurs, [], 'aucune erreur sur l\'autre appareil');
}

async function limites(nav, m, j){
  j.push('\n§6 — Limite du jour, place sur l\'appareil, accès retiré');
  await m.dire({ chapitres:[chap(1), chap(2), chap(3)] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; await t.entrer(true); await t.serie();
  await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await t.plein(); await page.evaluate(()=> goBack()); await page.waitForTimeout(900);
  await m.dire({ jour:2300 });
  await page.evaluate(id=> lcOuvrir(id), uuid(20)); await page.waitForTimeout(700);
  t.ok(/Limite du jour atteinte/.test(await t.texte('#lctbande')) && /après \d+ h/.test(await t.texte('#lctbande')) && !await page.locator('#lctbande img').count(), 'limite du jour : dite tout de suite, aucune planche vide');
  await t.photo('18-limite');
  await t.bouton('#lctbande', 'Ballon Bleu').click(); await t.lit(0); t.egal((await t.ou())[0], uuid(10), 'un chapitre déjà sur l\'appareil s\'ouvre quand même');
  await m.dire({ jour:0 }); await page.evaluate(()=> goBack()); await page.waitForTimeout(900);

  /* 300 Mo : le plus anciennement ouvert part. */
  await page.evaluate(id=>{ lcIndex()[id].octets = 299.99e6; }, uuid(10));
  await page.evaluate(id=> lcOuvrir(id), uuid(20)); await t.lit(0); await t.plein(); await page.waitForTimeout(300);
  t.egal(await page.evaluate(([a, b])=> [lcComplet(a), lcComplet(b)], [uuid(10), uuid(20)]), [false, true], 'au-delà de 300 Mo, le plus ancien laisse sa place');
  t.ok(await page.evaluate(async id=> !(await (await caches.open('scans-lecture')).keys()).some(r=> r.url.indexOf(id) > 0), uuid(10)), 'ses images quittent vraiment l\'appareil');

  const etat = ()=> page.evaluate(async ()=> [scansOuverts(), await caches.has('scans-lecture'), Object.keys(localStorage).filter(k=> /ms\.scans/.test(k) && !/vu|tri/.test(k)), document.body.innerText.includes('Mes mangas')]);
  t.coupe = true; await page.evaluate(()=>{ mesChapitres.quand = 0; return chargerChapitres(true); }); await page.waitForTimeout(300);
  t.egal((await etat())[0], true, 'une coupure réseau n\'est pas un refus'); t.coupe = false;
  await m.dire({ panne:{ panneB2:true } }); await page.evaluate(()=> chargerChapitres(true)); t.egal((await etat())[0], true, 'une panne de Backblaze non plus'); await m.dire({ panne:{} });
  await m.dire({ retirer:true }); await page.evaluate(()=> chargerChapitres(true)); await page.waitForTimeout(600);
  t.egal([await t.vue()].concat(await etat()), ['profile', false, false, [], false], 'accès retiré : bouton parti, planches effacées, lecteur fermé');
  t.fin();
}

async function sortie(nav, m, j){
  j.push('\n§7 — Se déconnecter efface tout d\'ici');
  await m.dire({ chapitres:[chap(1)] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; await t.entrer(true); await t.serie();
  /* La déconnexion part pendant qu'un chapitre arrive encore. */
  t.lent = 700; await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await t.tape(350, 420);
  await page.evaluate(()=> sbSignOut()); await page.waitForTimeout(1800);
  t.egal(await page.evaluate(async ()=> [await caches.has('scans-lecture') && (await (await caches.open('scans-lecture')).keys()).length, Object.keys(localStorage).filter(k=> /ms\.scans/.test(k) && !/tri/.test(k))]), [false, []], 'ni planche, ni trace, même avec un chapitre en route');
  t.fin();
}

/* RELECTURE DU 28/12 — un cas par défaut trouvé par quelqu'un qui n'avait pas écrit
   le code. Tous étaient rouges avant leur correction. */
const pause = ms=> new Promise(f=> setTimeout(f, ms));
const pose = page=> page.evaluate(()=> [!!document.querySelector('.souscran'), /[1-9]/.test(document.getElementById('app').style.transform.replace('3d', ''))]);
async function releves(nav, m, j){
  j.push('\n§8 — Relecture : gestes, curseur, retour');
  await m.dire({ chapitres:[chap(1, { planches:PLANCHES }), chap(3), chap(5)] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; await t.entrer(true); await t.serie();
  /* La réponse arrive pendant que le doigt revient en arrière. */
  t.apres = async (v, q)=>{ if(/"lire"/.test(q.postData())) await pause(1300); };
  await page.evaluate(id=> lcOuvrir(id), uuid(30)); await pause(700);
  await t.brut('touchStart', [[10, 420]]); for(let x = 20; x <= 120; x += 20){ await t.brut('touchMove', [[x, 420]]); await pause(20); }
  await page.waitForFunction(()=> lc.phase === 'pret'); await pause(250);
  for(let x = 140; x <= 320; x += 20){ await t.brut('touchMove', [[x, 420]]); await pause(10); } await t.brut('touchEnd', []); await pause(1100);
  t.egal(await pose(page), [false, false], 'revenir pendant « Ouverture… » ne laisse pas l\'écran à moitié glissé'); t.apres = null;
  await t.va('profile'); await t.serie(); await page.evaluate(id=> lcOuvrir(id), uuid(30)); await t.lit(0); await t.plein();
  await t.brut('touchStart', [[20, 420]]); for(const x of [28, 34, 40]){ await t.brut('touchMove', [[x, 420]]); await pause(20); }
  await t.brut('touchStart', [[40, 420], [200, 420]]); for(let k = 1; k <= 5; k++){ await t.brut('touchMove', [[40 - k * 4, 420], [200 + k * 20, 420]]); await pause(20); } await t.brut('touchEnd', []); await pause(900);
  t.egal([await pose(page), await t.vue()], [[false, false], 'lecteur'], 'un second doigt pendant le retour l\'annule proprement');
  /* Le trou annoncé DANS le lecteur, puis le retour. */
  await page.evaluate(()=>{ lcAller(0); lc.barres = true; lcBarres(); });
  await page.locator('[aria-label="Chapitre suivant"]').click(); await pause(400);
  t.ok(/Il te manque le chapitre 4/.test(await t.texte('#sheetin')), 'le bouton « chapitre suivant » annonce aussi le trou');
  await t.bouton('#sheetin', 'Lire le chapitre').click(); await page.waitForFunction(id=> lc && lc.id === id, uuid(50)); await t.lit(0);
  await page.evaluate(()=> goBack()); await pause(1100);
  t.egal(await t.vue(), 'chapitres', 'le retour rend la liste, pas le chapitre d\'avant');
  /* Le curseur tenu pendant que les planches arrivent. */
  t.b2 = 0; t.lent = 600; await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0);
  const b = await page.locator('#lctcurseur').boundingBox(), y = b.y + b.height / 2, x = v=> b.x + 8 + (b.width - 16) * (v - 1) / 11;
  await page.mouse.move(x(1), y); await page.mouse.down(); await page.mouse.move(x(9), y, { steps:5 }); await pause(900); await page.mouse.up(); await pause(300);
  t.egal((await t.ou())[1], 8, 'le curseur tenu ne revient pas en arrière quand une planche arrive');
  /* Quitter puis rouvrir pendant que le chapitre arrive encore. */
  await page.evaluate(()=> goBack()); await pause(700); await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(8); await t.plein();
  t.egal(t.b2, 12, 'rouvrir un chapitre en route ne le télécharge et ne le compte pas deux fois');
  t.fin();
}
async function relevesServeur(nav, m, j){
  j.push('\n§9 — Relecture : réponses en retard, pannes, place');
  await m.dire({ chapitres:[chap(1, { planches:PLANCHES }), chap(2), chap(3)] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; await t.entrer(true); await t.serie();
  await page.evaluate(id=> lcOuvrir(id), uuid(20)); await t.lit(0); await t.plein(); await pause(200);
  await t.tape(350, 420); await t.tape(350, 420);
  /* Un seul appareil : sa propre lecture lui revient par la liste avant l'accusé. */
  t.apres = async v=> pause(v === '/noter' ? 1300 : 400);
  await page.evaluate(()=>{ mgEnvoyer(); }); await pause(120); await page.evaluate(()=>{ lcRevenu(); }); await t.tape(350, 420, 900);
  t.ok(!await page.locator('#lctailleurs').isVisible(), 'sa propre lecture n\'est jamais « lue sur un autre appareil »');
  await pause(700);
  /* La liste partie avant l'envoi revient après lui. */
  await page.evaluate(()=>{ mesChapitres.quand = 0; });
  t.apres = async (v, q)=>{ if(/"etat"/.test(q.postData())) await pause(700); }; t.avant = async v=>{ if(v === '/noter') await pause(150); };
  await page.evaluate(()=> goBack()); await pause(1500); t.apres = t.avant = null;
  t.ok(/Planche 4 sur 6/.test(await t.texte('#chpcorps')), 'une liste en retard n\'efface pas la planche lue');
  /* Une panne, liste déjà à l'écran. */
  const hauts = ()=> page.evaluate(()=> [...document.querySelectorAll('.chpligne')].map(e=> Math.round(e.getBoundingClientRect().top))), h = await hauts();
  t.avant = async ()=> ({ status:502, json:{ erreur:'delai' } }); await page.evaluate(()=> chargerChapitres(true)); await pause(200);
  t.egal(await hauts(), h, 'une panne ne pousse pas la liste sous le doigt'); t.ok(/met trop de temps/.test(await t.texte('#chpcorps')), 'mais elle se lit');
  /* Un chapitre entier ici, corrigé ailleurs, serveur en panne. */
  await page.evaluate(id=>{ lcIndex()[id].maj = 0; }, uuid(20)); await page.evaluate(id=> lcOuvrir(id), uuid(20)); await t.lit(3);
  t.ok(true, 'un chapitre présent s\'ouvre même si le serveur est en panne');
  t.egal(await page.evaluate(id=> lcIndex()[id].maj, uuid(20)), 0, 'et sa correction sera redemandée la prochaine fois');
  await t.tape(350, 420); await page.evaluate(()=> goBack()); await pause(900);
  await page.evaluate(()=> confirmerDeconnexion()); await page.waitForSelector('#sheet.show'); await pause(300);
  t.ok(/pas encore envoyée/.test(await t.texte('#sheetin')), 'se déconnecter avec une lecture non envoyée : prévenu, même « en ligne »');
  await page.evaluate(()=> closeSheet()); await pause(500); t.avant = null;
  /* Évincé pendant qu'il arrive. */
  t.lent = 700; await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await page.evaluate(id=>{ lcIndex()[id].octets = 299.99e6; }, uuid(10));
  await page.evaluate(id=> lcOuvrir(id), uuid(30)); await t.lit(0); await t.plein(); await pause(2600);
  t.egal(await page.evaluate(async id=> (await (await caches.open('scans-lecture')).keys()).filter(r=> r.url.includes(id)).length, uuid(10)), 0, 'un chapitre évincé pendant son arrivée ne laisse aucune image hors compte');
  t.fin();
}

/* ------------------------------------------------------------------------
   LOT C2a — LE DÉFILEMENT. Les touchers sont vrais : c'est le navigateur qui fait
   défiler, comme sur l'iPhone, et l'app ne fait qu'écouter. */
const haut = page=> page.evaluate(()=>{ const s = document.getElementById('lctscene'); return Math.round(s.scrollTop); });
const lue = (page, id)=> page.evaluate(id=> mgLecture(scChapitre(id)).lu, id);
/* Où est la planche i à l'écran. */
const place = (page, i)=> page.evaluate(i=>{ const e = document.querySelector('#lctbande [data-i="' + i + '"]'); if(!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }, i);
const curseur = (page, v)=> page.locator('#lctcurseur').evaluate((e, v)=>{ e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }, v);
const mode = async (page, nom)=>{ await page.locator('.lctmodes button', { hasText:nom }).click(); await pause(350); };

async function defilement(nav, m, j){
  j.push('\n§10 — Défilement : planches collées, sans saut, gestes, zoom');
  const L = []; for(let i = 0; i < 61; i++) L.push(i === 3 || i === 4 ? PAYSAGE : PLANCHES[i % 12]);
  await m.dire({ chapitres:[chap(1, { planches:L }), chap(2)] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; await t.entrer(true); await t.serie();
  t.lent = 500; await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0);
  t.egal(await page.locator('.lctmodes [aria-pressed="true"]').innerText(), 'Page', 'le mode Page par défaut');
  await mode(page, 'Défilement'); await t.photo('20-defilement');
  const barre = await page.evaluate(()=> document.getElementById('lcthaut').getBoundingClientRect().bottom);
  t.egal((await place(page, 0))[0], Math.round(barre), 'la première planche commence sous la barre du haut');
  t.egal((await place(page, 1))[0], (await place(page, 0))[1], 'les planches sont collées');
  /* Les planches arrivent une à une : aucune ne pousse les autres. */
  const avant = [await haut(page), await place(page, 1), await page.evaluate(()=> document.getElementById('lctscene').scrollHeight)];
  await pause(1500);
  t.egal([await haut(page), await place(page, 1), await page.evaluate(()=> document.getElementById('lctscene').scrollHeight)], avant, 'une planche qui arrive ne fait rien sauter');
  t.lent = 0;
  await t.glisse(195, 700, 195, 300); t.ok(await haut(page) > 300, 'le doigt fait défiler');
  await t.glisse(300, 420, 100, 425); t.egal([(await t.ou())[0], await t.vue()], [uuid(10), 'lecteur'], 'glisser de côté ne tourne rien');
  const y = await haut(page); await t.tape(350, 420); t.egal(await haut(page), y, 'toucher à droite ne tourne pas de planche');
  t.ok(await page.evaluate(()=> document.getElementById('lctecran').classList.contains('lctnu')), 'un toucher cache les barres');
  await t.photo('21-plein-ecran');
  /* Le curseur traverse tout : combien d'images au pire ? */
  await t.plein(); let pire = 0, vives = 0; await t.tape(195, 420);
  for(let v = 1; v <= 58; v += 3){ await curseur(page, v); await pause(60);
    const x = await page.evaluate(()=> [document.querySelectorAll('#lctbande img').length, Object.values(lc.img).filter(x=> x.url).length]); pire = Math.max(pire, x[0]); vives = Math.max(vives, x[1]); }
  t.ok(pire <= 12 && vives <= 14, '61 planches : jamais plus de ' + pire + ' images dans la page, ' + vives + ' en mémoire');
  await curseur(page, 20); await pause(300);
  t.egal([(await t.ou())[1], (await place(page, 19))[0]], [19, Math.round(barre)], 'le curseur pose la planche 20 en haut de l\'écran');
  /* Zoom : on lit la suite sans dézoomer. */
  await t.tape(195, 420, 80); await t.tape(195, 420); t.egal((await t.ou())[2], 2.2, 'deux touchers : zoom'); await t.photo('22-zoom');
  const c1 = await page.evaluate(()=> [lc.cy, lc.x]); await t.glisse(300, 600, 200, 300);
  const c2 = await page.evaluate(()=> [lc.cy, lc.x]); t.ok(Math.abs(c2[0] - c1[0] - 300 / 2.2) < 8 && c2[1] < c1[1], 'zoomé, le doigt déplace l\'image, en largeur et en hauteur');
  for(let k = 0; k < 4; k++) await t.glisse(200, 700, 200, 150);
  t.ok((await t.ou())[1] > 19, 'zoomé, on avance jusqu\'à la planche suivante');
  await t.glisse(10, 420, 300, 425); t.egal(await t.vue(), 'lecteur', 'zoomé, même parti du bord, il ne quitte pas');
  const iz = (await t.ou())[1]; await t.tape(195, 420, 80); await t.tape(195, 420); t.egal((await t.ou()).slice(1), [iz, 1], 'deux touchers : taille normale, même planche');
  t.egal(await page.evaluate(()=> document.getElementById('lctbande').style.transform), '', 'et plus aucune transformation');
  await t.doigts([[170, 420], [220, 420]], [[90, 420], [300, 420]]); t.ok((await t.ou())[2] > 2.5 && (await t.ou())[1] === iz, 'écarter deux doigts agrandit');
  await t.doigts([[60, 420], [330, 420]], [[180, 420], [210, 420]]); t.egal((await t.ou()).slice(1), [iz, 1], 'les resserrer rend la taille normale');
  await t.glisse(195, 700, 195, 400); t.ok(await haut(page) > 0 && (await t.ou())[2] === 1, 'et le doigt fait de nouveau défiler');
  await page.evaluate(()=> render()); await pause(150); const h1 = await haut(page); await page.evaluate(()=>{ lcInstaller(); }); await pause(150);
  t.ok(Math.abs(await haut(page) - h1) <= 1, 'une synchronisation ne bouge pas la lecture');
  const ici = (await t.ou())[1];
  await t.glisse(10, 420, 300, 425); await pause(700); t.egal(await t.vue(), 'chapitres', 'glisser depuis le bord gauche : retour à la liste');
  await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(ici);
  t.egal([await page.evaluate(()=> lc.defil), (await place(page, ici))[0]], [true, Math.round(barre)], 'rouvrir : même mode, même planche, à son début');
  await page.evaluate(id=> lcOuvrir(id), uuid(20)); await t.lit(0); t.egal(await page.evaluate(()=> lc.defil), true, 'le mode est retenu pour tout le manga');
  t.fin();
}
async function defilLu(nav, m, j){
  j.push('\n§11 — Changer de mode, tourner le téléphone, « lu »');
  const D = PAYSAGE, V = PLANCHES;
  await m.dire({ chapitres:[chap(1, { planches:[D, D, V[0], V[1], V[2], D, D, D] }), chap(2, { fiche:78, id:uuid(781) }), chap(3, { planches:[V[0]] })] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; await t.entrer(true); await t.serie();
  await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await t.plein();
  /* Chaque planche, dans les deux sens et couché : trois doubles pages tiennent à
     l'écran à la fois, c'est là qu'une planche en devient une autre. */
  for(let i = 0; i < 8; i++){
    if(i === 7) await page.evaluate(id=> mgMarquer(id, false), uuid(10));      // la 7, défilée jusqu'en bas, l'a noté lu à bon droit
    await curseur(page, i + 1); await pause(120); const vu = [];
    await mode(page, 'Défilement'); vu.push((await t.ou())[1]);
    await page.setViewportSize({ width:844, height:390 }); await pause(200); vu.push((await t.ou())[1]);
    await page.setViewportSize({ width:390, height:844 }); await pause(200); vu.push((await t.ou())[1]);
    /* Avant de défiler : à la 7, un petit geste suffit à voir le bas de la dernière. */
    t.ok(!await lue(page, uuid(10)), 'planche ' + (i + 1) + ' : tourner et changer de mode ne note pas « lu »');
    /* Le doigt fait défiler un peu (moins de 15 points, le navigateur ignore le geste et le test ne dirait rien) : la planche reste la même. */
    await t.glisse(195, 420, 195, 380, 300); vu.push((await t.ou())[1]);
    await mode(page, 'Page'); vu.push((await t.ou())[1]);
    t.egal(vu, [i, i, i, i, i], 'planche ' + (i + 1) + ' : la même en défilement, couché, redressé, et de retour en Page');
  }
  await page.evaluate(id=> mgMarquer(id, false), uuid(10)); await pause(200);
  await curseur(page, 1); await curseur(page, 8); await pause(200);
  t.ok(!await lue(page, uuid(10)), 'le curseur posé sur la dernière planche ne suffit pas, en Page');
  await mode(page, 'Défilement'); await page.setViewportSize({ width:844, height:390 }); await pause(250); await page.setViewportSize({ width:390, height:844 }); await pause(250);
  await curseur(page, 7); await curseur(page, 8); await pause(200);
  t.ok(!await lue(page, uuid(10)), 'ni en défilement, ni en tournant le téléphone dessus');
  await page.evaluate(()=> goBack()); await pause(900); await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(7);
  t.ok(!await lue(page, uuid(10)), 'ni en y reprenant sa lecture');
  await t.glisse(195, 400, 195, 600); t.ok(!await lue(page, uuid(10)), 'remonter depuis la fin non plus');
  for(let k = 0; k < 4; k++) await t.glisse(195, 700, 195, 200);
  t.ok(await lue(page, uuid(10)), 'défiler jusqu\'en bas de la dernière : « lu »');
  t.ok(/Chapitre 1 terminé/.test(await t.texte('.lctfin')) && (await t.ou())[1] === 8, 'puis l\'écran de fin'); await t.photo('23-fin');
  t.ok(/manque le chapitre 2/.test(await t.texte('.lctfin')), 'qui annonce le chapitre manquant');
  for(let k = 0; k < 4; k++) await t.glisse(195, 300, 195, 700);
  t.ok((await t.ou())[1] < 7 && await lue(page, uuid(10)), 'revenir en arrière après la fin : le chapitre reste « lu »');
  await page.evaluate(()=> goBack()); await pause(1300);
  t.egal((await m.dire()).chapitres[0].lecture.lu, true, 'en base aussi');
  /* Une seule planche : l'ouvrir n'est pas la lire. */
  await page.evaluate(id=> lcOuvrir(id), uuid(30)); await t.lit(0); t.ok(!await lue(page, uuid(30)), 'un chapitre d\'une planche n\'est pas « lu » en s\'ouvrant');
  await t.glisse(195, 700, 195, 100); t.ok(await lue(page, uuid(30)), 'mais en le faisant défiler');
  /* L'autre manga n'a pas changé de mode. */
  await page.evaluate(id=> lcOuvrir(id), uuid(781)); await t.lit(0); t.egal(await page.evaluate(()=> lc.defil), false, 'un autre manga reste en mode Page');
  await curseur(page, 6); await t.lit(5); t.ok(!await lue(page, uuid(781)), 'curseur sur la dernière');
  await t.tape(350, 420); t.ok(await lue(page, uuid(781)), 'puis tourner la page : « lu »');
  await t.tape(40, 420); await t.tape(40, 420); t.ok((await t.ou())[1] === 4 && await lue(page, uuid(781)), 'revenir en arrière après la fin : toujours « lu »');
  await page.evaluate(()=> sbSignOut()); await pause(300); t.egal(await page.evaluate(()=> localStorage.getItem('ms.scans.modes')), null, 'la déconnexion oublie les modes');
  t.fin();
}
async function defilCoupe(nav, m, j){
  j.push('\n§12 — Défilement : hors connexion, planche manquante, couché');
  await m.dire({ chapitres:[chap(1, { planches:PLANCHES })] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; await t.entrer(true); await t.serie();
  await page.evaluate(()=> localStorage.setItem('ms.scans.modes', '{"tv:77":1}'));
  t.b2coupe = 4; await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await pause(700);
  await curseur(page, 6); await pause(300); t.ok(/non chargée/.test(await page.locator('[data-i="5"]').innerText()), 'une planche jamais arrivée le dit, à sa place'); await t.photo('24-manquante');
  t.b2coupe = null; const h = await haut(page); await page.locator('[data-i="5"] button').click(); await t.plein(); await pause(200);
  t.egal(await haut(page), h, '« Réessayer » la remplit sans rien bouger');
  t.coupe = true; await t.glisse(195, 700, 195, 200); const i = (await t.ou())[1]; t.ok(i > 5, 'en avion, on continue');
  await page.evaluate(()=> goBack()); await pause(900); await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(i);
  t.ok(true, 'et on reprend à la même planche');
  await page.setViewportSize({ width:844, height:390 }); await pause(300); await t.photo('25-couche');
  t.ok(await page.evaluate(()=> document.documentElement.scrollWidth <= innerWidth && document.getElementById('lctscene').scrollWidth <= innerWidth), 'couché, rien ne déborde');
  t.fin();
}
/* RELECTURE DU LOT C2a — un cas par défaut trouvé par quelqu'un qui n'avait pas écrit
   le code. Tous rouges avant leur correction. */
async function defilReleves(nav, m, j){
  j.push('\n§13 — Relecture : zoom sur la dernière, rebond, élan sans doigt');
  await m.dire({ chapitres:[chap(1), chap(3, { planches:[PLANCHES[0]] }), chap(5, { planches:[PAYSAGE] })] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; await t.entrer(true); await t.serie();
  await page.evaluate(()=> localStorage.setItem('ms.scans.modes', '{"tv:77":1}'));
  await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await t.plein();
  await curseur(page, 6); await pause(200);
  await t.tape(195, 600, 80); await t.tape(195, 600); t.ok((await t.ou())[2] > 2 && !await lue(page, uuid(10)), 'zoomer sur la dernière planche ne la note pas « lue »');
  await t.tape(195, 420, 80); await t.tape(195, 420); t.ok((await t.ou())[2] === 1 && !await lue(page, uuid(10)), 'dézoomer non plus');
  await t.doigts([[170, 560], [220, 560]], [[90, 560], [300, 560]]); t.ok((await t.ou())[2] > 2 && !await lue(page, uuid(10)), 'ni en écartant deux doigts');
  await t.glisse(195, 300, 195, 700); t.ok(!await lue(page, uuid(10)), 'ni en remontant agrandi');
  for(let k = 0; k < 3; k++) await t.glisse(195, 700, 195, 200); t.ok(await lue(page, uuid(10)), 'mais la parcourir agrandie jusqu\'en bas, oui');
  /* L'élan qui continue après le curseur, ou VoiceOver : aucun doigt dans la scène. */
  await curseur(page, 2); await pause(700); await page.evaluate(()=> document.getElementById('lctscene').scrollBy(0, 1100)); await pause(200);
  t.egal((await t.ou())[1], 3, 'un défilement sans doigt posé est suivi lui aussi');
  await curseur(page, 2); await page.evaluate(()=> document.getElementById('lctscene').scrollBy(0, 300)); await pause(200);
  t.egal((await t.ou())[1], 1, 'mais pas l\'élan qui restait au moment où le curseur se pose');
  await curseur(page, 1); await pause(100); const h = await place(page, 0);
  await page.setViewportSize({ width:844, height:390 }); await pause(200); await page.setViewportSize({ width:390, height:844 }); await pause(200);
  t.egal(await place(page, 0), h, 'couché puis redressé, le début du chapitre retrouve sa place exacte');
  /* Le rebond d'iOS en haut : le navigateur d'ici n'en a pas, on donne ses positions. */
  await page.evaluate(id=> lcOuvrir(id), uuid(50)); await t.lit(0);
  await page.evaluate(()=>{ const s = document.getElementById('lctscene'); let y = 0; Object.defineProperty(s, 'scrollTop', { configurable:true, get:()=> y, set:v=>{ y = v; } });
    lc.main = true; [-20, -60, -30, 0].forEach(v=>{ y = v; lcDefiler(); }); delete s.scrollTop; });
  t.ok(!await lue(page, uuid(50)), 'le rebond en haut d\'un chapitre très court ne le note pas « lu »');
  await page.evaluate(id=> lcOuvrir(id), uuid(30)); await t.lit(0); await pause(500);
  await page.evaluate(()=>{ document.getElementById('lctscene').scrollTop = 240; }); await pause(300); await t.tape(195, 420, 80); await t.tape(195, 420);
  t.ok((await t.ou())[2] > 2 && (await t.ou())[1] === 0, 'agrandi près de la fin, on reste sur la planche');
  await t.tape(195, 420, 80); await t.tape(195, 420); t.egal((await t.ou())[2], 1, 'et le zoom se referme');
  t.fin();
}

/* Les planches de Ballon Bleu téléchargées en entier sur l'appareil. */
const complet = (page, n)=> page.evaluate(id=> !!lcComplet(id), uuid(n * 10));
const auBout = async (t, n)=>{ await curseur(t.page, n); await pause(150); await t.tape(350, 420, 500); };
async function enchaine(nav, m, j){
  j.push('\n§14 — Enchaîner : le suivant préparé, le compte, « Rester ici »');
  await m.dire({ chapitres:[chap(1, { planches:PLANCHES }), chap(2), chap(3), chap(5)] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; t.chaine = true; await t.entrer(true); await t.serie();
  const lus = ()=> t.scans.filter(q=> q.action === 'lire').length;
  await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await t.plein();
  await curseur(page, 7); await pause(600);
  t.egal([lus(), await complet(page, 2)], [1, false], 'planche 7 sur 12 : rien n\'est encore préparé');
  await t.tape(350, 420); await page.waitForFunction(id=> lcComplet(id), uuid(20), { timeout:8000 });
  t.egal([lus(), await complet(page, 3)], [2, false], 'planche 8, à cinq de la fin : le suivant est préparé, un seul');
  await t.tape(350, 420); await t.tape(350, 420); t.egal(lus(), 2, 'et demandé une seule fois');
  t.egal((await t.ou())[0], uuid(10), 'sans bouger la lecture en cours');
  await auBout(t, 12);
  t.ok(/s'ouvre dans\s+[34]\s+s/.test((await t.texte('#lctbande .lctfin')).replace(/\s+/g, ' ')), 'l\'écran de fin compte');
  await t.photo('30-compte');
  await t.bouton('.lctfin', 'Rester ici').click(); await pause(4200);
  t.egal((await t.ou()).slice(0, 2), [uuid(10), 12], '« Rester ici » : on reste');
  await t.photo('31-rester');
  await t.serie(); await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await auBout(t, 12);
  /* Un glissement, pas un toucher : à cette hauteur, le doigt tomberait sur « Rester ici ». */
  await t.glisse(120, 200, 300, 205); t.egal(await page.evaluate(()=> [lc.i, !!(lc.compte && lc.compte.id), !!lc.reste]), [11, false, false], 'revenir à la dernière planche arrête le compte');
  await t.tape(350, 420, 100); const d = Date.now();
  await page.waitForFunction(id=> lc && lc.id === id, uuid(20), { timeout:8000 });
  t.ok(Date.now() - d > 2700 && Date.now() - d < 4600, 'sinon le chapitre 2 s\'ouvre au bout de 3,5 s (' + (Date.now() - d) + ' ms)');
  await t.lit(0); await pause(500);
  t.egal(await page.evaluate(id=> { const x = mgLecture(scChapitre(id)); return x ? x.maj || 0 : 0; }, uuid(20)), 0, 'il n\'est pas noté « commencé » tant que rien n\'est tourné');
  t.egal(await lue(page, uuid(10)), true, 'et le chapitre 1 est « lu »');
  await page.evaluate(()=> history.back()); await pause(600); t.egal(await t.vue(), 'chapitres', 'le retour rend la liste');
  /* Le doigt posé retient l'ouverture. */
  await page.evaluate(id=> lcOuvrir(id), uuid(20)); await t.lit(0); await auBout(t, 6); await page.waitForFunction(()=> lc.compte && lc.compte.id, null, { timeout:8000 });
  await t.brut('touchStart', [[195, 200]]); await pause(4300); t.egal((await t.ou())[0], uuid(20), 'un doigt posé : l\'écran ne change pas dessous');
  await t.brut('touchEnd', []); await page.waitForFunction(id=> lc.id === id, uuid(30), { timeout:3000 }); t.ok(true, 'le doigt levé, le chapitre 3 s\'ouvre');
  /* Le trou. */
  await t.lit(0); await t.plein(); const n = lus(); await auBout(t, 6); await pause(4200);
  t.egal([(await t.ou())[0], lus(), await complet(page, 5)], [uuid(30), n, false], 'il manque le 4 : ni ouvert, ni préparé');
  t.fin();
}
async function enchaineNon(nav, m, j){
  j.push('\n§15 — Ne pas enchaîner : app quittée, réglage, limite, réseau');
  await m.dire({ chapitres:[chap(1), chap(2)] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; t.chaine = true; await t.entrer(true); await t.serie();
  const lus = ()=> t.scans.filter(q=> q.action === 'lire').length;
  const cacher = v=> page.evaluate(v=>{ Object.defineProperty(document, 'visibilityState', { configurable:true, get:()=> v }); document.dispatchEvent(new Event('visibilitychange')); }, v);
  const vider = ()=> page.evaluate(async id=>{ await scOublier(id); lcJeterChapitre(id); }, uuid(20));
  /* Rouvrir le chapitre déjà à l'écran ne fait rien : on repasse par la liste. */
  const relire = async ()=>{ await t.serie(); await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await t.plein(); };
  /* Limite du jour : 12 planches de trop pour préparer. */
  await m.dire({ jour:2290 }); await relire(); const n = lus(); await auBout(t, 6); await pause(4000);
  t.egal([(await t.ou())[0], lus()], [uuid(10), n], 'limite du jour : le suivant n\'est même pas demandé');
  t.ok(/Limite du jour atteinte/.test(await t.texte('#lctbande .lctfin')), 'et l\'écran de fin le dit'); await t.photo('32-limite');
  await m.dire({ jour:0 });
  /* Réseau coupé avant la préparation. */
  t.coupe = true; await relire(); await auBout(t, 6); await pause(4200);
  t.egal([(await t.ou())[0], await page.evaluate(()=> !!(lc.compte && lc.compte.id))], [uuid(10), false], 'réseau coupé : pas de compte vers un chapitre absent');
  t.coupe = false;
  /* App quittée pendant le compte. */
  await relire(); await auBout(t, 6); await page.waitForFunction(()=> lc.compte && lc.compte.id, null, { timeout:8000 });
  t.ok(true, 'le réseau revenu, le compte part'); await cacher('hidden'); await pause(300); await cacher('visible'); await pause(4200);
  t.egal((await t.ou())[0], uuid(10), 'app quittée puis rouverte : le compte ne repart pas');
  /* App figée sans prévenir. */
  await relire(); await auBout(t, 6); await page.evaluate(()=>{ const f = Date.now() + 1500; while(Date.now() < f); }); await pause(4200);
  t.egal((await t.ou())[0], uuid(10), 'app figée sans prévenir : pareil');
  /* Préparé, il s'ouvre même en avion. */
  t.coupe = true; await relire(); await auBout(t, 6); await page.waitForFunction(id=> lc.id === id, uuid(20), { timeout:6000 }); await t.lit(0); t.ok(true, 'déjà préparé, il s\'enchaîne sans réseau');
  t.coupe = false;
  /* Le réglage, et le défilement. */
  await relire(); await page.locator('[aria-label="Réglages de lecture"]').click(); await pause(400); await t.photo('33-reglages');
  await page.locator('#lctchaine').click(); t.egal(await page.locator('#lctchaine').getAttribute('aria-pressed'), 'false', 'l\'enchaînement se coupe');
  await page.evaluate(()=> closeSheet()); await pause(500); t.egal(await t.vue(), 'lecteur', 'fermer les réglages laisse le lecteur');
  await vider(); const k = lus(); await auBout(t, 6); await pause(4200);
  t.egal([(await t.ou())[0], lus()], [uuid(10), k], 'coupé : ni ouvert, ni préparé'); t.ok(!/Rester ici/.test(await t.texte('#lctbande .lctfin')), 'et « Rester ici » disparaît');
  await page.evaluate(()=>{ lcRegler({ chaine:true }); localStorage.setItem('ms.scans.modes', '{"tv:77":1}'); });
  await relire(); await curseur(page, 6); await pause(700);
  t.egal(await page.evaluate(()=> !!(lc.compte && lc.compte.id)), false, 'défilement : pas de compte tant que la dernière planche se lit');
  t.egal(await complet(page, 2), false, 'poser le curseur ne prépare rien : on cherche une page, on ne lit pas');
  for(let i = 0; i < 4; i++) await t.glisse(195, 700, 195, 150);
  await page.waitForFunction(id=> lc.id === id, uuid(20), { timeout:7000 }); await t.lit(0); t.ok(await page.evaluate(()=> lc.defil), 'en bas : le suivant s\'ouvre, toujours en défilement');
  t.fin();
}
async function enchaineReleves(nav, m, j){
  j.push('\n§17 — Relecture : la liste change, la réponse se perd, l\'app se fige');
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; t.chaine = true;
  const lus = id=> t.scans.filter(q=> q.action === 'lire' && (!id || q.id === id)).length, jour = async ()=> page.evaluate(async ()=>{ await chargerChapitres(true); return (scEtatConnu().jour || { planches:0 }).planches; });
  const compte = ()=> page.waitForFunction(()=> lc.compte && lc.compte.id, null, { timeout:8000 });
  const fin = async ()=> (await t.texte('#lctbande .lctfin')).replace(/\s+/g, ' ');
  /* Un monde neuf à chaque cas, et rien de gardé sur l'appareil. */
  const neuf = async l=>{ await t.va('profile'); await page.evaluate(()=> lcOublier()); t.avant = t.apres = null; await m.dire({ vide:1 }); await m.dire({ chapitres:l }); await page.evaluate(()=> chargerChapitres(true)); await t.serie(); t.scans.length = 0; };
  /* Une lecture d'un cas précédent est retenue, et rouvre plus loin : on repart de la première. */
  const lire = async n=>{ await page.evaluate(id=> lcOuvrir(id), uuid(n * 10)); await t.lit(); await page.evaluate(()=> lcAller(0)); await t.lit(0); await t.plein(); };
  const supprimer = ()=> page.evaluate(async id=>{ await scServeur({ action:'supprimer', id }); await chargerChapitres(true); }, uuid(20));
  const pret = ()=> page.waitForFunction(id=> lcComplet(id), uuid(20), { timeout:8000 });
  await m.dire({ chapitres:[chap(1), chap(2), chap(3)] }); await t.entrer(true); await t.serie();

  await lire(1); await t.tape(350, 420); await pret(); await supprimer(); await auBout(t, 6); await pause(4000);
  t.ok((await t.ou())[0] === uuid(10) && /Il te manque le chapitre 2/.test(await fin()), 'le 2 préparé puis supprimé ailleurs : le 3 ne s\'ouvre pas');
  await neuf([chap(1), chap(2)]); await lire(1); await auBout(t, 6); await compte(); await supprimer(); await pause(4000);
  t.ok((await t.ou())[0] === uuid(10) && /Tu es à jour/.test(await fin()), 'supprimé PENDANT le compte : on reste, et l\'écran le dit');
  await neuf([chap(1), chap(2)]); await lire(1); await t.tape(350, 420); await pret();
  await m.dire({ chapitres:[chap(1.5, { id:uuid(15) })], jour:2299 }); await page.evaluate(()=> chargerChapitres(true)); const n = lus(); await auBout(t, 6); await pause(4000);
  t.egal([(await t.ou())[0], lus() - n], [uuid(10), 0], 'un 1,5 ajouté entre-temps, limite atteinte : ni ouvert, ni demandé');

  for(const defil of [false, true]){
    await neuf([chap(1), chap(2)]); await page.evaluate(d=> localStorage.setItem('ms.scans.modes', d ? '{"tv:77":1}' : '{}'), defil); await lire(1);
    t.avant = async (v, q)=>{ if(v !== '/scans' || JSON.parse(q.postData()).action !== 'lire') return null; await fetch(m.u + v, { method:'POST', headers:{ Authorization:q.headers().authorization }, body:q.postData() }); return { status:504, json:{ erreur:'delai' } }; };
    if(defil) for(let i = 0; i < 9; i++) await t.glisse(195, 700, 195, 150); else for(let i = 0; i < 6; i++) await t.tape(350, 420, 500);
    await pause(500); t.egal([lus(uuid(20)) <= 2, await jour() <= 18], [true, true], 'réponse perdue après avoir été comptée : une seule reprise, ' + (defil ? 'en défilement' : 'en mode Page') + ' (' + lus(uuid(20)) + ')');
  }
  await neuf([chap(1), chap(2)]); await page.evaluate(()=> localStorage.removeItem('ms.scans.modes')); await lire(1); t.apres = async (v, q)=>{ if(/"lire"/.test(q.postData())) await pause(1200); };
  await curseur(page, 6); await t.tape(350, 420, 200); await page.evaluate(()=>{ const f = Date.now() + 2500; while(Date.now() < f); }); await pause(4700);
  t.egal((await t.ou())[0], uuid(10), 'app figée pendant la préparation : rien ne s\'ouvre au réveil');

  await neuf([chap(1), chap(2)]); await page.evaluate(()=> lcRegler({ chaine:false })); await lire(1); await auBout(t, 6);
  await page.locator('#lctregler').click(); await pause(400); await page.locator('.lctregl .lctmodes button', { hasText:'Défilement' }).click(); await pause(300);
  t.egal(await page.locator('.lctregl .lctmodes [aria-pressed=true]').innerText(), 'Défilement', 'réglages ouverts sur la fin : le mode choisi est montré');
  await page.locator('.lctregl .lctmodes button', { hasText:'Page' }).click(); await page.locator('#lctchaine').click(); await page.evaluate(()=> closeSheet());
  await page.waitForFunction(id=> lc && lc.id === id, uuid(20), { timeout:9000 }); t.ok(true, 'rallumé sur la fin : le compte part à la fermeture');

  await neuf([chap(1), chap(2)]); await page.evaluate(()=>{ window.mettre = Cache.prototype.put; Cache.prototype.put = ()=> Promise.reject(new DOMException('plein', 'QuotaExceededError')); });
  await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await pause(800); await auBout(t, 6); await page.waitForFunction(id=> lc && lc.id === id, uuid(20), { timeout:9000 }); await t.lit(0); await t.tape(350, 420); await t.lit(1);
  t.egal([lus(uuid(20)), await jour()], [1, 12], 'appareil plein : le chapitre préparé n\'est ni redemandé ni recompté'); await page.evaluate(()=>{ Cache.prototype.put = window.mettre; });

  await neuf([chap(1), chap(2)]); await lire(1); let g; const barre = new Promise(f=> g = f); t.apres = async (v, q)=>{ if(/"etat"/.test(q.postData())) await barre; };
  await t.tape(350, 420, 100); await page.evaluate(()=> history.back()); await pause(600); g(); await pause(800);
  t.egal(lus(uuid(20)), 0, 'lecteur quitté avant la demande : elle ne part pas');

  await neuf([chap(1), chap(2)]); await lire(2); await t.serie();
  await page.evaluate(async id=>{ const x = lcIndex()[id]; x.plein = false; lcGarderIndex(); await (await caches.open('scans-lecture')).delete(lcAdresse(id, x.pl[5][0])); }, uuid(20));
  await lire(1); await m.dire({ jour:2292 }); await auBout(t, 6); await compte(); t.ok(true, 'une seule planche manque : la limite n\'est pas annoncée à tort');
  /* Le focus, sur ce même compte. */
  t.ok(/va s'ouvrir/.test(await page.locator('.lctfin [role=status]').textContent()), 'VoiceOver est prévenu une fois');
  await t.bouton('.lctfin', 'Rester ici').focus(); await page.keyboard.press('Enter'); await pause(200);
  t.egal(await page.evaluate(()=> document.activeElement.textContent), 'Chapitre suivant', '« Rester ici » rend le focus au bouton suivant');

  await neuf([chap(1, { planches:PLANCHES }), chap(2)]); t.lent = 1500; await page.evaluate(id=> lcOuvrir(id), uuid(10)); await page.waitForFunction(()=> lc.phase === 'pret'); await page.evaluate(()=> lcRester(lc));
  await t.serie(); await page.evaluate(id=> lcOuvrir(id), uuid(10)); await pause(300); t.egal(await page.evaluate(()=> [!!lc.encours, !!lc.reste]), [true, false], '« Rester ici » ne survit pas à une nouvelle lecture');
  t.lent = 0; await neuf([chap(1), chap(2)]); t.coupe = true; await page.evaluate(id=> lcOuvrir(id), uuid(10)); await pause(700);
  t.ok(!await page.locator('#lctregler').isVisible(), 'pas de bouton Réglages sur un écran d\'erreur'); t.coupe = false;
  t.fin();
}
async function lumiere(nav, m, j){
  j.push('\n§16 — La luminosité ne change que le lecteur');
  await m.dire({ chapitres:[chap(1), chap(2)] });
  const t = await ouvrir(nav, m, 'oui', MOI, j); const { page } = t; await t.entrer(true); await t.serie();
  const voile = ()=> page.evaluate(()=> +(+getComputedStyle(document.getElementById('lctvoile')).opacity).toFixed(2));
  await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); await t.plein();
  t.egal(await voile(), 0, 'au départ, aucun voile');
  await page.locator('[aria-label="Réglages de lecture"]').click(); await pause(400);
  await page.locator('.lctregl input').evaluate(e=>{ e.value = 40; e.dispatchEvent(new Event('input')); }); await pause(100);
  t.egal(await voile(), .6, 'au plus sombre, on voit encore'); await t.photo('34-sombre');
  t.ok(await page.evaluate(()=>{ const a = document.querySelector('.lctregl'), r = a.getBoundingClientRect(); return r.right <= innerWidth && a.scrollWidth <= a.clientWidth + 1; }), 'rien ne déborde');
  await page.locator('.lctregl .lctmodes button', { hasText:'Défilement' }).click(); await pause(400);
  t.egal(await page.evaluate(()=> [lc.defil, lc.i]), [true, 0], 'le mode se change aussi d\'ici');
  await page.evaluate(()=> closeSheet()); await pause(500);
  await t.tape(195, 420); t.ok(await page.evaluate(()=> document.getElementById('lctecran').classList.contains('lctnu')), 'le voile ne prend pas les touchers'); await t.tape(195, 420);
  await page.evaluate(()=> history.back()); await pause(600);
  t.egal([await t.vue(), await page.locator('#lctvoile').count()], ['chapitres', 0], 'le lecteur quitté, plus de voile');
  await page.evaluate(id=> lcOuvrir(id), uuid(10)); await t.lit(0); t.egal(await voile(), .6, 'rouvert, le réglage est retenu');
  await page.setViewportSize({ width:844, height:390 }); await pause(300);
  await page.evaluate(()=>{ lcRegler({ chaine:true, lum:100 }); lcEclairer(100); }); await curseur(page, 6); await pause(200);
  for(let i = 0; i < 12 && !await page.evaluate(()=> lcFini(lc)); i++) await t.glisse(422, 275, 422, 70);
  t.ok(await page.evaluate(()=>{ const f = document.querySelector('.lctfin'); if(!f) return false; return [...f.querySelectorAll('.btn')].filter(b=> getComputedStyle(b).visibility !== 'hidden').every(b=>{ const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }); }), 'couché, les boutons de fin tiennent dans l\'écran');
  await t.photo('35-fin-couche');
  t.fin();
}

(async ()=>{
  if(CAPTURES) fs.mkdirSync(CAPTURES, { recursive:true });
  const nav = await chromium.launch(), port = 41000 + process.pid % 800 * 10, l = [autre, trouver, gestes, fins, reprise, limites, sortie, releves, relevesServeur, defilement, defilLu, defilCoupe, defilReleves, enchaine, enchaineNon, enchaineReleves, lumiere]
    .filter(f=> !process.env.SEUL || process.env.SEUL.split(',').includes(f.name));
  /* Une plage à part : les ports de spec13-chapitres.js, lancé en même temps, se
     chevauchaient avec ceux-ci. */
  await dessiner(nav);
  let soucis = 0;
  await Promise.all(l.map(async (f, i)=>{
    const j = []; j.soucis = 0; let m;
    try{ m = await monde(port + i); await f(nav, m, j); }
    catch(e){ j.push('   ✗ parcours interrompu : ' + String(e && e.stack || e).slice(0, 700)); j.soucis++; }
    if(m) m.tuer(); soucis += j.soucis; console.log(j.join('\n'));
  }));
  await nav.close();
  console.log(soucis ? '\n' + soucis + ' échec(s)' : '\nTout passe.');
  process.exit(soucis ? 1 : 0);
})().catch(e=>{ console.error(e); process.exit(1); });
