/* ==========================================================================
   LE FAUX TMDB DE LA SONDE — lot FLUIDITE-A (05/12/2026)
   --------------------------------------------------------------------------
   POURQUOI IL EXISTE, et c'est la leçon du 25/10 appliquée avant d'être payée.

   Premier essai de la sonde de fluidité, réseau coupé : Découvrir rendait une
   page de 844 px — l'écran vide. Les mesures de retour étaient donc toutes
   PARFAITES (écart de position : 0 px) sur un écran qui n'avait aucun contenu
   à restaurer. Or le défaut A4 est exactement « le contenu asynchrone arrive
   APRÈS la restauration et change la hauteur de la page ». Un décor sans
   contenu asynchrone ne peut pas le voir, et aurait certifié que tout va bien.

   Ce module répond donc à la place du relais Edge `tmdb`, hors réseau, avec :
     · la FORME réelle des réponses (les champs que le front lit vraiment :
       `original_language` et `genre_ids`, sans quoi `exploitables` (app-04:9)
       rejette tout le lot en silence) ;
     · un VOLUME réaliste (20 résultats par page, comme TMDB) ;
     · et surtout une LATENCE, parce que c'est elle qui fabrique le défaut.
       Sans délai, tout arriverait dans la même image et A4 n'existerait pas.

   Déterministe : aucune graine aléatoire, tout est dérivé du chemin demandé.
   Deux lancements de la sonde voient donc exactement la même vitrine.
   ========================================================================== */

'use strict';

const GENRES_FILM = [
  { id: 28, name: 'Action' }, { id: 12, name: 'Aventure' }, { id: 16, name: 'Animation' },
  { id: 35, name: 'Comédie' }, { id: 80, name: 'Policier' }, { id: 99, name: 'Documentaire' },
  { id: 18, name: 'Drame' }, { id: 10751, name: 'Familial' }, { id: 14, name: 'Fantastique' },
  { id: 9648, name: 'Mystère' }, { id: 878, name: 'Science-Fiction' }, { id: 53, name: 'Thriller' }
];
const GENRES_TV = [
  { id: 10759, name: 'Action & Aventure' }, { id: 16, name: 'Animation' },
  { id: 35, name: 'Comédie' }, { id: 80, name: 'Crime' }, { id: 99, name: 'Documentaire' },
  { id: 18, name: 'Drame' }, { id: 10751, name: 'Familial' }, { id: 9648, name: 'Mystère' },
  { id: 10765, name: 'Science-Fiction & Fantastique' }
];

/* Un entier stable tiré d'une chaîne : c'est ce qui remplace `Math.random`.
   Deux appels au même chemin rendent le même lot, donc deux lancements de la
   sonde sont comparables — ce qui est tout l'objet de la sonde. */
