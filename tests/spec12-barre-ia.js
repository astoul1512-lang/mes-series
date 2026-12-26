/* ---------------------------------------------------------------------------
   SPEC-12 — LA BARRE ✦ FAIT LES DEUX : envie, critères, œuvre précise.

       cd <depot> && python3 -m http.server 8099 &
       node tests/spec12-barre-ia.js          (BASE=…, CAPTURES=<dossier>)

   TOUS LES CAS PASSENT PAR LE VRAI GESTE : clic sur ✦, frappe dans la barre,
   touche Entrée. Aucun n'écrit `r.envie` ni `r.q` (leçon du 25/10 : un décor
   qui raccourcit un geste ne prouve rien de ce geste). On lit les DEUX zones
   de l'écran, la barre de l'en-tête et `#rres`.

   Seuls le relais et TMDB sont bouchonnés. Les images sont remplacées par un
   rectangle local : rien ne sort de la machine, et les captures gardent la
   géométrie d'une vraie affiche.
--------------------------------------------------------------------------- */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://localhost:8099';
const CAPTURES = process.env.CAPTURES || '';

let soucis = 0;
function ok(cond, msg){
  console.log((cond ? '   ✓ ' : '   ✗ ') + msg);
  if(!cond) soucis++;
}
function titre(t){ console.log('\n' + t); }
function note(t){ console.log('   · ' + t); }

const AFFICHE = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300">' +
  '<rect width="200" height="300" fill="#3a3f5c"/><rect x="20" y="20" width="160" height="260" fill="#59608a"/></svg>';

const ENVIE   = 'un petit film cool sans prise de tête';
const SMITH   = 'je cherche un film d\'action avec Will Smith';
const LOUP    = 'le film où leonardo dicaprio est courtier et se drogue';
const ET      = 'je veux un film d\'action et d\'aventure';
const SERIE   = 'une série avec Will Smith';

