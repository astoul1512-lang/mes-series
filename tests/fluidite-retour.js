/* ---------------------------------------------------------------------------
   FLUIDITE-A — LE RETOUR QUI SAUTE. Reproduire d'abord, dans l'app réelle,
   avec le VRAI geste.

       cd <depot> && python3 -m http.server 8099 &
       node tests/fluidite-retour.js

   LE CONSTAT D'ADRIEN : « quand on scrolle et qu'on fait un retour en arrière,
   ça frise. » L'audit de fluidité l'expliquait par la hauteur de la page : au
   moment de la restauration, le contenu asynchrone ne serait pas encore arrivé,
   la page serait trop courte, le navigateur plafonnerait la position.

   CETTE EXPLICATION EST FAUSSE, ET C'EST LA MESURE QUI LE DIT. Douze cas
   (Découvrir, Recherche, Mon profil, une fiche longue, une fiche servie par le
   réseau, une filmographie — chacun à la flèche ET au balayage, avec un relais
   TMDB à 260 ms de latence) rendent tous un écart final de 0 px. Le rendu de
   retour est servi par les caches : il a sa hauteur définitive dans la même
   image, et `scrollTo` aboutit du premier coup.

   LE VRAI DÉFAUT EST AILLEURS, et il n'est visible que PENDANT le geste. Le
   balayage ne rend pas l'écran tout de suite : il peint une COUCHE sous le
   doigt, qui montre déjà la destination (app-02, `preparer`). Cette couche
   restaure sa position de lecture… pour les listes seulement :

       const y = LISTES[dest] ? (memDefil[cleDefil(dest, cibleParams)] || 0) : 0;

   Pour une FICHE, `y` vaut 0 : la couche montre le haut de la fiche pendant
   tout le mouvement. Puis `go()`, au relâchement, rend la position mémorisée —
   parce que `revient` est vrai et que `FICHES` restaure au retour (app-02,
   commentaire C2). L'écran saute donc à la fin du geste, de toute la hauteur
   qu'on avait parcourue.

   C'est exactement ce que la règle de navigation du dépôt interdit : « Les deux
   gestes racontent la même histoire ; s'ils divergent, c'est un bug. » Ici la
   flèche est juste et le balayage ment, et personne ne pouvait le voir parce
   qu'aucun cas ne regardait la couche — seulement la position finale, qui est
   correcte dans les deux cas.

   MESURÉ CONTRE `main`, base de 3,68 Mo, CPU bridé ×4 :
       retour vers une FICHE  : la couche montrait 0 px, l'écran atterrit à
                                874 px → SAUT DE 874 PX au relâchement ;
       retour vers une LISTE  : la couche montrait 4 413 px, l'écran atterrit à
                                4 413 px → saut de 0 px (témoin).
   La couche avait pourtant la hauteur voulue (2 434 px) : elle POUVAIT montrer
   874 px. Rien ne manquait, sauf la condition.

   CE FICHIER SERT DEUX FOIS, comme `nav-cycle3.js` : contre `main` il échoue
   sur le cas de la fiche et passe le témoin ; contre cette branche il passe
   entièrement. C'est cette comparaison qui établit le constat.
--------------------------------------------------------------------------- */

'use strict';

const { chromium } = require('playwright');
const { construire } = require('./base-synthetique.js');
const { repondre } = require('./faux-tmdb.js');

const BASE = process.env.BASE || 'http://localhost:8099';
const BRIDE = Number(process.env.BRIDE || 4);
const LATENCE = Number(process.env.LATENCE || 260);

let soucis = 0;
function ok(cond, mot){
  console.log((cond ? '  ✓ ' : '  ✗ ') + mot);
  if(!cond) soucis++;
}

/* Le même décor que `sonde-fluidite.js`, et pour les mêmes raisons : une
   session factice (sans quoi tout part sur la porte d'entrée), un relais TMDB
   servi sur place avec latence (sans quoi les écrans sont vides), des images
   servies et non refusées (sans quoi la mise en page n'a pas ses boîtes), et un
   contexte TACTILE (sans quoi le balayage ne part jamais). Chacune de ces
   quatre lignes a d'abord manqué, et chaque fois le décor annonçait que tout
   allait bien. */
