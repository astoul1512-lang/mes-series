/* ---------------------------------------------------------------------------
   FLUIDITE-A — LES CARTES D'AFFICHES NE CHANGENT PAS D'UN PIXEL.

       cd <depot> && python3 -m http.server 8099 &
       node tests/fluidite-cartes.js

   LE CONSTAT (relecture de la PR #40, 25/12/2026). A8 posait
   `content-visibility:auto` sur `.pcard` en écrivant « aucune règle de style ne
   change, donc aucun pixel ne change ». C'était faux deux fois :

     · la propriété apporte un confinement de PEINTURE : tout ce qui dépasse de
       la carte est coupé, donc l'ombre de l'affiche (28 px de flou) aussi ;
     · `.pcard` sert AUSSI dans le rail `.filmrow` (« Dans le même esprit »).
       Ses cartes hors écran y annonçaient les 224 px d'une carte de grille, et
       le rail prenait 16 px de vide sous ses affiches.

   POURQUOI DEUX MOTEURS. Le premier correctif essayé, `overflow-clip-margin`,
   rendait l'ombre dans Chromium et RIEN dans WebKit, qui ne connaît pas la
   propriété. L'app vit sur un iPhone : un test qui n'aurait joué que Chromium
   aurait déclaré guéri un défaut intact sur le seul appareil qui compte.
   WebKit de bureau n'est pas Safari iOS, mais c'est le même moteur.

   LA MÉTHODE : le même écran, photographié tel quel puis avec
   `content-visibility` neutralisé. Le second est le TÉMOIN — ce que `main`
   affiche. On compare les deux images et les deux hauteurs.

   LE FOND EST ÉCLAIRCI PENDANT LA PHOTO, et ce raccourci est sans conséquence :
   il ne change que la couleur derrière les cartes, pas leur boîte ni leur
   ombre. Sans lui, une ombre noire sur un fond presque noir se couperait sans
   que la comparaison le voie.
--------------------------------------------------------------------------- */

'use strict';

const { chromium, webkit } = require('playwright');
const { construire } = require('./base-synthetique.js');
const { repondre } = require('./faux-tmdb.js');

const BASE = process.env.BASE || 'http://localhost:8099';
const CAPTURES = process.env.CAPTURES || '';   // dossier où écrire les photos
/* Chemin d'un WebKit déjà installé, quand sa version n'est pas celle que
   Playwright attend. */
const WEBKIT = process.env.WEBKIT || '';

let soucis = 0;
function ok(cond, mot){
  console.log((cond ? '  ✓ ' : '  ✗ ') + mot);
  if(!cond) soucis++;
}

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGPQ0DEBIgYUCgAh' +
  'RQMxptxeLgAAAABJRU5ErkJggg==', 'base64');

const NEUTRE = '.pcard,.pcard .wrapimg{content-visibility:visible!important}';
const FOND = 'body,#app,.screen{background:#456!important}' +
             '*{transition:none!important;animation:none!important}';