/* ---------------------------------- décor -------------------------------- */
async function ouvrir(nav, opts){
  const ctx = await nav.newContext({ viewport:{width:390,height:844}, hasTouch:true,
                                     serviceWorkers:'block' });
  await ctx.route('**/*', route=>{
    const req = route.request();
    if(req.url().startsWith(BASE)) return route.continue();
    if(req.resourceType() === 'image')
      return route.fulfill({ contentType:'image/svg+xml', body:AFFICHE });
    return route.abort();
  });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on('pageerror', e => erreurs.push(e.message));
  await page.goto(BASE + '/index.html', { waitUntil:'networkidle' });
  await page.evaluate((o)=>{
    window.__tmdb = []; window.__ia = []; window.__toasts = []; window.__enVol = 0;
    window.__vide = false;
    /* Les toasts durent 2,2 s : on les note au passage, pas après coup. */
    const vraiToast = window.toast;
    window.toast = function(m){ window.__toasts.push(String(m)); return vraiToast.apply(this, arguments); };
    /* Portillons : le test choisit QUAND une réponse arrive. */
    window.__portes = {};
    window.__fermer = nom => { let l; const p = new Promise(r=>{ l = r; });
      window.__portes[nom] = { p, ouvrir:l, attend:false }; };
    window.__ouvrir = nom => { const x = window.__portes[nom]; delete window.__portes[nom]; if(x) x.ouvrir(); };
    const passer = async nom => { const x = window.__portes[nom]; if(x){ x.attend = true; await x.p; } };

    const CAT = {};
    const poser = (nom, id, media) => { CAT[nom.toLowerCase()] = { id, nom, media: media || 'movie' }; };
    poser('Ocean’s Eleven', 161); poser('Kingsman : Services secrets', 207703);
    poser('Hunt for the Wilderpeople', 324670); poser('Les Goonies', 9340);
    poser('Chef', 212778); poser('Paddington 2', 346648);
    poser('Le Loup de Wall Street', 106646); poser('Blow', 4133); poser('Catch Me If You Can', 640);

    window.tmdb = async (chemin, params)=>{
      window.__tmdb.push({ chemin, params:Object.assign({}, params || {}) });
      if(/\/genre\/movie/.test(chemin)) return { genres:[
        {id:28,name:'Action'},{id:12,name:'Aventure'},{id:35,name:'Comédie'},
        {id:18,name:'Drame'},{id:16,name:'Animation'},{id:80,name:'Crime'}] };
      if(/\/genre\/tv/.test(chemin)) return { genres:[
        {id:10759,name:'Action & Adventure'},{id:18,name:'Drame'},{id:16,name:'Animation'},
        {id:35,name:'Comédie'},{id:80,name:'Crime'}] };
      const q = String((params && params.query) || '').toLowerCase();
      if(chemin === '/search/person'){
        await passer('personne');
        if(q === 'will smith') return { results:[
          { id:2888, name:'Will Smith', profile_path:'/w.jpg', popularity:90 },
          { id:99991, name:'Will Smith', profile_path:null, popularity:1.2 } ] };
        return { results:[] };
      }
      const fiche = (x) => {
        const o = { id:x.id, media_type:x.media, poster_path:'/p'+x.id+'.jpg', backdrop_path:'/b.jpg',
                    vote_average:7.6, vote_count:1800, genre_ids:[18], original_language:'en' };
        o.title = x.nom; o.original_title = x.nom; o.release_date = '2015-01-01';
        return o;
      };
      let m = /^\/search\/(movie|tv)$/.exec(chemin);
      if(m){ const x = CAT[q]; return { results: x && x.media === m[1] ? [fiche(x)] : [] }; }
      if(chemin === '/search/multi'){
        if(CAT[q]) return { results:[fiche(CAT[q])] };
        if(/n existe pas|invent/.test(q)) return { results:[] };
        /* La recherche de titre ordinaire : toujours quelque chose, sinon la
           bascule vers le texte ne se verrait pas. */
        return { results:[ { id:5551, media_type:'movie', title:'Résultat texte', poster_path:'/t.jpg',
                             release_date:'2010-01-01', vote_average:7, vote_count:800 } ] };
      }
      if(/^\/discover\//.test(chemin)){
        if(window.__vide) return { results:[], total_pages:0, total_results:0, page:1 };
        const tv = /\/tv/.test(chemin);
        /* La famille Animés retrie chez nous : il lui faut du dessin japonais. */
        const anime = /(^|[,|])16([,|]|$)/.test(String((params || {}).with_genres || ''));
        const lot = Array.from({length:20}, (_, i)=>{
          const x = { id:900001+i, poster_path:'/p.jpg', backdrop_path:'/b.jpg', vote_average:7.3,
                      vote_count:1500, genre_ids: anime ? [16,28] : [28,12],
                      original_language: anime ? 'ja' : 'en', overview:'.' };
          if(tv){ x.name = 'Série '+(i+1); x.first_air_date = '2020-01-01'; }
          else  { x.title = 'Film '+(i+1); x.release_date = '2020-01-01'; }
          return x;
        });
        return { results:lot, total_pages:5, total_results:100, page:1 };
      }
      return { results:[] };
    };

    const T = (nom) => ({ nom, annee:2015, media:'film' });
    const INVENTE = [T('Un Film Qui N Existe Pas'), T('Autre Titre Inventé')];
    const envie = () => ({ titres:['Ocean’s Eleven','Kingsman : Services secrets',
        'Hunt for the Wilderpeople','Les Goonies','Chef','Paddington 2'].map(T),
      question:{ texte:'Plutôt malin, ou plutôt bête et joyeux ?',
                 options:['Malin','Bête et joyeux','Les deux à la fois'] } });
    const filtres = f => ({ mode:'filtres', filtres:f });

    window.sbFetch = async (chemin, o2)=>{
      if(chemin !== '/functions/v1/ia') return [];
      const corps = JSON.parse((o2 && o2.body) || '{}');
      window.__ia.push(corps);
      window.__enVol++;
      try{
        await passer('ia');
        /* Une porte par phrase : choisir laquelle des deux réponses arrive
           la première. */
        await passer('ia:' + String((corps.params || {}).phrase || ''));
        await passer(corps.tache);
        const p = corps.params || {};
        const s = String(p.phrase || '').toLowerCase();
        const interp = corps.tache === 'interpreter_recherche';
        if(o.panne) return { indisponible:true };
        /* Cas 17 et 18. */
        if(/muet sur adn/.test(s)) return p.aiguillage ? filtres({ plateformes:['adn'] }) : { indisponible:true };
        if(/animé sur adn/.test(s)) return p.aiguillage ? filtres({ famille:'anime', plateformes:['adn'] }) : envie();
        if(/sur adn/.test(s)) return p.aiguillage ? filtres({ plateformes:['adn'] }) : envie();
        if(s === 'de l\'action' && p.aiguillage) return filtres({ genres:['action'] });
        /* Cas 8 : le dialogue ne nomme que de l'inventé. */
        if(/brume/.test(s)){
          if(!interp) return { titres:INVENTE, question:envie().question };
          if(/filtrable/.test(s)) return filtres({ famille:'film', genres:['comedie'] });
          if(/muet/.test(s)) return filtres({});
          return { indisponible:true };
        }
        /* Cas 6 et 7 : l'aiguillage se trompe, le second appel (sans lui) répond. */
        if(/zorglub/.test(s)) return p.aiguillage ? filtres({ personnes:['Zorglub Introuvable'] }) : envie();
        if(/barnabé/.test(s)) return p.aiguillage ? filtres({ famille:'film', personnes:['Barnabé Inconnu'] }) : envie();
        if(/chimère/.test(s)) return p.aiguillage ? { mode:'titre', titres:INVENTE } : envie();
        if(p.aiguillage){
          if(/série.*will smith/.test(s)) return filtres({ famille:'serie', personnes:['Will Smith'] });
          if(/will smith/.test(s)) return filtres({ famille:'film', genres:['action'], personnes:['Will Smith'] });
          if(/courtier/.test(s)) return { mode:'titre', titres:[
            T('Le Loup de Wall Street'), T('Un Film Qui N Existe Pas'), T('Blow'), T('Catch Me If You Can') ] };
          if(/action et d'aventure/.test(s))
            return filtres({ famille:'film', genres:['action','aventure'], genres_et:true });
          /* Un modèle peut très bien ne pas nommer de famille. */
          if(/que des comédies/.test(s)) return filtres({ genres:['comedie'] });
        }
        return envie();
      } finally { window.__enVol--; }
    };

    db.auth = { token:'x', uid:'moi' };
    db.sync = { url:'https://exemple.supabase.co', key:'cle' };
    partage.suivis = []; partage.abonnes = []; partage.charge = true;
    conseils = { recues:[], envoyees:[], charge:true };
    db.notifLus = {};
    db.gouts.ia = { decouvrir:true, recherche: !o.iaCoupee };
    db.gouts.exclus = [];

    window.__ecran = ()=>{
      const r = etatRech();
      const b = document.querySelector('.qbar');
      const i = document.getElementById('q');
      const res = document.getElementById('rres');
      const txt = s => [...document.querySelectorAll(s)].map(e => e.textContent.trim().replace(/\s+/g, ' '));
      return {
        violette: !!(b && b.classList.contains('qiaon')), bouton: !!document.querySelector('.qia'),
        champ: i ? i.value : null, barreCherche: !!(b && b.classList.contains('qcherche')),
        rres: res ? res.innerText.trim().replace(/\n+/g, ' | ') : null,
        titres: txt('#rres .rang3 .jqnom'), question: txt('#rres .nvqt')[0] || null,
        squelettes: document.querySelectorAll('#rres .nvsq').length,
        pilules: txt('#rres .rpils .rmot'), carte: txt('#rres .rciac')[0] || null,
        petites: txt('#rres .rciap'), boutons: txt('#rres button'),
        fam: r.fam, q: r.q, envie: r.envie, dialogue: !!r.envieD,
        personnes: (r.personnes || []).map(x => x.id), genres: listeRech('genre'), genreEt: !!r.genreEt,
        toasts: window.__toasts.slice(), ia: window.__ia.length,
        taches: window.__ia.map(c => c.tache + (c.params.aiguillage ? '+aiguillage' : ''))
      };
    };
  }, opts || {});
  await page.evaluate(()=> go('search', {}));
  await page.waitForSelector('#q');
  await calme(page);
  if(!(opts && opts.iaCoupee)){
    await page.click('.qia');
    await page.waitForSelector('.qbar.qiaon');
  }
  return { ctx, page, erreurs };
}

/* On attend l'ÉTAT, pas un délai : rien en vol, rien qui charge. Le court délai
   final laisse la ligne « compris » finir sa durée minimale. Une attente qui
   n'aboutit pas n'est pas une erreur du test : l'assertion dira ce qui reste. */
async function calme(page){
  await page.waitForTimeout(150);
  await page.waitForFunction(()=> window.__enVol === 0 && !envieDialEnCours && !interpEnCoursIA &&
    !etatRech().loading && !etatRech().qloading && !etatRech().iaStatut,
    null, { timeout:6000 }).catch(()=>{});
  await page.waitForTimeout(400);
}
async function taper(page, phrase){
  await page.click('#q');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.type(phrase);
  await page.keyboard.press('Enter');
}
async function valider(page, phrase){ await taper(page, phrase); await calme(page); }
const ecran = page => page.evaluate(()=> __ecran());
async function capture(page, nom){
  if(!CAPTURES) return;
  fs.mkdirSync(CAPTURES, { recursive:true });
  await page.screenshot({ path:path.join(CAPTURES, nom + '.png') });
}
const attendPorte = (page, nom) =>
  page.waitForFunction(n => window.__portes[n] && window.__portes[n].attend, nom, { timeout:6000 });

/* ----------------------------------- cas --------------------------------- */
let nav;
async function cas(nom, opts, corps){
  titre(nom);
  const d = await ouvrir(nav, opts);
  try{ await corps(d.page); }
  catch(e){ ok(false, 'le cas s\'est interrompu : ' + e.message.split('\n')[0]); }
  ok(!d.erreurs.length, 'aucune erreur JavaScript' + (d.erreurs.length ? ' : ' + d.erreurs.join(' / ') : ''));
  await d.ctx.close();
}

(async ()=>{
  nav = await chromium.launch();

  await cas('1. « ' + ENVIE + ' » → le dialogue', {}, async page=>{
    await valider(page, ENVIE);
    const e = await ecran(page);
    await capture(page, '1-envie');
    ok(e.ia === 1 && e.taches[0] === 'envie_dialogue+aiguillage', '1 appel IA (' + e.taches.join(', ') + ')');
    ok(e.titres.length === 6, 'les titres sont à l\'écran (' + e.titres.join(', ') + ')');
    ok(!!e.question, 'la question est à l\'écran : « ' + e.question + ' »');
    ok(e.violette && e.champ === ENVIE, 'la barre reste violette avec la phrase (« ' + e.champ + ' »)');
    ok(!e.barreCherche, 'le liseré d\'attente est éteint');
  });

  await cas('2. « ' + SMITH + ' »', {}, async page=>{
    await valider(page, SMITH);
    const e = await ecran(page);
    await capture(page, '2-will-smith');
    ok(e.ia === 1 && e.taches[0] === 'envie_dialogue+aiguillage', '1 appel IA, aiguillage demandé (' + e.taches.join(', ') + ')');
    ok(!e.dialogue && !e.question, 'plus de dialogue');
    ok(e.pilules.some(p => /avec Will Smith/.test(p)), 'pilule visible (' + e.pilules.join(' · ') + ')');
    ok(e.fam === 'film', 'famille Films (' + e.fam + ')');
    ok(e.champ === '' && e.q === '', 'la barre est vidée (champ « ' + e.champ + ' »)');
    ok(e.violette, 'la barre reste en mode ✦');
    const wp = await page.evaluate(()=> window.__tmdb.filter(a => a.chemin === '/discover/movie' &&
      String(a.params.with_people) === '2888').length);
    ok(wp > 0, '/discover/movie porte with_people=2888 (' + wp + ' requête(s))');
    await page.click('#rres .rmot.gens');
    await calme(page);
    const f = await ecran(page);
    ok(!f.personnes.length && !f.pilules.some(p => /Will Smith/.test(p)),
       'un clic sur la pilule la retire de l\'écran ET de r.personnes (' + f.personnes.length + ')');
  });

  await cas('3. « ' + LOUP + ' »', {}, async page=>{
    await valider(page, LOUP);
    const e = await ecran(page);
    await capture(page, '3-loup');
    ok(e.ia === 1, '1 appel IA (' + e.taches.join(', ') + ')');
    ok(/C.est celui-là \?.*Le Loup de Wall Street/.test(e.carte || ''), 'carte : « ' + e.carte + ' »');
    ok(e.petites.join(',') === 'Blow,Catch Me If You Can', 'les autres en petit (' + e.petites.join(', ') + ')');
    ok(!/N Existe Pas/.test(e.rres), 'le titre inventé n\'apparaît pas');
    ok(!e.dialogue && e.champ === '', 'pas de dialogue, barre vidée');
  });

  await cas('4. « ' + ET + ' »', {}, async page=>{
    await valider(page, ET);
    const e = await ecran(page);
    await capture(page, '4-action-et-aventure');
    ok(e.ia === 1, '1 appel IA (' + e.taches.join(', ') + ')');
    ok(e.genres.includes('Action') && e.genres.includes('Aventure'), 'les deux genres (' + e.genres.join(', ') + ')');
    ok(e.genreEt, 'r.genreEt est vrai');
    ok(e.pilules.some(p => /action ET aventure/.test(p)), 'la pilule dit « action ET aventure » (' + e.pilules.join(' · ') + ')');
    await page.click('#rres .rmot.vide');           // « ＋ affiner »
    await page.waitForSelector('.fseg');
    const on = await page.evaluate(()=> [...document.querySelectorAll('.fseg .fsegb.on')].map(x => x.textContent.trim()));
    ok(on.join() === 'Les deux', 'feuille Filtres, section Genre : « Les deux » est allumé (' + on.join() + ')');
    await page.waitForTimeout(500);
    await capture(page, '4-action-et-aventure-feuille');
  });

  await cas('5. « ' + SERIE + ' » → Films (B3)', {}, async page=>{
    await valider(page, SERIE);
    const e = await ecran(page);
    ok(e.ia === 1, '1 appel IA');
    ok(e.fam === 'film', 'famille Films (' + e.fam + ')');
    ok(e.personnes[0] === 2888 && e.pilules.some(p => /avec Will Smith/.test(p)), 'la personne est posée');
    ok(e.toasts.some(t => /sur les films/.test(t)), 'le toast le dit (' + e.toasts.join(' / ') + ')');
    const tv = await page.evaluate(()=> window.__tmdb.filter(a => a.chemin === '/discover/tv' && a.params.with_people).length);
    ok(tv === 0, 'aucun with_people sur /discover/tv');
  });

  const trompe = async (page, phrase) => {
    await valider(page, phrase);
    const e = await ecran(page);
    ok(e.taches.join() === 'envie_dialogue+aiguillage,envie_dialogue', 'deux appels, le second SANS aiguillage (' + e.taches.join(', ') + ')');
    ok(e.titres.length === 6 && !!e.question, 'titres et question à l\'écran (' + e.titres.length + ')');
    ok(!e.toasts.some(t => /Pas compris/.test(t)), 'aucun toast « Pas compris » (' + (e.toasts.join(' / ') || 'aucun toast') + ')');
    ok(e.violette && e.champ === phrase, 'la barre violette garde la phrase (« ' + e.champ + ' »)');
  };
  await cas('6. aiguillage trompé : une personne introuvable, seule', {}, p => trompe(p, 'les films de Zorglub'));
  await cas('6 bis. même chose, mais le modèle ajoute famille:film', {}, async page=>{
    await valider(page, 'un film avec Barnabé');
    const e = await ecran(page);
    await capture(page, '6bis-personne-perdue');
    note('pilules : ' + e.pilules.join(' · ') + ' — toasts : ' + e.toasts.join(' / ') + ' — champ « ' + e.champ + ' »');
    ok(e.titres.length === 6 && e.dialogue, 'la personne introuvable ne disparaît pas en silence : retour au dialogue (' + e.taches.join(', ') + ')');
  });
  await cas('7. aiguillage trompé : œuvre inexistante', {}, p => trompe(p, 'le film de la chimère'));

  await cas('8a. envie sans un seul titre réel → l\'interprète pose des filtres', {}, async page=>{
    const ph = 'brume filtrable';
    await valider(page, ph);
    const e = await ecran(page);
    ok(e.taches.join() === 'envie_dialogue+aiguillage,interpreter_recherche', 'interpreter_recherche appelé une fois (' + e.taches.join(', ') + ')');
    ok(!e.dialogue && e.genres.includes('Comédie') && e.pilules.length > 1, 'filtres posés (' + e.pilules.join(' · ') + ')');
    ok(e.champ === '', 'barre vidée');
  });
  for(const [lib, ph] of [['8b. … il ne comprend rien (filtres vides)', 'brume muet'],
                          ['8c. … il est indisponible', 'brume sourd']]){
    await cas(lib, {}, async page=>{
      await valider(page, ph);
      const e = await ecran(page);
      ok(e.taches.filter(t => t === 'interpreter_recherche').length === 1 && e.ia === 2, 'interpreter_recherche une fois (' + e.taches.join(', ') + ')');
      ok(e.champ === ph && !e.violette && e.titres.includes('Résultat texte'), 'recherche de texte, phrase dans la barre (« ' + e.champ + ' », ' + e.titres.join() + ')');
      ok(!e.toasts.length, 'aucun message (' + e.toasts.join(' / ') + ')');
    });
  }

  await cas('9. relais indisponible', { panne:true }, async page=>{
    await valider(page, ENVIE);
    const e = await ecran(page);
    ok(e.ia === 1, '1 seul appel (' + e.ia + ')');
    ok(!e.dialogue && !e.violette && e.champ === ENVIE && e.titres.includes('Résultat texte'), 'recherche de texte (' + e.titres.join() + ')');
    ok(!e.toasts.length && !/erreur|indisponible/i.test(e.rres), 'aucun message d\'erreur');
  });

  await cas('10. IA de la Recherche coupée', { iaCoupee:true }, async page=>{
    for(const ph of [ENVIE, SMITH]){
      await valider(page, ph);
      const e = await ecran(page);
      ok(e.ia === 0 && !e.bouton, '0 appel, pas de bouton ✦');
      ok(e.champ === ph && e.titres.includes('Résultat texte') && !e.toasts.length, 'recherche de texte sans message');
    }
  });

  /* 11. Le ✦ s'éteint d'un VRAI clic pendant que la réponse est retenue. */
  for(const [lib, ph] of [['11a. ✦ éteint avant la réponse (envie)', ENVIE],
                          ['11b. … (filtres)', SMITH], ['11c. … (titre)', LOUP]]){
    await cas(lib, {}, async page=>{
      await page.evaluate(()=> __fermer('ia'));
      await taper(page, ph);
      await attendPorte(page, 'ia');
      await page.click('.qia');
      await page.waitForTimeout(300);
      const avant = await ecran(page);
      await page.evaluate(()=> __ouvrir('ia'));
      await calme(page);
      const e = await ecran(page);
      ok(!e.violette && !e.dialogue && !e.carte && !e.question && !e.personnes.length && !e.genres.length,
         'la réponse n\'écrit rien (pilules : ' + e.pilules.join(' · ') + ')');
      ok(e.champ === ph && e.rres === avant.rres, 'barre et #rres inchangés');
    });
  }
  for(const [lib, apres] of [['11d. ✦ éteint pendant la VÉRIFICATION TMDB (réponse IA déjà là)', null],
                             ['11e. autre phrase validée pendant la vérification TMDB', ENVIE]]){
    await cas(lib, {}, async page=>{
      await page.evaluate(()=> __fermer('personne'));
      await taper(page, SMITH);
      await attendPorte(page, 'personne');
      if(apres) await taper(page, apres); else await page.click('.qia');
      await page.waitForTimeout(300);
      await page.evaluate(()=> __ouvrir('personne'));
      await calme(page);
      const e = await ecran(page);
      await capture(page, lib.slice(0, 3));
      note('après : appels ' + e.ia + ', champ « ' + e.champ + ' », squelettes ' + e.squelettes +
           ', personnes [' + e.personnes + '], toasts ' + (e.toasts.join(' / ') || 'aucun'));
      ok(!e.personnes.length && !e.genres.length, 'la réponse périmée ne pose aucun filtre');
      if(apres) ok(e.titres.length === 6 && !e.squelettes, 'la nouvelle phrase obtient sa réponse (titres ' + e.titres.length + ')');
      else ok(e.champ === SMITH, 'la phrase reste dans la barre');
    });
  }
  await cas('11f. autre phrase validée pendant que le premier appel IA est en vol', {}, async page=>{
    await page.evaluate(()=> __fermer('ia'));
    await taper(page, LOUP);
    await attendPorte(page, 'ia');
    await taper(page, ENVIE);
    await page.waitForTimeout(300);
    await page.evaluate(()=> __ouvrir('ia'));
    await calme(page);
    const e = await ecran(page);
    await capture(page, '11f-seconde-phrase');
    note('après : appels ' + e.ia + ', champ « ' + e.champ + ' », squelettes ' + e.squelettes);
    ok(!e.carte, 'la première réponse n\'écrit rien');
    ok(e.titres.length === 6 && !e.squelettes, 'la seconde phrase obtient sa réponse (titres ' + e.titres.length + ')');
  });

  for(const [lib, ph] of [['12a. même envie deux fois', ENVIE], ['12b. même « Will Smith » deux fois', SMITH],
                          ['12c. même description deux fois', LOUP], ['12d. même « action et aventure » deux fois', ET],
                          ['12e. filtres SANS famille (genre seul), deux fois', 'que des comédies']]){
    await cas(lib, {}, async page=>{
      await valider(page, ph);
      const a = await ecran(page);
      await valider(page, ph);
      const b = await ecran(page);
      ok(a.ia === 1 && b.ia === 1, 'pas de second appel (' + a.ia + ' → ' + b.ia + ' : ' + b.taches.join(', ') + ')');
      if(a.dialogue) ok(b.titres.join() === a.titres.join(), 'même grille');
      else ok(!b.dialogue && b.pilules.join() === a.pilules.join() && b.carte === a.carte,
              'même écran qu\'à la première (dialogue ' + b.dialogue + ', champ « ' + b.champ + ' »)');
    });
  }

  await cas('13. filtres compris, grille à zéro', {}, async page=>{
    await page.evaluate(()=>{ window.__vide = true; });
    await valider(page, SMITH);
    const e = await ecran(page);
    await capture(page, '13-zero-resultat');
    note('#rres : « ' + e.rres + ' »');
    note('boutons : ' + e.boutons.join(' · '));
    ok(!!e.rres, '#rres n\'est pas vide');
    ok(e.pilules.some(p => /Will Smith/.test(p)) && e.boutons.some(b => /Repartir de zéro/.test(b)),
       'une issue est proposée (pilules retirables et « Repartir de zéro »)');
    await page.evaluate(()=>{ window.__vide = false; });
    await page.click('#rres .empty button');
    await calme(page);
    const f = await ecran(page);
    ok(f.titres.length > 0 && !f.personnes.length, '« Repartir de zéro » ramène une grille (' + f.titres.length + ')');
  });

  /* 14. B validée pendant que A est en vol. Les deux ordres d'arrivée. */
  for(const [lib, premiere] of [['14a. B validée pendant A en vol, A répond EN PREMIER', 'A'],
                                ['14b. … B répond en premier, A arrive en retard', 'B']]){
    await cas(lib, {}, async page=>{
      const portes = { A:'ia:' + LOUP, B:'ia:' + ENVIE };
      await page.evaluate(p=>{ __fermer(p.A); __fermer(p.B); }, portes);
      await taper(page, LOUP);
      await attendPorte(page, portes.A);
      await taper(page, ENVIE);
      await page.waitForTimeout(300);
      const parti = await ecran(page);
      ok(parti.ia === 2, 'l\'appel de B est parti sans attendre A (' + parti.ia + ')');
      await page.evaluate(n=> __ouvrir(n), portes[premiere]);
      await page.waitForTimeout(700);
      const milieu = await ecran(page);
      if(premiere === 'A')
        ok(!milieu.carte && milieu.squelettes === 6 && milieu.barreCherche,
           'A n\'écrit rien, B attend toujours, liseré allumé (squelettes ' + milieu.squelettes + ')');
      await page.evaluate(n=> __ouvrir(n), portes[premiere === 'A' ? 'B' : 'A']);
      await calme(page);
      const e = await ecran(page);
      await capture(page, lib.slice(0, 3));
      ok(!e.carte && e.titres.length === 6 && !!e.question && e.champ === ENVIE && e.violette && !e.barreCherche,
         'seule B s\'affiche (' + e.titres.length + ' titres, champ « ' + e.champ + ' »)');
    });
  }

  /* 15. Revalider après un aiguillage trompé : le cache ne doit ni boucler ni
     rappeler. Une boucle sans réseau figerait la page : le délai la trahit. */
  for(const [lib, ph] of [['15a. revalider après le cas 6 (personne introuvable)', 'les films de Zorglub'],
                          ['15b. revalider après le cas 7 (œuvre inexistante)', 'le film de la chimère']]){
    await cas(lib, {}, async page=>{
      await valider(page, ph);
      for(let i = 0; i < 2; i++) await valider(page, ph);
      const e = await Promise.race([ecran(page), new Promise((_, rej)=> setTimeout(()=> rej(new Error('page figée')), 5000))]);
      ok(e.ia === 2, 'deux revalidations, aucun appel de plus (' + e.taches.join(', ') + ')');
      ok(e.titres.length === 6 && !!e.question && !e.squelettes && !e.barreCherche && e.champ === ph,
         'la grille et la question sont là (' + e.titres.length + ')');
    });
  }

  /* 16. Le secours (interprète, après une envie sans titre réel) est un second
     temps d'attente : mêmes gestes, mêmes exigences qu'au cas 11. */
  for(const [lib, apres] of [['16a. ✦ éteint pendant le secours interpreter_recherche', null],
                             ['16b. autre phrase validée pendant le secours', ENVIE]]){
    await cas(lib, {}, async page=>{
      await page.evaluate(()=> __fermer('interpreter_recherche'));
      await taper(page, 'brume filtrable');
      await attendPorte(page, 'interpreter_recherche');
      if(apres) await taper(page, apres);
      else { await page.click('.qia'); await taper(page, 'un titre tapé ensuite'); }
      await page.waitForTimeout(700);
      await page.evaluate(()=> __ouvrir('interpreter_recherche'));
      await calme(page);
      const e = await ecran(page);
      await capture(page, lib.slice(0, 3));
      note('après : champ « ' + e.champ + ' », violette ' + e.violette + ', dialogue ' + e.dialogue +
           ', titres ' + e.titres.length + ', toasts ' + (e.toasts.join(' / ') || 'aucun'));
      ok(!e.genres.length, 'aucun filtre posé par la réponse périmée');
      ok(e.champ === (apres || 'un titre tapé ensuite'), 'la barre garde ce qui a été saisi après (« ' + e.champ + ' »)');
      if(apres) ok(e.violette && e.titres.length === 6, 'la nouvelle phrase reste affichée en mode ✦');
    });
  }

  /* 17. Une plateforme que la personne n'a pas déclarée ne se pose pas : la
     phrase ne doit pas partir avec elle. */
  for(const [lib, ph] of [['17a. « un truc sur ADN », plateforme non déclarée', 'un truc sur ADN'],
                          ['17b. … le modèle ajoute famille:anime', 'un animé sur ADN'],
                          ['17c. … et le second appel est indisponible', 'un truc muet sur ADN']]){
    await cas(lib, {}, async page=>{
      await valider(page, ph);
      const e = await ecran(page);
      await capture(page, lib.slice(0, 3));
      note('appels ' + e.taches.join(', ') + ' — champ « ' + e.champ + ' », pilules [' + e.pilules.join(' · ') +
           '], toasts ' + (e.toasts.join(' / ') || 'aucun'));
      ok(e.champ === ph && e.q === ph, 'la phrase reste dans la barre (« ' + e.champ + ' »)');
      ok(e.titres.length > 0 && !e.squelettes, 'l\'écran montre quelque chose (' + e.titres.length + ' titres)');
    });
  }

  await cas('18. « de l\'action » validée deux fois (genre déjà posé)', {}, async page=>{
    await valider(page, 'de l\'action');
    const a = await ecran(page);
    await valider(page, 'de l\'action');
    const b = await ecran(page);
    await capture(page, '18-de-l-action-bis');
    ok(a.ia === 1 && b.ia === 1, 'pas de second appel (' + b.taches.join(', ') + ')');
    ok(a.genres.join() === 'Action' && b.genres.join() === 'Action', 'le genre reste posé, sans être décoché (' + b.genres.join() + ')');
    ok(a.titres.length > 0 && b.titres.join() === a.titres.join() && !b.dialogue,
       'grille intacte (' + a.titres.length + ' → ' + b.titres.length + ')');
    ok(!b.toasts.some(t => /Pas compris/.test(t)), 'pas de « Pas compris »');
  });

  /* 19. La réponse arrive alors qu'on est passé sur Découvrir, d'un vrai clic. */
  const ailleurs = async (lib, ph, porte, opts) => cas(lib, opts, async page=>{
    await page.evaluate(n=> __fermer(n), porte);
    await taper(page, ph);
    await attendPorte(page, porte);
    await page.click('#nav .tab:has-text("Découvrir")');
    await page.waitForTimeout(1500);                 // Découvrir finit ses propres rendus
    await page.evaluate(()=>{
      window.__rendus = [];
      const vrai = window.render;
      window.render = function(){
        /* Seuls comptent les rendus demandés par la Recherche ou par l'IA. */
        const pile = new Error().stack.split('\n').slice(2).filter(l => /app-1[24]/.test(l));
        if(view !== 'search' && pile.length) window.__rendus.push(pile[0].trim());
        return vrai.apply(this, arguments);
      };
      window.__toasts.length = 0;
    });
    await page.evaluate(n=> __ouvrir(n), porte);
    await page.waitForTimeout(2000);
    const la = await page.evaluate(()=> ({ vue:view, rendus:window.__rendus, toasts:window.__toasts.slice() }));
    ok(la.vue === 'discover', 'on reste sur Découvrir (' + la.vue + ')');
    ok(!la.rendus.length, 'aucun render() de la Recherche (' + (la.rendus.join(' ; ') || '0') + ')');
    ok(!la.toasts.length, 'aucun toast (' + (la.toasts.join(' / ') || '0') + ')');
    /* Depuis un onglet, le seul retour est la barre d'onglets. */
    await page.click('#nav .tab:has-text("Recherche")');
    await calme(page);
    const e = await ecran(page);
    await capture(page, lib.split('.')[0]);
    note('retour : champ « ' + e.champ + ' », violette ' + e.violette + ', dialogue ' + e.dialogue + ', titres ' +
         e.titres.length + ', carte ' + !!e.carte + ', pilules [' + e.pilules.join(' · ') + '], squelettes ' + e.squelettes);
    ok(e.champ === e.q && e.violette === e.envie && !e.barreCherche, 'la barre dit la même chose que l\'état');
    ok(!e.squelettes && !/Je lis|On cherche/.test(e.rres) && (e.titres.length > 0 || !!e.carte),
       '#rres montre un écran terminé (titres ' + e.titres.length + ')');
  });
  await ailleurs('19a. parti sur Découvrir : filtres', SMITH, 'ia:' + SMITH, {});
  await ailleurs('19b. … carte « C\'est celui-là ? »', LOUP, 'ia:' + LOUP, {});
  await ailleurs('19c. … envie', ENVIE, 'ia:' + ENVIE, {});
  await ailleurs('19d. … pendant la vérification TMDB', SMITH, 'personne', {});
  await ailleurs('19e. … pendant le secours, indisponible', 'brume sourd', 'interpreter_recherche', {});
  await ailleurs('19f. … relais indisponible', ENVIE, 'ia:' + ENVIE, { panne:true });

  /* Pas de départ par ← à jouer ici : tant que la réponse est attendue il n'y a
     que des squelettes, rien à ouvrir d'où revenir. */

  /* 20. On retape pendant l'attente, sans valider : ce texte est à la personne. */
  for(const [lib, ph, porte] of [['20a. texte tapé pendant l\'attente de filtres', SMITH, 'ia:' + SMITH],
                                 ['20b. … pendant la résolution TMDB de la personne', SMITH, 'personne'],
                                 ['20c. … pendant l\'attente d\'une carte', LOUP, 'ia:' + LOUP]]){
    await cas(lib, {}, async page=>{
      await page.evaluate(n=> __fermer(n), porte);
      await taper(page, ph);
      await attendPorte(page, porte);
      await page.click('#q');
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
      await page.keyboard.type('matr');
      const foyerAvant = await page.evaluate(()=> document.activeElement && document.activeElement.id);
      await page.evaluate(n=> __ouvrir(n), porte);
      await calme(page);
      const e = await ecran(page);
      const foyer = await page.evaluate(()=> document.activeElement && document.activeElement.id);
      await capture(page, lib.slice(0, 3));
      note('pilules [' + e.pilules.join(' · ') + '], carte ' + !!e.carte + ', curseur dans la barre avant la réponse : ' + (foyerAvant === 'q') + ', après : ' + (foyer === 'q'));
      ok(e.champ === 'matr' && e.q === 'matr', 'le texte tapé n\'est pas effacé (« ' + e.champ + ' »)');
      ok(e.pilules.some(p => /Will Smith/.test(p)) || !!e.carte, 'la réponse attendue est tout de même à l\'écran');
    });
  }

  await nav.close();
  console.log(soucis ? '\nÉCHEC — ' + soucis + ' problème(s)' : '\nTout est vert.');
  process.exit(soucis ? 1 : 0);
})();