/* Une vraie image, et pas un octet de moins. Le premier bouchon de ce fichier
   était un JPEG fabriqué à la main qui NE SE DÉCODAIT PAS : les captures
   montraient l'icône d'image cassée à la place du hero, et toutes les
   mesures tournaient donc sur une page sans aucune image décodée. Un PNG
   2×3 gris, fabriqué et vérifié, coûte le même rien et se décode. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGPQ0DEBIgYUCgAh' +
  'RQMxptxeLgAAAABJRU5ErkJggg==', 'base64');

async function decor(nav){
  const page = await nav.newPage({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 3,
    hasTouch: true, isMobile: true
  });
  /* Ordre impératif : Playwright essaie ses routes à l'envers, la règle large
     d'abord pour que la précise gagne. */
  await page.route('**://*.supabase.co/**', r => r.abort());
  await page.route('**/functions/v1/tmdb**', async r => {
    const u = new URL(r.request().url());
    const params = {};
    u.searchParams.forEach((v, k) => { if(k !== 'path') params[k] = v; });
    await new Promise(res => setTimeout(res, LATENCE));
    return r.fulfill({ status: 200, contentType: 'application/json',
                       body: JSON.stringify(repondre(u.searchParams.get('path') || '', params)) });
  });
  await page.route('**://image.tmdb.org/**', r =>
    r.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }));
  return page;
}