async function jouer(nom, moteur, options){
  console.log('\n' + nom);
  const nav = await moteur.launch(options);
  /* Le service worker est écarté : WebKit lui confie les requêtes AVANT les
     routes de Playwright, et le faux relais TMDB n'était jamais appelé — la
     fiche restait vide. Sans conséquence ici : il sert les mêmes fichiers. */
  const page = await nav.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
                                   serviceWorkers: 'block' });
  await page.route('**://*.supabase.co/**', r => r.abort());
  await page.route('**/functions/v1/tmdb**', r => {
    const u = new URL(r.request().url()), params = {};
    u.searchParams.forEach((v, k) => { if(k !== 'path') params[k] = v; });
    return r.fulfill({ status: 200, contentType: 'application/json',
                       headers: { 'access-control-allow-origin': '*' },
                       body: JSON.stringify(repondre(u.searchParams.get('path') || '', params)) });
  });
  await page.route('**://image.tmdb.org/**', r =>
    r.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }));

  await page.goto(BASE + '/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => typeof writeNow === 'function');
  await page.evaluate(async (txt) => {
    const brut = JSON.parse(txt);
    Object.keys(brut).forEach(k => { db[k] = brut[k]; });
    try{ await writeNow(); }catch(e){}
  }, JSON.stringify(construire().db));
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => !document.body.classList.contains('booting'), null, { timeout: 60000 });

  const style = async (css) => page.evaluate((c) => {
    let s = document.getElementById('essai-cartes');
    if(!s){ s = document.createElement('style'); s.id = 'essai-cartes'; document.head.append(s); }
    s.textContent = c;
  }, css);
  /* Deux images : le navigateur décide de peindre ou non à la première. */
  const pose = () => page.evaluate(() => new Promise(r =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 120)))));

  async function comparer(etiquette, selecteur){
    const hauteur = () => page.evaluate((s) =>
      Math.round(document.querySelector(s).getBoundingClientRect().height * 10) / 10, selecteur);
    await style(FOND); await pose();
    const h = await hauteur();
    const vue = await page.screenshot();
    await style(FOND + NEUTRE); await pose();
    const h0 = await hauteur();
    const temoin = await page.screenshot();
    if(CAPTURES){
      const fs = require('fs');
      fs.writeFileSync(CAPTURES + '/' + nom + '-' + etiquette + '-vue.png', vue);
      fs.writeFileSync(CAPTURES + '/' + nom + '-' + etiquette + '-temoin.png', temoin);
    }
    await style('');
    const part = await page.evaluate(async ([a, b]) => {
      const lire = async (s) => {
        const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode();
        const k = document.createElement('canvas'); k.width = i.width; k.height = i.height;
        const x = k.getContext('2d'); x.drawImage(i, 0, 0);
        return x.getImageData(0, 0, k.width, k.height).data;
      };
      const A = await lire(a), B = await lire(b);
      let n = 0;
      for(let i = 0; i < A.length; i += 4){
        if(Math.max(Math.abs(A[i]-B[i]), Math.abs(A[i+1]-B[i+1]), Math.abs(A[i+2]-B[i+2])) > 3) n++;
      }
      return n / (A.length / 4);
    }, [vue.toString('base64'), temoin.toString('base64')]);
    return { h, h0, part };
  }

  /* 1. LE RAIL d'une fiche. */
  await page.evaluate(() => ouvrirTitre(424277, 'movie', 'profile'));
  await page.waitForSelector('.filmrow .pcard', { timeout: 15000 });
  await page.evaluate(() => document.querySelector('.filmrow').scrollIntoView({ block: 'center' }));
  const rail = await comparer('rail', '.filmrow');
  ok(rail.h === rail.h0, 'le rail garde sa hauteur : ' + rail.h + ' px, témoin ' + rail.h0 + ' px');

  /* 2. LA GRILLE de Mon profil. Tolérance de 2 % : Chromium arrondit d'un
     demi-pixel les colonnes de largeur fractionnaire (111,33 px), ce qui
     déplace un bord et le lissage du texte — 0,81 % relevé, vérifié colonne par
     colonne, et 0,00 % dans WebKit. Ombres coupées : 17 % et 13 %. */
  await page.evaluate(() => go('profile'));
  await page.waitForSelector('.pgrid .pcard');
  await page.evaluate(() => document.querySelector('.pgrid').scrollIntoView({ block: 'start' }));
  const grille = await comparer('grille', '.pgrid');
  ok(grille.part < 0.02, 'les ombres de la grille sont entières : ' +
     (grille.part * 100).toFixed(2) + ' % de pixels différents du témoin');
  ok(Math.abs(grille.h - grille.h0) <= 1, 'la grille annonce sa vraie hauteur : ' +
     grille.h + ' px, témoin ' + grille.h0 + ' px');

  /* 3. LE GAIN EST TOUJOURS LÀ. Sans ce cas, retirer la propriété rendrait les
     trois précédents verts, et A8 disparaîtrait sans un bruit. */
  const actif = await page.evaluate(() => [...document.querySelectorAll('.pgrid .pcard, .pgrid .pcard .wrapimg')]
    .some(e => getComputedStyle(e).contentVisibility === 'auto'));
  ok(actif, 'le hors-écran de la grille n\'est toujours pas mis en page');
  await nav.close();
}

(async () => {
  await jouer('chromium', chromium, {});
  try{
    await jouer('webkit', webkit, WEBKIT ? { executablePath: WEBKIT } : {});
  }catch(e){
    if(!/Executable doesn't exist/.test(e.message)) throw e;
    /* Absent n'est pas vert : on le dit, et on sort en erreur. */
    ok(false, 'WebKit absent, NON JOUÉ — `npx playwright install webkit`, ou WEBKIT=<chemin de pw_run.sh>');
  }
  console.log(soucis ? '\n' + soucis + ' échec(s)' : '\nTout est vert');
  process.exit(soucis ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
