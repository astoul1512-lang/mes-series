/* ==========================================================================
   LA BASE DE MESURE — reconstituée, pas inventée
   --------------------------------------------------------------------------
   Lot FLUIDITE-A (05/12/2026). Toutes les mesures de fluidité se font sur une
   bibliothèque de la taille de celle d'Adrien, relevée en base le 04/12 :

       162 séries · 581 films · 8 408 épisodes cochés
       dont 1 088 pour One Piece seule
       charge de synchro 2,19 Mo · base locale 3,65 Mo

   POURQUOI UN GÉNÉRATEUR ET PAS UN EXPORT. Un export réel est la donnée
   personnelle d'Adrien : il n'a rien à faire dans le dépôt, et une mesure qui
   ne se rejoue pas sur la machine du relecteur ne vaut rien. Ce fichier est
   donc l'inverse exact : déterministe (aucun `Math.random`), versionné, et il
   IMPRIME ce qu'il a produit pour qu'on puisse vérifier qu'il tombe juste.

   CE QUI EST FIDÈLE ET CE QUI NE L'EST PAS — à lire avant de citer un chiffre.

   Fidèles, parce que les mesures en dépendent directement :
     · le NOMBRE d'épisodes parcourus (~11 000), qui est le coût de A3 et A7 ;
     · le NOMBRE d'épisodes cochés (8 408), qui est la taille de `watched` ;
     · le NOMBRE de fiches (162 + 581), qui est le coût du rendu de A8 ;
     · la TAILLE en octets (~3,65 Mo), qui est le coût de A1, A2 et A5.

   Infidèle, et c'est assumé : la RÉPARTITION du texte. Le poids d'une vraie
   base vient des résumés TMDB et des noms d'épisodes, dont la longueur varie
   énormément d'un titre à l'autre. On remplit donc jusqu'à la cible avec du
   texte de longueur réaliste mais régulière. Un `JSON.stringify` ne regarde
   que le nombre de caractères : pour ce qu'on mesure, la régularité est sans
   conséquence. Elle en aurait une si on mesurait une recherche plein texte —
   ce n'est pas le cas ici.

   LA SESSION EST FACTICE, ET ELLE EST OBLIGATOIRE. Premier essai de la sonde :
   sans `auth`, `porteFermee()` renvoie tous les écrans sur la porte d'entrée —
   on mesurait l'écran Compte en croyant mesurer Mon profil, avec une page de
   936 px de haut et des chiffres parfaitement stables qui ne voulaient rien
   dire. Le jeton posé ici n'ouvre rien : c'est la SONDE qui coupe le réseau
   vers Supabase (`page.route`), parce qu'un faux jeton ferait quand même
   partir les requêtes.
   ========================================================================== */

'use strict';

/* Un générateur pseudo-aléatoire À GRAINE. `Math.random()` rendrait les
   mesures incomparables d'un lancement à l'autre, et c'est précisément ce
   qu'on cherche à comparer. */
function suite(graine){
  let x = graine | 0 || 1;
  return function(){
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    return ((x >>> 0) % 100000) / 100000;
  };
}

const GENRES = ['Drame','Action','Comédie','Science-Fiction','Animation','Thriller',
                'Aventure','Policier','Fantastique','Mystère','Familial','Documentaire'];
const RESEAUX = ['Netflix','HBO','Disney+','Prime Video','Canal+','Apple TV+','France 2','AMC'];
const ETATS = ['Returning Series','Ended','Canceled','In Production'];

/* Du texte de la longueur d'un résumé TMDB. Déterministe, et surtout : on
   compte les caractères, pas les mots — c'est la seule chose que pèse un
   `JSON.stringify`. */
const MOTS = ('une jeune femme découvre que son village cache depuis trois générations un secret '+
  'que personne ne veut nommer alors que l hiver approche et que les routes se ferment une à une '+
  'il lui reste peu de temps pour convaincre les siens avant que la nuit ne tombe pour de bon')
  .split(' ');

function texte(n, r){
  let s = '';
  while(s.length < n) s += MOTS[Math.floor(r() * MOTS.length)] + ' ';
  return s.slice(0, n).trim();
}

/* --------------------------------------------------------------------------
   LA FORME D'UNE FICHE est recopiée de `fetchShowFull` (app-01-noyau.js) et de
   l'ajout d'un film (app-04-decouvrir.js) — champ pour champ. Si l'une des
   deux change, celle-ci doit suivre : une base de mesure qui n'a pas la forme
   de la vraie base ne mesure pas la vraie app.
-------------------------------------------------------------------------- */