(async () => {
  const { db } = construire();
  const json = JSON.stringify(db);

  const nav = await chromium.launch();
  const page = await decor(nav);
  const pannes = [];
  page.on('pageerror', e => pannes.push(e.message));

  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle' });
  await page.evaluate(async (txt) => {
    const brut = JSON.parse(txt);
    Object.keys(brut).forEach(k => { db[k] = brut[k]; });
    try{ await writeNow(); }catch(e){}
  }, json);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => !document.body.classList.contains('booting'), null, { timeout: 60000 });

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: BRIDE });

  /* Un balayage de retour joué avec de VRAIS événements tactiles, et relevé AU
     MILIEU du mouvement : c'est le seul instant où la couche est à l'écran, et
     c'est ce que l'utilisateur regarde. */
  async function balayer(aller, enfant, fraction){
    await page.evaluate(async (a) => {
      const [aller, enfant, fraction] = a;
      const H = () => document.documentElement.scrollHeight;
      /* Attendre que la hauteur se STABILISE, et pas seulement qu'elle
         dépasse l'écran : le contenu arrive par paquets (260 ms de latence par
         requête), et un geste joué au milieu de ce remplissage ne trouve pas la
         même page d'un lancement à l'autre. C'est ce qui rendait ce cas
         intermittent — et un cas intermittent est pire qu'un cas rouge, puisque
         sa version verte finit par être crue. */
      const stabiliser = async (limite) => {
        let h = -1, stable = 0;
        const t0 = Date.now();
        while(Date.now() - t0 < limite){
          await new Promise(r => setTimeout(r, 120));
          const n = H();
          stable = (n === h) ? stable + 1 : 0;
          h = n;
          if(stable >= 3 && n > innerHeight + 40) return;
        }
      };
      eval(aller);
      await stabiliser(8000);
      window.__cible = Math.max(0, Math.floor((H() - innerHeight) * (fraction || 0.55)));
      window.scrollTo(0, window.__cible);
      await new Promise(r => setTimeout(r, 150));
      eval(enfant);
      await stabiliser(8000);
    }, [aller, enfant, fraction]);

    /* LE DOIGT NE DOIT PAS PARTIR D'UN RAIL, et ce n'est pas un détail de
       confort : le constat C4.2 désarme VOLONTAIREMENT le balayage quand il
       commence sur un rail horizontal (`.rangee`, `.cast`, `.filmrow`…), parce
       que tous ont `padding-left: 16px` et que leur premier élément commence
       dans la zone d'armement. Un doigt posé à l'aveugle tombait donc parfois
       sur le rail des interprètes d'une fiche, le geste ne partait pas, et le
       cas devenait INTERMITTENT — ce qui est pire qu'un cas rouge, puisqu'on
       finit par le croire quand il passe. On demande donc à la page où poser
       le doigt. */
    const yDepart = await page.evaluate(() => {
      const RAILS = '.rangee, .cast, .rattrap, .filmrow, .chips, .souschips, .seasonpill, .aborow, .carr';
      for(const y of [420, 300, 540, 220, 660, 160]){
        const el = document.elementFromPoint(20, y);
        if(el && !el.closest(RAILS)) return y;
      }
      return 420;
    });

    /* LE GESTE DOIT ÊTRE RAPIDE, ET C'EST L'APP QUI L'EXIGE :

           const part = (dx > SEUIL || vite) && dy < 45 && Date.now()-t0 < 900;

       Neuf cents millisecondes entre le `touchstart` et le `touchend`, sinon le
       balayage N'ABOUTIT PAS — ce qui est juste, un doigt qui traîne une
       seconde sur l'écran ne demande pas un retour.

       C'est ce budget qui rendait ce cas intermittent, et le coupable était
       mon doigt, pas l'app. Chaque pas attendait deux `requestAnimationFrame`
       pour « laisser peindre » : à CPU bridé ×4, deux images coûtent plus de
       cent millisecondes, et trois pas dépassaient les 900 ms une fois sur
       deux. On a cherché le défaut partout — point de départ sur un rail,
       hauteur pas stabilisée, écran enfant mal choisi — avant de lire la règle.

       LES ATTENTES SONT DONC RETIRÉES, et rien n'est perdu : `couche.scrollTop`
       est posé par `preparer()`, de façon SYNCHRONE, au premier `suivre()`.
       On n'a jamais eu besoin d'une image peinte pour le lire — seulement que
       la couche existe. */
    /* LE RELEVÉ SORT DU CHEMIN CRITIQUE, et c'est la dernière chose qui rendait
       ce cas intermittent. Lire `couche.scrollTop` par un `page.evaluate` au
       milieu du geste coûte un aller-retour CDP ; posé entre deux pas, il
       poussait le geste de Mon profil à 918–1 181 ms, donc au-delà des 900 ms
       que l'app accorde. Le geste échouait, et on accusait le correctif.

       (Au passage, ce chiffre dit quelque chose : `preparer()` construit la
       couche en appelant `htmlDeLaVue(dest)`, donc les 581 cartes de Mon profil
       EN ENTIER, de façon synchrone, pendant le geste. C'est le même coût que
       le point A8 attaque, et il se paye ici sous le doigt.)

       On installe donc un observateur AVANT le geste : il note la position de la
       couche dès son insertion, dans la page, sans aucun aller-retour. Le
       `scrollTop` est posé juste après l'insertion et un `MutationObserver`
       rapporte au microtask suivant — il voit donc la valeur définitive. */
    await page.evaluate(() => {
      window.__couche = null;
      const obs = new MutationObserver(() => {
        const c = document.querySelector('.souscran');
        if(c && !window.__couche){
          window.__couche = { existe: true, y: Math.round(c.scrollTop),
                              hauteur: c.scrollHeight, cible: window.__cible };
          obs.disconnect();
        }
      });
      obs.observe(document.body, { childList: true });
      window.__obsCouche = obs;
    });

    const tGeste = Date.now();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 4, y: yDepart }] });
    const pas = x => cdp.send('Input.dispatchTouchEvent',
                              { type: 'touchMove', touchPoints: [{ x: x, y: yDepart }] });
    await pas(90);
    await pas(200);
    await pas(340);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const dureeGeste = Date.now() - tGeste;

    const pendant = await page.evaluate(() => {
      if(window.__obsCouche) window.__obsCouche.disconnect();
      return window.__couche || { existe: false, y: null, hauteur: null, cible: window.__cible };
    });
    await page.evaluate(() => new Promise(r => setTimeout(r, 1200)));

    const apres = await page.evaluate(() => ({
      vue: typeof view !== 'undefined' ? view : '?', y: Math.round(window.scrollY)
    }));
    return { pendant: pendant, apres: apres, duree: dureeGeste, yDepart: yDepart,
             saut: pendant.existe ? apres.y - pendant.y : null };
  }

  /* ---- 1. LE TÉMOIN : retour vers une LISTE. La ligne en cause traite ce
     cas, il doit donc être juste AVANT comme APRÈS. S'il casse, c'est le
     correctif qui a débordé. ---- */
  /* L'ÉCRAN ENFANT EST LE MÊME DANS LES DEUX CAS, et c'est ce qui fait du
     témoin un témoin. Premier état : le témoin ouvrait une FICHE depuis Mon
     profil pendant que le cas ouvrait un acteur depuis une série. Deux
     différences à la fois — la destination ET l'enfant — donc aucune
     conclusion possible, et un cas intermittent par-dessus (le geste joué
     depuis l'écran `preview` n'aboutissait qu'une fois sur cinq). Les deux
     parcours passent maintenant par le même enfant : seule la DESTINATION
     change, liste ici, fiche là. C'est la seule variable qu'on veut lire. */
  console.log('\ntémoin — balayage vers une liste (Mon profil)');
  {
    const r = await balayer("go('profile')", "go('acteur', { id: 7000 })");
    console.log('    [geste : ' + r.duree + ' ms, depart y=' + r.yDepart + ', budget app 900 ms]');
    ok(r.pendant.existe, 'le geste part et la couche est peinte');
    ok(r.pendant.cible > 800, 'on avait bien fait défiler (cible : ' + r.pendant.cible + ' px)');
    ok(Math.abs(r.pendant.y - r.pendant.cible) < 24,
       'la couche montre la position mémorisée (montrait ' + r.pendant.y + ', attendu ' + r.pendant.cible + ')');
    ok(Math.abs(r.saut) < 24, 'aucun saut au relâchement (saut : ' + r.saut + ' px)');
    ok(r.apres.vue === 'profile', 'on arrive bien sur Mon profil (obtenu : ' + r.apres.vue + ')');
  }

  /* ---- 2. LE CAS : retour vers une FICHE. C'est lui qui échoue contre
     `main` — la couche montre 0 et l'écran saute au relâchement. ---- */
  console.log('\nle cas — balayage vers une fiche longue (One Piece, 1 088 épisodes)');
  {
    const r = await balayer("go('show', { id: 37854 })", "go('acteur', { id: 7000 })");
    console.log('    [geste : ' + r.duree + ' ms, depart y=' + r.yDepart + ', budget app 900 ms]');
    ok(r.pendant.existe, 'le geste part et la couche est peinte');
    ok(r.pendant.cible > 400, 'on avait bien fait défiler dans la fiche (cible : ' + r.pendant.cible + ' px)');
    /* La couche DOIT pouvoir porter la position : si sa hauteur ne suffisait
       pas, le défaut serait celui que l'audit décrivait, et le correctif ne
       serait pas le même. On le vérifie plutôt que de le supposer. */
    ok(r.pendant.hauteur - 844 >= r.pendant.cible,
       'la couche est assez haute pour porter la position (hauteur ' + r.pendant.hauteur + ')');
    ok(Math.abs(r.pendant.y - r.pendant.cible) < 24,
       'la couche montre la position mémorisée (montrait ' + r.pendant.y + ', attendu ' + r.pendant.cible + ')');
    ok(Math.abs(r.saut) < 24, 'aucun saut au relâchement (saut : ' + r.saut + ' px)');
    ok(r.apres.vue === 'show', 'on arrive bien sur la fiche (obtenu : ' + r.apres.vue + ')');
  }

  /* ---- 2 bis. PRÈS DU BAS DE MON PROFIL — le cas que A8 a rendu nécessaire.

     `content-visibility:auto` sur les cartes (sur `.pcard` à l'époque, sur
     l'affiche seule depuis le 25/12) fait annoncer au navigateur une
     hauteur ESTIMÉE pour les cartes jamais encore peintes. Premier essai du
     correctif, avec une estimation posée à vue : la page annonçait 9 972 px au
     lieu de 10 517, soit 545 px de moins. Une position restaurée dans ces
     545 px derniers aurait été PLAFONNÉE par le navigateur — le correctif de
     fluidité aurait fabriqué la panne que l'audit prêtait à tort au défilement.

     Et aucun cas ne l'aurait vu : les deux cas ci-dessus restaurent à 55 % de
     la page, là où une sous-estimation de la hauteur totale ne se remarque pas.
     C'est le même aveuglement que RETOUR-14 — une suite complète qui
     n'interroge qu'une zone. On restaure donc à 92 %, et on vérifie EN PLUS que
     la page fait bien la hauteur qu'elle devrait. ---- */
  console.log('\nprès du bas — la hauteur estimée du hors-écran ne plafonne rien');
  {
    const r = await balayer("go('profile')", "go('acteur', { id: 7000 })", 0.92);
    console.log('    [geste : ' + r.duree + ' ms, cible ' + r.pendant.cible + ' px]');
    ok(r.pendant.existe, 'le geste part et la couche est peinte');
    ok(Math.abs(r.saut) < 24, 'aucun saut au relâchement (saut : ' + r.saut + ' px)');
    ok(Math.abs(r.apres.y - r.pendant.cible) < 24,
       'la position du bas de page est retrouvée (obtenu ' + r.apres.y +
       ', attendu ' + r.pendant.cible + ')');

    /* LA HAUTEUR ELLE-MÊME, mesurée sur une page JAMAIS PARCOURUE : c'est le
       seul état où l'estimation de `contain-intrinsic-size` est en jeu. Une
       page déjà parcourue a mémorisé les vraies tailles et dirait toujours
       vrai — un cas qui ferait défiler avant de mesurer ne prouverait rien. */
    const h = await page.evaluate(async () => {
      go('follow'); await new Promise(r => setTimeout(r, 900));
      oublierDefil('profile');
      go('profile'); await new Promise(r => setTimeout(r, 1200));
      const estimee = document.documentElement.scrollHeight;
      const cartes = document.querySelectorAll('.pcard').length;
      /* On peint tout une fois, puis on relit : la vraie hauteur. */
      for(let y = 0; y < estimee; y += 600){
        window.scrollTo(0, y);
        await new Promise(r => setTimeout(r, 40));
      }
      window.scrollTo(0, 0);
      await new Promise(r => setTimeout(r, 400));
      return { estimee: estimee, reelle: document.documentElement.scrollHeight, cartes: cartes };
    });
    const ecart = Math.abs(h.reelle - h.estimee);
    console.log('    [hauteur : estimée ' + h.estimee + ' px, réelle ' + h.reelle +
                ' px, ' + h.cartes + ' cartes]');
    ok(ecart <= 120,
       'la hauteur annoncée avant peinture s\'écarte de ' + ecart +
       ' px de la vraie (toléré : 120 px, soit moins d\'un demi-écran)');
  }

  /* ---- 3. LES DEUX GESTES RACONTENT LA MÊME HISTOIRE. La règle du dépôt est
     écrite comme ça, et c'est elle qu'on verrouille : la flèche et le balayage
     doivent rendre la MÊME position sur le MÊME parcours. ---- */
  console.log('\nla règle — flèche et balayage, même histoire');
  {
    const parFleche = await page.evaluate(async () => {
      const H = () => document.documentElement.scrollHeight;
      go('show', { id: 37854 });
      await new Promise(r => setTimeout(r, 600));
      const cible = Math.max(0, Math.floor((H() - innerHeight) * 0.55));
      window.scrollTo(0, cible);
      await new Promise(r => setTimeout(r, 150));
      go('acteur', { id: 7000 });
      await new Promise(r => setTimeout(r, 600));
      goBack();
      await new Promise(r => setTimeout(r, 1200));
      return { cible: cible, y: Math.round(window.scrollY), vue: view };
    });
    ok(parFleche.vue === 'show', 'la flèche ramène sur la fiche (obtenu : ' + parFleche.vue + ')');
    ok(Math.abs(parFleche.y - parFleche.cible) < 24,
       'la flèche retrouve la position (obtenu ' + parFleche.y + ', attendu ' + parFleche.cible + ')');
  }

  ok(pannes.length === 0, 'aucune exception de page' + (pannes.length ? ' — ' + pannes[0] : ''));

  await nav.close();
  console.log(soucis ? '\nÉCHEC — ' + soucis + ' problème(s)' : '\nTout est vert.');
  process.exit(soucis ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
