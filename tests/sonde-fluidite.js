/* ==========================================================================
   SONDE DE FLUIDITÉ — lot FLUIDITE-A (05/12/2026)
   --------------------------------------------------------------------------
   Elle n'est PAS lancée par `tests/lance-tests.js`, pour la même raison que
   `sonde-lot-a.js` : elle pilote un VRAI navigateur, bride le processeur, et
   son but n'est pas de dire vrai/faux mais de produire des CHIFFRES.

       python3 -m http.server 8099        # depuis la racine du dépôt
       node tests/sonde-fluidite.js       # dans un autre terminal

   Options :
       BASE=http://localhost:8099   l'origine servie (défaut : celle-ci)
       BRIDE=4                      facteur de bridage CPU (défaut : 4)
       TOURS=5                      nombre de tours par mesure (défaut : 5)
       CAPTURES=1                   écrit les captures d'écran dans tests/

   POURQUOI PLUSIEURS TOURS ET UNE MÉDIANE. Leçon du 01/09 : le serveur
   `python3 -m http.server` est mono-thread et se fatigue, et un seul tour
   confond le bruit avec un gain. On fait donc TOURS tours de chaque mesure,
   on jette le premier (chargement des images, caches froids) et on garde la
   MÉDIANE des autres — pas la moyenne, qu'un seul tour aberrant déplace.

   CE QUE CETTE SONDE NE PROUVE PAS. Elle tourne sur un portable, sur une base
   RECONSTITUÉE (`base-synthetique.js`), avec un bridage CPU qui n'est pas un
   iPhone. Aucun chiffre d'ici n'est un chiffre d'iPhone, et on ne le présente
   pas comme tel. Elle sert à comparer AVANT et APRÈS sur la même machine, dans
   le même tour de main — c'est tout ce qu'on lui demande, et c'est ce qui
   permet de retirer un correctif sans gain.
   ========================================================================== */

'use strict';

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { construire } = require('./base-synthetique.js');

const BASE = process.env.BASE || 'http://localhost:8099';
const BRIDE = Number(process.env.BRIDE || 4);
const TOURS = Number(process.env.TOURS || 5);
const CAPTURES = process.env.CAPTURES === '1';
const ICI = __dirname;

/* La médiane, et le nombre de tours gardés : un chiffre sans son effectif ne
   se relit pas trois semaines plus tard. */
function mediane(xs){
  const l = xs.filter(x => typeof x === 'number' && isFinite(x)).sort((a, b) => a - b);
  if(!l.length) return null;
  const m = Math.floor(l.length / 2);
  const v = l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2;
  return Math.round(v * 10) / 10;
}
function etendue(xs){
  const l = xs.filter(x => typeof x === 'number' && isFinite(x)).sort((a, b) => a - b);
  if(!l.length) return null;
  return [Math.round(l[0] * 10) / 10, Math.round(l[l.length - 1] * 10) / 10];
}