function construire(opts){
  opts = Object.assign({
    series: 162,
    films: 581,
    episodesCoches: 8408,
    onePiece: 1088,
    cibleOctets: 3.65 * 1024 * 1024,
    graine: 20261204
  }, opts || {});

  const r = suite(opts.graine);
  const shows = {}, movies = {};
  let totalEpisodes = 0;

  /* ONE PIECE À PART, et pas par coquetterie : 1 088 épisodes sur une seule
     fiche, c'est 13 % de tous les épisodes cochés dans UN seul objet. Toute
     boucle qui coûte cher le fait d'abord à cause d'elle, et une base « 162
     séries moyennes » ne reproduirait pas ça du tout. */
  {
    const seasons = {}, watched = {};
    let reste = opts.onePiece, saison = 1;
    while(reste > 0){
      const n = Math.min(reste, saison === 1 ? 61 : 50 + Math.floor(r() * 40));
      seasons[saison] = Array.from({length: n}, (_, k) => ({
        e: k + 1,
        n: texte(26 + Math.floor(r() * 22), r),
        d: '20' + String(5 + Math.floor(saison / 2)).padStart(2, '0') + '-0' + (1 + (k % 9)) + '-1' + (k % 10),
        r: 24,
        st: '/' + texte(24, r).replace(/ /g, '') + '.jpg'
      }));
      seasons[saison].forEach(ep => { watched[saison + 'x' + ep.e] = 1; });
      reste -= n; saison++;
    }
    totalEpisodes += opts.onePiece;
    shows[37854] = {
      id: 37854, name: 'One Piece', poster: '/cMD9Ygz11zjJzAovURpO75Qg7rT.jpg',
      backdrop: '/8ja4SWvnhs5vaBFTkIdgEMiqNHS.jpg',
      overview: texte(620, r), first: '1999-10-20', status: 'Returning Series',
      runtime: 24, genres: ['Animation', 'Aventure', 'Fantastique'], note: 8.7,
      network: 'Fuji TV',
      next: { s: 22, e: 1, n: texte(30, r), d: '2027-01-10' },
      seasons: seasons, watched: watched, addedAt: 1700000000000, updated: 1764000000000
    };
  }

  /* LES 161 AUTRES. Le total viséipse est d'environ 11 000 épisodes — c'est le
     chiffre de l'audit pour la boucle de `viewProfile` (A7) — dont 8 408
     cochés au bout du compte. On répartit en trois profils, parce qu'une
     bibliothèque réelle n'est pas faite de séries moyennes : quelques
     feuilletons très longs, une masse de séries de 3 à 6 saisons, et une
     traîne de mini-séries. */
  const autres = opts.series - 1;
  let poseEpisodes = 0;

  for(let i = 0; i < autres; i++){
    const id = 1000 + i * 7;
    /* Trois profils, distribués de façon stable : 1 sur 12 est un feuilleton,
       1 sur 6 une mini-série, le reste au milieu. */
    const sorte = (i % 12 === 0) ? 'long' : (i % 6 === 1) ? 'mini' : 'moyen';
    const nbSaisons = sorte === 'long' ? 8 + Math.floor(r() * 6)
                    : sorte === 'mini' ? 1
                    : 3 + Math.floor(r() * 4);
    const parSaison = sorte === 'long' ? 20 + Math.floor(r() * 4)
                    : sorte === 'mini' ? 6 + Math.floor(r() * 3)
                    : 9 + Math.floor(r() * 5);

    const seasons = {};
    let nEps = 0;
    for(let s = 1; s <= nbSaisons; s++){
      seasons[s] = Array.from({length: parSaison}, (_, k) => ({
        e: k + 1,
        n: texte(22 + Math.floor(r() * 26), r),
        d: '20' + String(10 + (s % 14)).padStart(2, '0') + '-' +
           String(1 + (k % 12)).padStart(2, '0') + '-' + String(1 + (k % 28)).padStart(2, '0'),
        r: sorte === 'long' ? 42 : 45 + Math.floor(r() * 14),
        st: '/' + texte(24, r).replace(/ /g, '') + '.jpg'
      }));
      nEps += parSaison;
    }
    poseEpisodes += nEps;
    const etat = ETATS[Math.floor(r() * ETATS.length)];
    const g1 = GENRES[Math.floor(r() * GENRES.length)];
    const g2 = GENRES[Math.floor(r() * GENRES.length)];
    shows[id] = {
      id: id, name: 'Série ' + texte(10 + Math.floor(r() * 14), r),
      poster: '/' + texte(24, r).replace(/ /g, '') + '.jpg',
      backdrop: '/' + texte(24, r).replace(/ /g, '') + '.jpg',
      overview: texte(380 + Math.floor(r() * 300), r),
      first: '20' + String(5 + Math.floor(r() * 18)).padStart(2, '0') + '-03-14',
      status: etat,
      runtime: sorte === 'long' ? 42 : 52,
      genres: g1 === g2 ? [g1] : [g1, g2],
      note: Math.round((55 + r() * 40)) / 10,
      network: RESEAUX[Math.floor(r() * RESEAUX.length)],
      next: etat === 'Returning Series' && r() > 0.45
        ? { s: nbSaisons + 1, e: 1, n: texte(28, r), d: '2027-0' + (1 + Math.floor(r() * 9)) + '-12' }
        : null,
      seasons: seasons, watched: {},
      addedAt: 1690000000000 + i * 3600000,
      updated: 1760000000000 + i * 60000
    };
    /* `pause` sur quelques séries : `statutSerie` a une branche à elle, et un
       écran de profil sans aucune série en pause ne la traverserait jamais. */
    if(i % 23 === 7) shows[id].pause = true;
  }
  totalEpisodes += poseEpisodes;

  /* LES COCHES, EN DERNIER ET GLOBALEMENT. On en veut exactement 8 408, One
     Piece en portant déjà 1 088 : on remplit les autres séries dans l'ordre,
     du début vers la fin comme on regarde réellement une série, jusqu'au
     compte. Une série entièrement cochée et terminée devient « finie » —
     `isFinished` et le compteur de `viewProfile` ont donc tous les deux de la
     matière, ce qu'un remplissage au hasard ne garantit pas. */
  let reste = opts.episodesCoches - opts.onePiece;
  const ids = Object.keys(shows).filter(k => k !== '37854');
  for(let pass = 0; pass < 3 && reste > 0; pass++){
    for(let j = 0; j < ids.length && reste > 0; j++){
      const s = shows[ids[j]];
      const nums = Object.keys(s.seasons).map(Number).sort((a, b) => a - b);
      /* Première passe : on coche les deux tiers des séries à fond, c'est ce
         qui fabrique les séries FINIES. Passes suivantes : on complète. */
      const aFond = pass === 0 ? (j % 3 !== 2) : true;
      for(const n of nums){
        for(const ep of s.seasons[n]){
          if(reste <= 0) break;
          const cle = n + 'x' + ep.e;
          if(s.watched[cle]) continue;
          s.watched[cle] = 1; reste--;
          if(!aFond && Object.keys(s.watched).length > 4) break;
        }
        if(reste <= 0 || (!aFond && Object.keys(s.watched).length > 4)) break;
      }
    }
  }

  /* LES FILMS. 581, dont une majorité vus — c'est ce que compte `viewProfile`
     en minutes, et la grille de Mon profil les affiche tous. */
  for(let i = 0; i < opts.films; i++){
    const id = 500000 + i * 13;
    const vu = (i % 10) !== 3;          // ~90 % vus, le reste en « à voir »
    const g1 = GENRES[Math.floor(r() * GENRES.length)];
    const g2 = GENRES[Math.floor(r() * GENRES.length)];
    movies[id] = {
      id: id, title: 'Film ' + texte(8 + Math.floor(r() * 16), r),
      poster: '/' + texte(24, r).replace(/ /g, '') + '.jpg',
      backdrop: '/' + texte(24, r).replace(/ /g, '') + '.jpg',
      date: '20' + String(Math.floor(r() * 25)).padStart(2, '0') + '-' +
            String(1 + Math.floor(r() * 12)).padStart(2, '0') + '-15',
      runtime: 88 + Math.floor(r() * 60),
      overview: texte(360 + Math.floor(r() * 320), r),
      genres: g1 === g2 ? [g1] : [g1, g2],
      note: Math.round((50 + r() * 45)) / 10,
      seen: vu,
      watchedAt: vu ? 1700000000000 + i * 7200000 : null,
      addedAt: 1690000000000 + i * 7200000
    };
  }

  /* LES GOÛTS, LES AVIS, LE PODIUM — tout ce qui entre dans `signatureGouts`.
     Sans eux, la signature mesurée serait plus courte que la vraie : elle
     parcourt aussi `db.avis` et `db.podium` (lot A d'app-11), et c'est elle
     qu'on cherche à ne plus payer à chaque rendu. */
  const avis = { tv: {}, movie: {} };
  Object.keys(shows).slice(0, 48).forEach((id, k) => {
    avis.tv[id] = { v: k % 5 === 0 ? -1 : 1, t: 1760000000000 + k * 86400000 };
  });
  Object.keys(movies).slice(0, 156).forEach((id, k) => {
    avis.movie[id] = { v: k % 6 === 0 ? -1 : 1, t: 1760000000000 + k * 43200000 };
  });

  const db = {
    lang: 'fr-FR',
    shows: shows,
    movies: movies,
    lastExport: null,
    onboarde: true,
    sync: { url: 'https://mqwryzopmtykjidabqfv.supabase.co',
            key: 'sb_publishable_ZnfMBfcEQOhdpg3g9u0eZg_Iaw_Fo7y' },
    /* Un jeton qui n'ouvre rien, mais qui ouvre les ÉCRANS : voir l'en-tête.
       Le réseau est coupé par la sonde, pas par l'absence de session. */
    auth: { token: 'jeton-de-mesure-sans-valeur', uid: 'u-mesure', email: 'mesure@local' },
    pseudo: 'Mesure',
    profil: { embleme: 'lettre', couleur: 'corail' },
    proprio: 'u-mesure',
    notif: null,
    notifLus: {},
    deleted: { shows: {}, movies: {} },
    syncedAt: 1764300000000,
    v: 1,
    gouts: {
      genres: ['Drame', 'Science-Fiction', 'Thriller'],
      genresSeries: ['Drame', 'Policier'],
      genresAnimes: ['Animation', 'Aventure'],
      exclus: ['Documentaire'],
      acteurs: [{ id: 1245, nom: 'Scarlett Johansson' }, { id: 6193, nom: 'Leonardo DiCaprio' }],
      plates: [{ id: 8, nom: 'Netflix' }, { id: 337, nom: 'Disney+' }],
      suggMesPlates: true,
      pasVus: [],
      graines: [],
      /* L'IA ALLUMÉE, parce que A6 est invisible sans elle. `iaActive` lit
         `db.gouts.ia` (app-14:45) : sans ces deux drapeaux, `lireCacheIA`
         n'est jamais appelée et le compteur de la sonde affichait 0 — on
         aurait conclu que le défaut n'existait pas. L'IA est active par
         défaut pour un compte connecté (RETOUR-01 point 4), donc c'est aussi
         l'état normal d'Adrien, pas un réglage de laboratoire. */
      ia: { decouvrir: true, recherche: true }
    },
    avis: avis,
    avisRetires: { tv: {}, movie: {} },
    podium: {
      film: Object.keys(movies).slice(0, 10).map(Number),
      serie: Object.keys(shows).slice(0, 10).map(Number),
      anime: [37854],
      maj: 1764000000000
    }
  };

  /* --- LE REMPLISSAGE JUSQU'À LA CIBLE ---
     On mesure, on complète, on remesure. Le texte ajouté va dans les résumés
     des séries, là où le poids d'une vraie base se trouve réellement — et
     JAMAIS dans `watched` ni dans le nombre d'épisodes, qui sont les deux
     chiffres qu'on vient de poser exactement. */
  const idsShows = Object.keys(shows);
  let tours = 0;
  let octets = Buffer.byteLength(JSON.stringify(db), 'utf8');
  while(octets < opts.cibleOctets && tours < 400){
    const manque = opts.cibleOctets - octets;
    const parFiche = Math.max(40, Math.ceil(manque / idsShows.length));
    for(const id of idsShows) shows[id].overview += ' ' + texte(parFiche, r);
    octets = Buffer.byteLength(JSON.stringify(db), 'utf8');
    tours++;
  }

  const coches = Object.values(shows).reduce((n, s) => n + Object.keys(s.watched).length, 0);

  return {
    db: db,
    stats: {
      series: Object.keys(shows).length,
      films: Object.keys(movies).length,
      episodes: totalEpisodes,
      coches: coches,
      onePiece: Object.keys(shows[37854].watched).length,
      octets: octets,
      mo: Math.round(octets / 1024 / 1024 * 100) / 100
    }
  };
}

module.exports = { construire: construire };

/* Lancé directement : imprime ce qu'il a produit. C'est la seule façon de
   vérifier qu'un chiffre cité dans une PR vient bien de cette base. */
if(require.main === module){
  const { stats } = construire();
  console.log(JSON.stringify(stats, null, 2));
}