function graine(s){
  let h = 2166136261;
  for(let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
  return h;
}

function titre(media, n, g){
  const anime = (n % 7) === 0;
  const base = {
    id: 900000 + (g % 90000) + n * 11,
    poster_path: '/p' + ((g + n * 31) % 999999) + '.jpg',
    backdrop_path: '/b' + ((g + n * 57) % 999999) + '.jpg',
    overview: 'Un résumé de la longueur de ceux de TMDB, parce que le poids du texte '
            + 'compte dans le coût du rendu autant que le nombre de vignettes, et que '
            + 'les écrans en affichent une partie. ' + ((g + n) % 97),
    /* `exploitables` (app-04:9) EXIGE ces deux champs sur TOUS les résultats :
       s'il en manque un seul, la rangée entière est écartée sans message. */
    original_language: anime ? 'ja' : (n % 5 === 0 ? 'en' : 'fr'),
    genre_ids: anime ? [16, 12] : [(media === 'tv' ? GENRES_TV : GENRES_FILM)[(g + n) % 9].id, 18],
    vote_average: Math.round(((g + n * 7) % 45 + 50)) / 10,
    /* Au-dessus des planchers de votes du dépôt (80 hors plateforme, 100 au
       tri par note) : un échantillon sous le plancher serait filtré et la
       vitrine resterait vide — on mesurerait encore un écran sans contenu. */
    vote_count: 400 + ((g + n * 13) % 4000),
    popularity: 10 + ((g + n * 3) % 400)
  };
  if(media === 'tv'){
    base.name = 'Série proposée ' + n + ' · ' + (g % 997);
    base.first_air_date = '20' + String(10 + ((g + n) % 14)).padStart(2, '0') + '-04-11';
  }else{
    base.title = 'Film proposé ' + n + ' · ' + (g % 997);
    base.release_date = '20' + String(5 + ((g + n) % 19)).padStart(2, '0') + '-09-23';
  }
  return base;
}

function liste(media, cle, n){
  const g = graine(cle);
  return {
    page: 1,
    results: Array.from({ length: n }, (_, k) => titre(media, k + 1, g)),
    total_pages: 12,
    total_results: 240
  };
}

/* --------------------------------------------------------------------------
   LA RÉPONSE, par chemin. Tout ce qui n'est pas reconnu rend une liste vide
   plutôt qu'une erreur : le socle de l'app doit toujours marcher, et une
   réponse vide est un cas que le front sait traiter. Une erreur 500, elle,
   ferait mesurer le chemin de panne au lieu du chemin normal.
-------------------------------------------------------------------------- */
function repondre(chemin, params){
  const p = chemin || '';
  const cle = p + '?' + JSON.stringify(params || {});

  let m = p.match(/^\/discover\/(movie|tv)$/);
  if(m) return liste(m[1], cle, 20);

  m = p.match(/^\/genre\/(movie|tv)\/list$/);
  if(m) return { genres: m[1] === 'tv' ? GENRES_TV : GENRES_FILM };

  m = p.match(/^\/watch\/providers\/(movie|tv)$/);
  if(m) return {
    results: [
      { provider_id: 8, provider_name: 'Netflix', logo_path: '/n.jpg', display_priority: 1 },
      { provider_id: 337, provider_name: 'Disney Plus', logo_path: '/d.jpg', display_priority: 2 },
      { provider_id: 119, provider_name: 'Amazon Prime Video', logo_path: '/a.jpg', display_priority: 3 },
      { provider_id: 381, provider_name: 'Canal+', logo_path: '/c.jpg', display_priority: 4 },
      { provider_id: 350, provider_name: 'Apple TV+', logo_path: '/t.jpg', display_priority: 5 }
    ]
  };

  m = p.match(/^\/(movie|tv)\/\d+\/watch\/providers$/);
  if(m) return { results: { FR: { flatrate: [{ provider_id: 8, provider_name: 'Netflix', logo_path: '/n.jpg' }] } } };

  m = p.match(/^\/(movie|tv)\/(\d+)\/recommendations$/);
  if(m) return liste(m[1], cle, 20);

  m = p.match(/^\/person\/(\d+)\/combined_credits$/);
  if(m){
    const g = graine(cle);
    return { cast: Array.from({ length: 24 }, (_, k) => {
      const t = titre(k % 2 ? 'tv' : 'movie', k + 1, g);
      t.media_type = k % 2 ? 'tv' : 'movie';
      return t;
    }) };
  }

  /* La fiche d'un titre : `append_to_response=credits,videos` est le cas de
     l'ouverture depuis la vitrine. */
  m = p.match(/^\/(movie|tv)\/(\d+)$/);
  if(m){
    const media = m[1], id = Number(m[2]), g = graine(cle);
    const base = titre(media, 1, g);
    base.id = id;
    base.genres = (media === 'tv' ? GENRES_TV : GENRES_FILM).slice(0, 2);
    base.runtime = media === 'movie' ? 118 : undefined;
    base.episode_run_time = media === 'tv' ? [45] : undefined;
    base.status = media === 'tv' ? 'Returning Series' : 'Released';
    base.networks = media === 'tv' ? [{ id: 213, name: 'Netflix' }] : undefined;
    base.next_episode_to_air = null;
    base.seasons = media === 'tv'
      ? Array.from({ length: 4 }, (_, k) => ({ season_number: k + 1, episode_count: 10 }))
      : undefined;
    base.credits = { cast: Array.from({ length: 18 }, (_, k) => ({
      id: 7000 + k, name: 'Interprète ' + (k + 1), character: 'Rôle ' + (k + 1),
      profile_path: '/a' + k + '.jpg', order: k
    })) };
    base.videos = { results: [] };
    /* `append_to_response=season/N` : le chemin de `fetchShowFull`. */
    const ap = (params && params.append_to_response) || '';
    ap.split(',').filter(s => s.indexOf('season/') === 0).forEach(s => {
      const n = Number(s.slice(7));
      base[s] = { episodes: Array.from({ length: 10 }, (_, k) => ({
        episode_number: k + 1, name: 'Épisode ' + (k + 1), season_number: n,
        air_date: '2024-0' + (1 + (n % 9)) + '-1' + (k % 10),
        runtime: 45, still_path: '/s' + n + '_' + k + '.jpg'
      })) };
    });
    return base;
  }

  m = p.match(/^\/(search)\/(movie|tv|multi)$/);
  if(m) return liste(m[2] === 'tv' ? 'tv' : 'movie', cle, 20);

  return { page: 1, results: [], total_pages: 0, total_results: 0 };
}

module.exports = { repondre: repondre, GENRES_FILM: GENRES_FILM, GENRES_TV: GENRES_TV };