(async () => {
  /* --- 1. LA BASE DE MESURE, construite une fois --- */
  const { db, stats } = construire();
  const json = JSON.stringify(db);

  const nav = await chromium.launch();
  /* `hasTouch` N'EST PAS UN DÉTAIL DE CONFORT. Le geste de retour est câblé sur
     `touchstart`/`touchmove` (app-02, `swipeBack`) : sans contexte tactile, les
     événements synthétiques sont refusés et le geste ne part jamais. On
     mesurerait alors la flèche en croyant mesurer le balayage — le piège exact
     du 25/10, un décor qui raccourcit le geste qu'il prétend éprouver. */
  const page = await nav.newPage({
    viewport: { width: 390, height: 844 },      // iPhone 14/15, le cadre réel
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true
  });

  const erreurs = [];
  let refusAttendus = 0;
  page.on('pageerror', e => erreurs.push('PAGE: ' + e.message));
  page.on('console', m => {
    if(m.type() !== 'error') return;
    /* LES REFUS QU'ON A ORGANISÉS NE SONT PAS DES PANNES. La synchro est
       coupée exprès (plus bas) : chaque refus produit un `ERR_FAILED` dans la
       console, et il y en avait 146 au premier lancement — de quoi noyer la
       seule chose que cette liste doit montrer, une vraie exception. On les
       écarte en les COMPTANT, jamais en les masquant. */
    if(/net::ERR_FAILED|net::ERR_ABORTED|Failed to load resource/.test(m.text())){
      refusAttendus++; return;
    }
    erreurs.push('CONSOLE: ' + m.text());
  });

  /* LE RÉSEAU NE SORT PAS DE CETTE MACHINE, mais il RÉPOND — et la nuance est
     tout ce qui sépare une mesure d'un décor qui se félicite.

     Premier essai, tout bloqué : Découvrir rendait 844 px (l'écran vide) et les
     trois mesures de retour donnaient un écart de 0 px. Parfait, et sans
     aucune valeur : le défaut A4 EST l'arrivée tardive du contenu, qu'un écran
     vide ne peut pas produire. On sert donc le relais `tmdb` sur place
     (`faux-tmdb.js`), AVEC UNE LATENCE : c'est elle, et elle seule, qui
     fabrique l'écart entre le moment où l'on restaure la position et le moment
     où la page atteint sa hauteur définitive.

     La synchro, elle, reste refusée : elle n'apporte rien à une mesure de
     fluidité et ferait écrire 2,19 Mo au serveur de production. */
  const { repondre } = require('./faux-tmdb.js');
  const LATENCE = Number(process.env.LATENCE || 260);
  let appelsTmdb = 0, appelsServeur = 0, imagesServies = 0;

  /* L'ORDRE DE CES DEUX RÈGLES N'EST PAS DÉCORATIF. Playwright essaie les
     gestionnaires dans l'ordre INVERSE de leur déclaration : le dernier posé
     passe en premier. La règle large est donc écrite AVANT la règle précise,
     pour que la précise gagne. Posées dans l'autre sens — ce qui était le
     premier état de ce fichier — le `abort` de l'origine Supabase avalait les
     appels `tmdb` : la sonde annonçait `tmdbServis: 0` et Découvrir restait à
     844 px, c'est-à-dire vide, exactement le décor qu'on cherchait à sortir. */
  await page.route('**://*.supabase.co/**', r => { appelsServeur++; return r.abort(); });

  await page.route('**/functions/v1/tmdb**', async r => {
    appelsTmdb++;
    const u = new URL(r.request().url());
    const chemin = u.searchParams.get('path') || '';
    const params = {};
    u.searchParams.forEach((v, k) => { if(k !== 'path') params[k] = v; });
    await new Promise(res => setTimeout(res, LATENCE));
    return r.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(repondre(chemin, params))
    });
  });

  /* LES IMAGES SONT SERVIES ICI, PAS BLOQUÉES — et la nuance est tout l'enjeu.
     Les refuser supprimerait les boîtes d'image de la mise en page, donc
     précisément le coût que A8 attaque et l'ordre de chargement que A13
     change : on mesurerait un écran qui n'existe pas. On répond donc à chaque
     affiche, instantanément et hors réseau.

     CE QUE ÇA SOUS-ESTIME, à dire plutôt qu'à cacher : une vignette d'1 px ne
     coûte pas le décodage d'une vraie affiche de 342 px. Le coût de MISE EN
     PAGE est juste (c'est `aspect-ratio` et les tailles fixes du CSS qui
     donnent la boîte, pas le fichier), le coût de DÉCODAGE est minoré. Les
     deux côtés d'un correctif le sont pareil, donc la comparaison tient ;
     un chiffre absolu de FPS, non. */
  /* Une vraie image, et pas un octet de moins. Le premier bouchon de ce fichier
     était un JPEG fabriqué à la main qui NE SE DÉCODAIT PAS : les captures
     montraient l'icône d'image cassée à la place du hero, et toutes les
     mesures tournaient donc sur une page sans aucune image décodée. Un PNG
     2×3 gris, fabriqué et vérifié, coûte le même rien et se décode. */
  const PIXEL = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGPQ0DEBIgYUCgAh' +
    'RQMxptxeLgAAAABJRU5ErkJggg==', 'base64');
  await page.route('**://image.tmdb.org/**', r => {
    imagesServies++;
    return r.fulfill({ status: 200, contentType: 'image/png', body: PIXEL });
  });

  /* Le relevé du démarrage doit être posé AVANT que le premier script tourne :
     `body.booting` est retiré à la fin de `boot()` (app-08:625), et c'est ça,
     « le premier écran utile ». Un observateur installé après coup l'aurait
     déjà manqué. */
  await page.addInitScript(() => {
    window.__fl = { bootMs: null, renders: 0 };
    const obs = new MutationObserver(() => {
      if(document.body && !document.body.classList.contains('booting')){
        if(window.__fl.bootMs === null) window.__fl.bootMs = performance.now();
        obs.disconnect();
      }
    });
    document.addEventListener('readystatechange', () => {
      if(document.body) obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    });
  });

  /* --- 2. SEMER LA BASE, PAR LE CHEMIN RÉEL ---
     On charge l'app à vide, on pose la base en mémoire, on appelle `writeNow()`
     — la vraie fonction d'écriture — puis on RECHARGE. Au rechargement,
     `loadDB()` relit IndexedDB comme sur un téléphone : on mesure le démarrage
     de l'app telle qu'elle est, pas d'un décor. */
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  const semis = await page.evaluate(async (txt) => {
    const brut = JSON.parse(txt);
    Object.keys(brut).forEach(k => { db[k] = brut[k]; });
    const t0 = performance.now();
    let leve = null;
    try{ await writeNow(); }catch(e){ leve = String(e && e.message || e); }
    /* CE QUE LE LOT DOIT SAVOIR AVANT DE CORRIGER A1 ET A2 : à cette taille,
       est-ce que le miroir localStorage ABOUTIT, ou est-ce qu'il dépasse le
       quota et part au `catch` ? Les deux cas ne coûtent pas la même chose, et
       l'audit suppose une écriture qui réussit. On vérifie. */
    let quotaLS = null;
    try{ localStorage.setItem('__sonde__', txt); localStorage.removeItem('__sonde__'); quotaLS = 'ok'; }
    catch(e){ quotaLS = 'refusé: ' + (e && e.name || 'erreur'); }
    return { ecritureMs: Math.round(performance.now() - t0), leve: leve,
             mode: typeof storageMode !== 'undefined' ? storageMode : '?',
             quotaLS: quotaLS, octetsTexte: txt.length };
  }, json);

  /* --- 3. LE BRIDAGE CPU, par CDP --- */
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: BRIDE });

  const R = { bride: BRIDE, tours: TOURS, base: stats, semis: semis, mesures: {} };

  /* --- 4. LE DÉMARRAGE → PREMIER ÉCRAN UTILE ---
     TOURS rechargements complets. Le premier est jeté : il paye le cache HTTP
     froid, qui n'a rien à voir avec ce qu'on corrige. */
  {
    const xs = [];
    for(let i = 0; i < TOURS; i++){
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => window.__fl && window.__fl.bootMs !== null, null, { timeout: 60000 });
      xs.push(await page.evaluate(() => window.__fl.bootMs));
    }
    R.mesures.demarrage = { tous: xs.map(x => Math.round(x)), mediane: mediane(xs.slice(1)), etendue: etendue(xs.slice(1)) };
  }

  /* --- 4 bis. LA SAUVEGARDE — `writeNow()`, le passage obligé de A1/A2/A5
     Les trois points de l'audit qui parlent de stockage attaquent tous la même
     fonction. On la mesure donc directement, sur la base chargée, plutôt que de
     déduire son coût d'un démarrage où elle est noyée.

     ET ON RELÈVE SI LE MIROIR `localStorage` ABOUTIT. L'audit suppose « une
     écriture localStorage synchrone » de 3,65 Mo ; à cette taille, le quota
     d'une origine est dépassé et l'écriture est REFUSÉE. Ce n'est pas un
     détail : si elle est refusée, le `JSON.stringify` qui la précède n'a plus
     qu'un seul usage — nourrir le `JSON.parse` que A2 veut supprimer. */
  {
    const xs = [], detail = [];
    for(let i = 0; i < TOURS; i++){
      const v = await page.evaluate(async () => {
        const t0 = performance.now();
        let leve = null;
        try{ await writeNow(); }catch(e){ leve = String(e && e.message || e); }
        const dt = performance.now() - t0;
        /* Les trois temps séparément, pour savoir lequel on paye. */
        const t1 = performance.now(); const txt = JSON.stringify(db);
        const tStringify = performance.now() - t1;
        const t2 = performance.now(); let okLS = true;
        try{ localStorage.setItem('__m__', txt); localStorage.removeItem('__m__'); }
        catch(e){ okLS = false; }
        const tLS = performance.now() - t2;
        const t3 = performance.now(); JSON.parse(txt);
        const tParse = performance.now() - t3;
        return { total: dt, leve: leve, stringifyMs: tStringify,
                 localStorageMs: tLS, localStorageAbouti: okLS, parseMs: tParse,
                 mode: typeof storageMode !== 'undefined' ? storageMode : '?' };
      });
      xs.push(v.total); detail.push(v);
    }
    const d0 = detail[detail.length - 1];
    R.mesures.sauvegarde = {
      totalMs: { tous: xs.map(x => Math.round(x)), mediane: mediane(xs.slice(1)), etendue: etendue(xs.slice(1)) },
      stringifyMs: mediane(detail.map(d => d.stringifyMs)),
      localStorageMs: mediane(detail.map(d => d.localStorageMs)),
      localStorageAbouti: d0.localStorageAbouti,
      parseMs: mediane(detail.map(d => d.parseMs)),
      mode: d0.mode, leve: d0.leve
    };
  }

  /* Un helper d'écran : on mesure jusqu'à la fin de la PEINTURE, pas jusqu'à la
     fin de `go()`. Deux `requestAnimationFrame` encadrent le geste — le second
     ne s'exécute qu'après que le navigateur a mis en page et peint ce que le
     premier a produit. Mesurer `go()` seul raterait tout le coût de mise en
     page, qui est précisément ce que A8 attaque. */
  /* IL FAUT CALMER L'APP AVANT DE LA CHRONOMÉTRER, sinon on ne mesure pas elle.
     Premier relevé, sans cette attente : l'entrée sur Découvrir allait de 29 à
     1 577 ms sur cinq tours — un facteur CINQUANTE. Les chiffres ne disaient
     rien du correctif, ils disaient que l'app travaille en fond pendant qu'on
     la mesure : la veille de la bibliothèque à 800 ms, les retours
     opportunistes à 900 ms, le lot quotidien de rafraîchissement de la v117,
     les réponses TMDB à 260 ms de latence. On laisse donc retomber le calme,
     puis on mesure.

     ET ON GARDE LE MINIMUM À CÔTÉ DE LA MÉDIANE. Pour « combien coûte la
     construction de cet écran », le tour le moins perturbé est l'estimation la
     plus juste du coût propre ; la médiane, elle, dit ce que ça donne quand
     l'app vit sa vie. Les deux ensemble se relisent, l'une sans l'autre non. */
  const mesurerEcran = async (geste) => {
    const xs = [];
    for(let i = 0; i < TOURS; i++){
      const v = await page.evaluate(async (src) => {
        go('follow');                                   // on repart toujours du même écran
        /* Le calme : deux fois le plus long des minuteurs de fond. */
        await new Promise(r => setTimeout(r, 1800));
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const t0 = performance.now();
        eval(src);
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        return performance.now() - t0;
      }, geste);
      xs.push(v);
    }
    const gardes = xs.slice(1);
    return {
      tous: xs.map(x => Math.round(x * 10) / 10),
      mediane: mediane(gardes),
      min: gardes.length ? Math.round(Math.min(...gardes) * 10) / 10 : null,
      etendue: etendue(gardes)
    };
  };

  R.mesures.entreeProfil = await mesurerEcran("go('profile')");
  R.mesures.entreeDecouvrir = await mesurerEcran("go('discover')");

  /* --- 5. LA COCHE D'UN ÉPISODE → MAIN LIBRE ---
     On coche sur One Piece, parce que c'est le pire cas réel : 1 088 épisodes
     dans la fiche sous le doigt. « Main libre » = la peinture est finie. */
  {
    const xs = [];
    for(let i = 0; i < TOURS; i++){
      const v = await page.evaluate(async () => {
        go('show', { id: 37854 });
        await new Promise(r => setTimeout(r, 1800));     // le calme, même raison qu'au-dessus
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        /* Un épisode à décocher puis recocher : on mesure le même geste à
           chaque tour, sur une saison déjà entièrement vue. */
        const t0 = performance.now();
        tapEp(37854, 1, 1);
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const dt = performance.now() - t0;
        tapEp(37854, 1, 1);                              // on remet comme avant
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        return dt;
      });
      xs.push(v);
    }
    const gardes = xs.slice(1);
    R.mesures.cocheEpisode = {
      tous: xs.map(x => Math.round(x * 10) / 10),
      mediane: mediane(gardes),
      min: gardes.length ? Math.round(Math.min(...gardes) * 10) / 10 : null,
      etendue: etendue(gardes)
    };
  }

  /* --- 6. LE RETOUR DEPUIS UNE FICHE — LA MESURE QUI COMPTE
     C'est le constat d'Adrien : « quand on scrolle et qu'on fait un retour en
     arrière, ça frise ». On ne mesure donc pas un temps mais une JUSTESSE : la
     position retrouvée est-elle celle qu'on avait quittée ?

     TROIS ÉCRANS × DEUX GESTES. La flèche (`goBack`) et le geste de glissement
     (popstate) ne passent PAS par le même code — le geste peint une couche
     avec son propre `scrollTop` (app-02:1629) avant de rendre par `popstate`.
     Une suite qui ne testerait que la flèche se croirait complète : c'est mot
     pour mot le piège de RETOUR-14. */
  /* ON NE MESURE PAS UN TEMPS, ON MESURE UNE CHRONOLOGIE. Un seul relevé après
     coup dirait « la position est bonne » ou « elle est mauvaise » sans dire
     POURQUOI. Or le défaut décrit par l'audit a une forme très précise : au
     moment où l'on restaure, la page est TROP COURTE, le navigateur plafonne la
     position, et personne ne la remet quand le contenu arrive. Ça ne se voit
     que sur une suite de relevés — hauteur et position ensemble, de l'instant
     du retour jusqu'à la page stabilisée. */
  const retour = async (aller, enfant, geste) => {
    return await page.evaluate(async (a) => {
      const [aller, enfant, geste] = a;
      const H = () => document.documentElement.scrollHeight;

      eval(aller);
      /* ON ATTEND QUE L'ÉCRAN SOIT PLEIN avant de faire défiler. Sans ça on
         ferait défiler une page de 844 px et il n'y aurait rien à restaurer —
         c'est l'erreur du premier essai de cette sonde. */
      const t0 = Date.now();
      while(H() <= innerHeight + 40 && Date.now() - t0 < 6000)
        await new Promise(r => setTimeout(r, 100));
      await new Promise(r => setTimeout(r, 400));

      const haut = Math.max(0, Math.floor((H() - innerHeight) * 0.55));
      window.scrollTo(0, haut);
      await new Promise(r => setTimeout(r, 150));
      const avant = Math.round(window.scrollY);
      const hAvant = H();

      /* L'écran ENFANT dépend du scénario : une fiche qui n'est pas dans la
         bibliothèque (contenu réseau), un acteur (filmographie), une rangée
         dépliée. C'est le paramètre qui change d'un scénario à l'autre. */
      eval(enfant);
      await new Promise(r => setTimeout(r, 600));
      const surLaFiche = typeof view !== 'undefined' ? view : '?';

      if(geste === 'fleche') goBack();
      else history.back();                 // le chemin du glissement : popstate

      /* La chronologie. Les instants sont choisis autour de la latence du faux
         TMDB (260 ms) : avant la réponse, pendant, après. */
      const suite = [];
      for(const attente of [0, 60, 150, 320, 700, 1400]){
        await new Promise(r => setTimeout(r, attente === 0 ? 0 : attente));
        suite.push({ ms: attente, y: Math.round(window.scrollY), h: H() });
      }
      const fin = suite[suite.length - 1];
      return {
        vue: typeof view !== 'undefined' ? view : '?',
        surLaFiche: surLaFiche,
        cible: avant, hauteurAvant: hAvant,
        yFinal: fin.y, hauteurFinale: fin.h,
        ecart: fin.y - avant,
        /* LE DIAGNOSTIC, pas seulement le symptôme : la page était-elle assez
           haute pour porter la position au moment où on l'a restaurée ? */
        tropCourteAuDepart: suite[0].h - innerHeight < avant,
        chronologie: suite
      };
    }, [aller, enfant, geste]);
  };

  /* LES SCÉNARIOS. Les trois premiers sont ceux de l'acceptation du lot
     (Découvrir, Recherche, Mon profil). Les trois suivants existent parce que
     les trois premiers ne mordaient pas : l'audit nomme « vitrine Découvrir,
     fiches, filmographie », et une fiche ou une filmographie ne se restaure
     pas par le même chemin qu'une liste — `FICHES` ne rend la position QU'AU
     retour (app-02:941), et leur contenu arrive du réseau. Si le défaut existe,
     c'est là qu'il doit se voir. */
  const SCENARIOS = [
    ['decouvrir', "go('discover')", "ouvrirTitre(424277, 'movie', 'discover')"],
    ['recherche', "go('search')", "ouvrirTitre(424277, 'movie', 'search')"],
    ['profil', "go('profile')", "ouvrirTitre(424277, 'movie', 'profile')"],
    /* Une FICHE longue déjà en base (One Piece, 1 088 épisodes) dont on ouvre
       un acteur : le retour doit retrouver la position dans la fiche. */
    ['fiche-longue', "go('show', { id: 37854 })", "go('acteur', { id: 7000 })"],
    /* Une FICHE qui n'est PAS en base : tout son contenu arrive du réseau,
       donc sa hauteur bouge après le premier rendu. */
    ['fiche-reseau', "ouvrirTitre(424277, 'movie', 'discover')", "go('acteur', { id: 7001 })"],
    /* Une FILMOGRAPHIE : liste asynchrone, et c'est le cas nommé par l'audit. */
    ['filmographie', "go('acteur', { id: 7000 })", "ouvrirTitre(424277, 'movie', 'acteur')"]
  ];

  R.mesures.retour = {};
  for(const [nom, aller, enfant] of SCENARIOS){
    R.mesures.retour[nom] = {
      fleche: await retour(aller, enfant, 'fleche'),
      geste: await retour(aller, enfant, 'geste')
    };
  }

  /* --- 6 bis. LE BALAYAGE, AVEC UN VRAI DOIGT ET LA COUCHE SOUS LES YEUX
     Les douze cas ci-dessus ne mordent pas : la position finale est juste
     partout, parce que le rendu de retour est servi par les caches et a donc
     sa hauteur définitive tout de suite. Mais ils ne regardent que la position
     FINALE, et le balayage a quelque chose que la flèche n'a pas : une COUCHE
     peinte sous le doigt pendant tout le mouvement (app-02, `preparer`).

     Or cette couche ne restaure sa position que pour les LISTES :

         const y = LISTES[dest] ? (memDefil[cleDefil(dest, cibleParams)] || 0) : 0;

     Pour une FICHE, `y` vaut donc 0 — la couche montre le HAUT de la fiche —
     alors que `go()`, au relâchement, rend bien la position mémorisée puisque
     `revient` est vrai. Les deux gestes raconteraient alors deux histoires
     différentes, ce que la règle de navigation du dépôt interdit, et l'écran
     sauterait à la fin du mouvement. On le mesure plutôt que de le supposer :
     on relève la position de la COUCHE au milieu du geste, et on la compare à
     ce que `go()` rendra. Le cas « retour vers une liste » sert de témoin — s'il
     est juste et que celui de la fiche est faux, le coupable est cette ligne. */
  {
    const balayage = async (aller, enfant, destEstFiche) => {
      await page.evaluate(async (a) => {
        const [aller, enfant] = a;
        const H = () => document.documentElement.scrollHeight;
        eval(aller);
        const t0 = Date.now();
        while(H() <= innerHeight + 40 && Date.now() - t0 < 6000)
          await new Promise(r => setTimeout(r, 100));
        await new Promise(r => setTimeout(r, 400));
        window.__fl.cible = Math.max(0, Math.floor((H() - innerHeight) * 0.55));
        window.scrollTo(0, window.__fl.cible);
        await new Promise(r => setTimeout(r, 150));
        eval(enfant);
        await new Promise(r => setTimeout(r, 600));
      }, [aller, enfant]);

      /* Le geste : départ sur le bord gauche (la zone d'armement), puis trois
         pas vers la droite, en laissant le temps aux images de se peindre. */
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: 4, y: 420 }]
      });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: 90, y: 420 }]
      });
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: 190, y: 420 }]
      });
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

      /* LE RELEVÉ, AU MILIEU DU GESTE : c'est le seul instant où la couche est
         à l'écran, et c'est précisément ce que l'utilisateur regarde. */
      const pendant = await page.evaluate(() => {
        const c = document.querySelector('.souscran');
        return {
          coucheExiste: !!c,
          coucheY: c ? Math.round(c.scrollTop) : null,
          coucheHauteur: c ? c.scrollHeight : null,
          cible: window.__fl.cible,
          vue: typeof view !== 'undefined' ? view : '?'
        };
      });
      const vueDepart = pendant.vue;

      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: 340, y: 420 }]
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.evaluate(() => new Promise(r => setTimeout(r, 1200)));

      const apres = await page.evaluate(() => ({
        vue: typeof view !== 'undefined' ? view : '?',
        y: Math.round(window.scrollY),
        cible: window.__fl.cible
      }));

      /* LE GESTE A-T-IL ABOUTI ? Sans ce contrôle, cette mesure MENT quand le
         balayage synthétique n'arrive pas au bout : on reste sur l'écran de
         départ, `scrollY` vaut 0, la couche montrait 0, et le relevé annonce
         fièrement « saut : 0 px » — c'est-à-dire exactement l'inverse du
         défaut qu'il est censé voir. Mesuré tel quel contre `main`, qui porte
         le défaut. Un relevé qui ne peut pas distinguer « tout va bien » de
         « la mesure n'a pas eu lieu » n'a aucune valeur : on le marque
         invalide, et `tests/fluidite-retour.js` reste l'autorité sur ce point
         puisqu'il vérifie l'écran d'arrivée case par case. */
      const abouti = pendant.coucheExiste && apres.vue !== vueDepart;
      return {
        destEstFiche: destEstFiche,
        gestePartit: pendant.coucheExiste,
        gesteAbouti: abouti,
        vueDepart: vueDepart,
        cible: pendant.cible,
        coucheMontrait: pendant.coucheY,
        coucheHauteur: pendant.coucheHauteur,
        vueFinale: apres.vue,
        yFinal: apres.y,
        /* LE SAUT : de combien l'écran bouge entre ce que le doigt voyait et
           ce qui s'affiche quand il le relâche. */
        sautAuRelachement: abouti ? apres.y - pendant.coucheY : null,
        valide: abouti
      };
    };

    R.mesures.balayage = {
      /* Destination FICHE : on descend dans One Piece, on ouvre un acteur, on
         revient au doigt. */
      versFiche: await balayage("go('show', { id: 37854 })", "go('acteur', { id: 7000 })", true),
      /* TÉMOIN — destination LISTE : même geste, même profondeur, mais la ligne
         en cause traite ce cas. S'il est juste, la comparaison est le diagnostic. */
      versListe: await balayage("go('profile')", "ouvrirTitre(424277, 'movie', 'profile')", false)
    };
  }

  /* --- 7. LE FPS DE DÉFILEMENT SUR LA GRILLE DU PROFIL ---
     On fait défiler par pas réguliers, une image à la fois, et on mesure
     l'intervalle ENTRE LES IMAGES. Ce n'est pas un vrai doigt — mais c'est la
     même chose des deux côtés d'un correctif, et c'est ce qu'on compare.
     On garde le 95e centile de l'intervalle : une image sur vingt qui dure
     100 ms, c'est exactement ce qu'on appelle « ça frise », et une moyenne la
     noierait. */
  {
    const v = await page.evaluate(async () => {
      go('profile');
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.scrollTo(0, 0);
      await new Promise(r => setTimeout(r, 200));
      const inters = [];
      let dernier = null;
      const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      await new Promise(fin => {
        let y = 0;
        const pas = () => {
          const t = performance.now();
          if(dernier !== null) inters.push(t - dernier);
          dernier = t;
          y += 24;
          if(y >= max || inters.length >= 180) return fin();
          window.scrollTo(0, y);
          requestAnimationFrame(pas);
        };
        requestAnimationFrame(pas);
      });
      inters.sort((a, b) => a - b);
      const c = p => inters[Math.min(inters.length - 1, Math.floor(inters.length * p))];
      return {
        images: inters.length,
        medianeMs: Math.round(c(0.5) * 10) / 10,
        p95Ms: Math.round(c(0.95) * 10) / 10,
        pireMs: Math.round(inters[inters.length - 1] * 10) / 10,
        fpsMedian: Math.round(1000 / c(0.5)),
        imagesLongues: inters.filter(x => x > 32).length      // > 2 images à 60 Hz
      };
    });
    R.mesures.defilementProfil = v;
  }

  /* --- 8. LES COMPTEURS — ce qu'un chronomètre ne peut pas dire
     A3 et A6 ne sont pas des problèmes de durée mais de RÉPÉTITION. On
     enveloppe les fonctions DEPUIS L'EXTÉRIEUR, sans toucher à l'app, et on
     compte les appels d'un seul rendu. C'est ce compteur, et pas un gain de
     millisecondes, qui dit si le correctif a marché. */
  {
    const compter = async (ecran) => await page.evaluate(async (ecran) => {
      /* ON COMPTE LES CALCULS, PAS SEULEMENT LES APPELS — sans quoi un mémo est
         INVISIBLE. Premier état de ce compteur : il n'enveloppait que
         `signatureGouts` et `titresEligiblesDuel`, et après les avoir mémoïsées
         il affichait toujours 2 et 7. C'est juste, et c'est inutile : les
         appelants appellent toujours autant, c'est le TRAVAIL qui a disparu.
         Les paires `x` / `calculerX` sont donc comptées toutes les deux : la
         première dit combien de fois on a demandé, la seconde combien de fois
         on a payé. L'écart entre les deux EST le correctif. */
      const noms = ['signatureGouts', 'calculerSignatureGouts',
                    'titresEligiblesDuel', 'calculerTitresEligiblesDuel',
                    'chiffresDuProfil',
                    'lireCacheIA', 'lireCacheIAVue', 'allEpisodes', 'progress'];
      const vrais = {}, n = {};
      noms.forEach(nom => {
        if(typeof window[nom] !== 'function') return;
        vrais[nom] = window[nom]; n[nom] = 0;
        window[nom] = function(){ n[nom]++; return vrais[nom].apply(this, arguments); };
      });
      go('follow');
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      noms.forEach(nom => { if(vrais[nom]) n[nom] = 0; });
      go(ecran);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const out = Object.assign({}, n);
      noms.forEach(nom => { if(vrais[nom]) window[nom] = vrais[nom]; });
      return out;
    }, ecran);

    R.mesures.appelsParRendu = {
      profile: await compter('profile'),
      discover: await compter('discover'),
      follow: await compter('follow')
    };
  }

  /* --- 9. LES CAPTURES — un lot qui touche au rendu SE REGARDE (01/09)
     Deux fois dans ce dépôt (RETOUR-09, RETOUR-14) l'œil a trouvé en une
     seconde ce qu'aucune assertion ne cherchait. Les captures font partie du
     lot, pas de la PR. */
  if(CAPTURES){
    const suffixe = process.env.ETAT || 'avant';
    for(const [nom, ecran] of [['follow', 'follow'], ['discover', 'discover'],
                               ['profile', 'profile'], ['gouts', 'gouts']]){
      /* LA POSITION EST FORCÉE APRÈS LE RENDU, PAS AVANT. Premier état : on
         faisait `go(e); window.scrollTo(0,0)` — mais `go()` RESTAURE la
         position mémorisée de l'écran, et il le fait après ce `scrollTo`. Les
         captures de `main` et du lot se retrouvaient donc à deux hauteurs
         différentes, et leur comparaison ne montrait que ça. Une capture qui ne
         cadre pas la même chose des deux côtés ne prouve rien. */
      await page.evaluate(async (e) => {
        if(typeof oublierDefil === 'function') oublierDefil(e);
        go(e);
        await new Promise(r => setTimeout(r, 900));
        window.scrollTo(0, 0);
        await new Promise(r => setTimeout(r, 500));
      }, ecran);
      const f = path.join(ICI, 'fluidite-' + suffixe + '-' + nom + '.png');
      await page.screenshot({ path: f });
      R.captures = R.captures || [];
      R.captures.push(path.basename(f));
    }
  }

  await nav.close();

  R.reseau = { tmdbServis: appelsTmdb, latenceMs: LATENCE,
               synchroRefusee: appelsServeur, imagesServies: imagesServies,
               refusAttendus: refusAttendus };
  R.erreurs = erreurs;
  console.log(JSON.stringify(R, null, 2));
  if(erreurs.length){
    console.error('\n' + erreurs.length + ' erreur(s) de page :');
    erreurs.forEach(e => console.error('  ' + e));
    process.exit(1);
  }
})().catch(e => { console.error(e); process.exit(1); });
