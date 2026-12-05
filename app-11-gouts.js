"use strict";
/* ---------------------------------------------------------------------------
   Le profil de goût, et les suggestions qui en découlent.

   Parti pris, discuté avec Adrien : on ne demande RIEN pour commencer. L'app
   sait déjà ce qu'il regarde, ce qu'il finit, dans quels genres — un
   questionnaire à l'inscription exigerait un effort avant d'avoir rien rendu,
   et se périmerait. Le profil se déduit donc de la bibliothèque, et un écran
   « Mes goûts » permet ensuite de l'affiner : ajouter des acteurs, écarter un
   genre. Le formulaire existe, mais il est proposé, jamais imposé.

   Ce que la vitrine doit montrer, mot pour mot : « un mélange de film et
   série », « des choses qu'on n'a jamais vues ou de nouvelles sorties ».
   Depuis, chaque puce a sa propre vitrine : « Tout » mêle séries, films et
   animés ; les trois autres cadrent. Deux règles ne bougent jamais — on retire
   ce qui est déjà dans la bibliothèque, et on dit d'où vient chaque proposition.
--------------------------------------------------------------------------- */

/* Le bloc de préférences. Absent des bases d'avant : on le crée au démarrage. */
function migrerGouts(){
  if(!db.gouts || typeof db.gouts !== 'object') db.gouts = {};
  const g = db.gouts;
  /* C4 (09/08) — les dates par sous-bloc. Contrôle de PRÉSENCE seulement : la
     recopie de l'ancienne date globale sur chaque bloc est une transformation
     ponctuelle, et sa place est dans le registre des migrations (app-01, n° 4).
     Ici on garantit juste que l'objet existe — cette fonction tourne aussi sur
     un `db.gouts` arrivé d'un autre appareil, où la clé peut manquer sans que
     `db.v` l'avoue. Sans elle, un bloc vaudrait `undefined` et `Number()` le
     ramènerait à 0 : le premier distant venu gagnerait tout. */
  if(!g.majBlocs || typeof g.majBlocs !== 'object' || Array.isArray(g.majBlocs)) g.majBlocs = {};
  /* Les genres que l'on aime, choisis à la main. Vide = on déduit.

     POINT 11 (02/08) — CETTE CLÉ EST REMPLACÉE PAR `genresFam`, ET ELLE RESTE.
     Elle n'est plus écrite par cet écran ; elle l'est encore par l'inscription
     (app-13), et elle est encore LUE en repli partout (voir `genresDeclares`).
     Elle est conservée telle quelle PENDANT UNE VERSION, pour qu'un retour en
     arrière reste possible : la sauvegarde en ligne d'Adrien la contient, et
     une base restaurée depuis un appareil resté en v86 doit continuer de
     marcher. On la retirera quand plus rien ne pourra la ramener. */
  if(!Array.isArray(g.genres)) g.genres = [];
  /* Les genres que l'on ne veut plus voir, quoi qu'en dise la déduction.
     UNE SEULE LISTE, et pas trois : « jamais d'horreur » ne se dit pas par
     famille. `tamiser` la fait déjà valoir sur les deux taxonomies à la fois
     (les DEUX identifiants, voir le commentaire du LOT C là-bas), donc rien ne
     manque. Le point 11 ne parle que des genres AIMÉS. */
  if(!Array.isArray(g.exclus)) g.exclus = [];
  /* Les acteurs favoris : {id, nom}. C'est la seule chose qu'on ne sait pas
     deviner sans aller chercher le casting de toute la bibliothèque. */
  if(!Array.isArray(g.acteurs)) g.acteurs = [];
  /* L'écran a-t-il déjà été proposé ? On ne le propose qu'une fois. */
  if(typeof g.propose !== 'boolean') g.propose = false;
  /* D5 — les graines d'amorçage : {media, id, nom, famille}. Ce sont des titres
     qu'on dit avoir aimés SANS les mettre dans la bibliothèque — de quoi faire
     démarrer les suggestions le premier jour, quand rien n'a encore été vu. */
  if(!Array.isArray(g.graines)) g.graines = [];
  /* La grille d'amorçage a-t-elle été refermée ? Elle ne se rouvre pas toute
     seule : on en sort par un bouton, et la bibliothèque prend le relais. */
  if(typeof g.amorcageFait !== 'boolean') g.amorcageFait = false;
  /* Les plateformes auxquelles la personne est abonnée : {id, nom, logo}.
     C'est la seule chose que l'app ne peut pas deviner — savoir qu'on regarde
     des séries Netflix ne dit pas qu'on paie Netflix. Le déclarer évite en
     prime le sondage à dix-neuf requêtes qui essayait de reconnaître les
     plateformes d'abonnement parmi les boutiques de location. */
  if(!Array.isArray(g.plates)) g.plates = [];
  /* La question a-t-elle été posée ? On ne la repose pas, même sans réponse. */
  if(typeof g.platesDemande !== 'boolean') g.platesDemande = false;
  /* Les suggestions se limitent-elles aux plateformes déclarées ? Non par
     défaut : mieux vaut découvrir un titre et savoir qu'il faut le louer que
     de ne jamais le croiser. */
  if(typeof g.suggMesPlates !== 'boolean') g.suggMesPlates = false;
  /* Date du dernier calcul des suggestions, pour ne les refaire qu'une fois
     par jour — chaque source coûte une requête. */
  if(typeof g.jour !== 'string') g.jour = '';
  /* E7 — les suggestions se limitent-elles à l'anglophone et à l'Europe de
     l'Ouest ? Oui par défaut : c'est le comportement actuel, et le changer
     sans qu'on le demande ferait bouger l'écran de tout le monde. */
  if(typeof g.toutesOrigines !== 'boolean') g.toutesOrigines = false;
  /* LOT A — les sous-genres d'animé retenus (§5.6). Le genre « Animation » ne
     sépare rien côté animé : tout y est étiqueté Animation + Action & Aventure.
     La clé est posée ici parce que le contrat de données du lot l'exige et
     qu'elle doit entrer dans la synchro dès maintenant ; l'écran qui la remplit
     appartient au parcours d'inscription, donc à un autre lot. */
  if(!Array.isArray(g.animeSous)) g.animeSous = [];
  /* LOT A — les titres dont on a déclaré, en plein duel, ne pas les avoir vus.
     Le paquet du duel vient de titres SUPPOSÉS vus ; sans mémoire, le même
     titre inconnu reviendrait à chaque session et il faudrait le récuser
     indéfiniment. Ce n'est pas un avis : ça ne dit rien du goût, seulement que
     la bibliothèque se trompe sur ce titre. */
  if(!Array.isArray(g.pasVus)) g.pasVus = [];
  /* SPEC-04 lot C — les deux interrupteurs de l'IA, ÉTEINTS PAR DÉFAUT (§4.5 :
     c'est un opt-in, pas un opt-out). Deux drapeaux et pas un seul : le §6 de
     SPEC-05 tranche que l'IA de la Recherche s'éteint séparément de celle de
     Découvrir. Un objet plutôt que deux booléens à plat, pour que le sous-bloc
     de synchro `ia` n'ait qu'une clé à porter. */
  /* SPEC-05 §2 — LES AMBIANCES : des filtres nommés, créés par la personne.
     Plafond de 12 (spec), sous-bloc de synchro `ambiances` — elles se fusionnent
     donc sans écraser les genres ni les plateformes réglés le même jour sur
     l'autre appareil, ce qui est très exactement le mécanisme de C4. */
  /* SPEC-06 §6.2 — les graines d'amorçage SUSPENDUES par un « je ne l'ai pas
     vu ». Elles voyagent avec `graines`, dans le même sous-bloc : elles n'ont
     de sens que par rapport à lui. */
  if(!Array.isArray(g.grainesSuspendues)) g.grainesSuspendues = [];
  if(!Array.isArray(g.ambiances)) g.ambiances = [];
  /* RETOUR-01 POINT 4 (11/08/2026) — L'IA EST ACTIVE PAR DÉFAUT, décision
     d'Adrien. Les deux interrupteurs étaient à l'ARRÊT à la livraison
     (opt-in) ; le résultat mesuré en prod est que l'IA n'a jamais été appelée
     une seule fois : journal vide, zéro requête vers `/ia`. Un opt-in qui ne
     se voit pas est un opt-in que personne ne trouve. Le sens s'inverse donc :
     l'IA marche, et l'interrupteur des Réglages sert à la COUPER.

     LE PASSAGE DES BASES EXISTANTES. Poser le défaut à `true` ne suffit pas :
     une base déjà migrée porte `false` en dur, et la ligne ne la toucherait
     jamais. `g.iaV` est le marqueur de version de ce sous-bloc — absent, on
     rallume les deux interrupteurs UNE FOIS, puis on pose le marqueur. Une
     personne qui coupe l'IA après ce passage garde son choix pour de bon : le
     marqueur est déjà là, la bascule ne repasse pas.
     C'est la seule fois où ce lot écrit un réglage à la place de quelqu'un, et
     c'est le sens même de la décision — sans quoi le point 4 ne changerait
     rien pour la seule base qui existe. */
  if(!g.ia || typeof g.ia !== 'object' || Array.isArray(g.ia)) g.ia = {};
  if(g.iaV !== 2){
    g.ia.decouvrir = true;
    g.ia.recherche = true;
    g.iaV = 2;
  }
  if(typeof g.ia.decouvrir !== 'boolean') g.ia.decouvrir = true;
  if(typeof g.ia.recherche !== 'boolean') g.ia.recherche = true;
  /* POINT 2 (02/08) — LES TITRES RÉPONDUS 🤷, sous la forme « media:id ».
     C'est une VRAIE réponse — « je l'ai vu, il ne m'a rien fait, ne me le
     redemande pas » — et non l'absence d'avis, qui existait déjà.

     POURQUOI ICI ET PAS DANS `db.avis`. Le brief demandait de rouvrir le
     contrat `v: 1 | -1` pour y écrire `v: 0`. Deux fonctions d'app-01
     l'interdisent, et app-01 est hors du périmètre de ce lot :
       · `reparerAvis` SUPPRIME tout avis dont le `v` ne vaut ni 1 ni -1, et
         elle tourne à CHAQUE lancement — un 🤷 posé le soir aurait disparu au
         matin, et la question serait revenue ;
       · `fusionnerAvis` IGNORE à la réception tout avis dont le `v` ne vaut ni
         1 ni -1 — le 🤷 ne serait donc jamais arrivé sur le second appareil,
         même en montant dans `payload()`.
     Écrire `v: 0` dans `db.avis` revenait donc à écrire dans un seau percé.
     `db.gouts` est porté par la synchro (`payload()` l'emporte en entier), il
     appartient à ce fichier, et `reparerAvis` n'y touche pas : le 🤷 y survit
     au redémarrage ET au changement de téléphone. Contrepartie assumée, la
     même que pour `pasVus` et `graines` : les goûts se remplacent EN BLOC sur
     LE 🤷 A DÉMÉNAGÉ : il vit dans `db.avis`, avec `v: 0`, comme le contrat
     rouvert au point 2 le demande — il se fusionne donc ligne à ligne, comme
     les deux pouces, et pas en bloc sur une date. Cette clé n'existe plus que
     le temps de reverser les bases écrites entre deux versions de ce lot. */
  migrerNeutres();
  /* POINT 11 (02/08) — les trois listes de genres déclarés. La recopie de
     l'ancienne clé se fait dans `migrerGenresFam`, appelée ici ET à chaque
     modification des goûts : l'inscription écrit encore `g.genres` APRÈS ce
     démarrage-ci, et une migration qui ne tournerait qu'au lancement laisserait
     les trois listes vides jusqu'au lendemain. */
  migrerGenresFam();
}

/* ===========================================================================
   POINT 11 (02/08) — TROIS LISTES DE GENRES DÉCLARÉS, UNE PAR FAMILLE

   Adrien, le 02/08 : « je propose qu'il y ait des genres pour les séries, pour
   les films et pour les animés, comme ça l'un n'impacte pas l'autre. »

   CE QUE ÇA RÉPARE, ET QUI NE SE VOYAIT PAS. `db.gouts.genres` était UNE seule
   liste, alimentée par les DEUX taxonomies de TMDB, qui ne se recouvrent pas.
   Il a fallu une table de traduction (`GENRE_SERIE`, app-04) pour faire passer
   un nom d'un média à l'autre — et le commentaire de cette table admet que SIX
   libellés de films n'ont AUCUN équivalent en séries : Histoire, Horreur,
   Musique, Romance, Sport, Thriller. Cocher « Horreur » ne produisait donc rien
   du côté des séries, EN SILENCE. Avec trois listes, chacune parle sa propre
   langue et il n'y a plus de genre orphelin : le défaut disparaît à la racine
   au lieu d'être rattrapé par une table.

   TROIS FAMILLES, LES MÊMES QUE PARTOUT AILLEURS — `film`, `serie`, `anime` :
   celles des puces de la Recherche (`RECH_FAMILLES`, app-12), celles du duel
   (`DUEL_FAMILLES`, plus bas), celles que `genreUtile(nom, famille)` (app-04)
   attend. Un seul vocabulaire sert partout, et c'est ce qui permet de réutiliser
   les mêmes puces à l'écran.

   ET LES ANIMÉS NE PARLENT PAS LA MÊME LANGUE QUE LES DEUX AUTRES. Le code le
   dit déjà en tête de `RECH_ANIMES` (app-12) : « le genre TMDB ne dit
   littéralement rien d'un animé, tout y est étiqueté Animation + Action &
   Adventure ». Proposer la liste des genres de séries sur les animés, ce serait
   offrir trois cases qui disent toutes la même chose. La liste « animés » est
   donc celle des SOUS-GENRES PAR MOTS-CLÉS mesurés le 31/07 — shōnen, seinen,
   shōjo, isekai, mecha, tranche de vie, psychologique, dark fantasy, sport —
   LUE dans `RECH_ANIMES` et pas recopiée ici. Deux vocabulaires, un par nature
   de famille ; c'est assumé et c'est écrit à chaque endroit qui les croise.
=========================================================================== */

const GOUT_FAMILLES = ['film','serie','anime'];

/* Le média TMDB d'une famille. Les animés sont des séries, comme partout
   ailleurs dans le dépôt (`cadreSugg('anime')`, `RECH_FAMILLES`). */
function mediaFamilleGout(famille){ return famille === 'film' ? 'movie' : 'tv'; }

/* ---------- Faire passer un nom d'une taxonomie à l'autre ----------

   AUCUNE DE CES TROIS FONCTIONS NE LIT `genresTMDB`, et ce n'est pas un détail :
   `genresTMDB` n'est pas persisté, il se charge par le réseau à la demande
   (`chargerGenres`, app-04). Or la migration tourne AU DÉMARRAGE, avant toute
   requête. Une traduction qui aurait interrogé `genreParNom` aurait rendu
   `null` sur tout et VIDÉ les goûts d'Adrien au premier lancement. On ne se
   sert donc que de tables statiques, toutes déjà écrites ailleurs. */

/* Ce nom appartient-il à la SEULE taxonomie des séries ? La réponse est déjà
   écrite : `GENRE_FR` (app-04) recense exactement les sept libellés que TMDB
   laisse en anglais côté séries — Action & Adventure, Kids, News, Reality,
   Soap, Talk, War & Politics — et ce sont précisément ceux que la taxonomie des
   films ne connaît pas. Un nom traduit par `libelleGenre` est donc un nom de
   série, et aucun de ces sept n'a besoin d'être recopié ici. */
function estGenreSerieSeul(nom){
  return typeof libelleGenre === 'function' && libelleGenre(nom) !== nom;
}

/* Le même goût, dit dans la langue des FILMS — ou rien du tout quand il n'existe
   pas de ce côté (News, Reality, Soap, Talk). `genreCanon` (app-04) ramène les
   trois libellés de séries qui ont un jumeau film ; `INSC_GENRE_TV` (app-13) en
   ajoute un quatrième que `genreCanon` ne connaît pas, Kids → Familial. */
function nomGenreFilm(nom){
  let n = (typeof genreCanon === 'function') ? genreCanon(nom) : nom;
  if(estGenreSerieSeul(n) && typeof INSC_GENRE_TV !== 'undefined' && INSC_GENRE_TV[n])
    n = INSC_GENRE_TV[n];
  return estGenreSerieSeul(n) ? '' : n;
}

/* Le même goût, dit dans la langue des SÉRIES — ou rien du tout pour les six
   orphelins. C'est LE cas que le point 11 existe pour rendre visible : ils ne
   sont pas traduits en silence, ils ne franchissent tout simplement pas la
   frontière, et la liste « séries » ne les propose donc jamais. */
function nomGenreSerie(nom){
  if(estGenreSerieSeul(nom)) return nom;              // déjà un libellé de séries
  const film = nomGenreFilm(nom);
  if(!film) return nom;
  const orphelins = (typeof INSC_GENRES_FILM_SEUL !== 'undefined') ? INSC_GENRES_FILM_SEUL : [];
  if(orphelins.indexOf(film) >= 0) return '';
  return (typeof GENRE_SERIE === 'object' && GENRE_SERIE[String(film).toLowerCase()]) || film;
}

/* ---------- Les sous-genres d'animé ----------
   Lus dans `RECH_ANIMES` (app-12), jamais recopiés : c'est la même mesure du
   31/07 qui sert à la Recherche et à cet écran, et deux listes qui divergent
   valent moins que pas de liste du tout. */
function sousGenresAnime(){
  return (typeof RECH_ANIMES !== 'undefined' && Array.isArray(RECH_ANIMES)) ? RECH_ANIMES : [];
}
/* La clé de `db.gouts.animeSous` (posée par l'inscription, app-13) vers
   l'identifiant de `RECH_ANIMES`. Les deux listes disent la même chose avec des
   clés différentes — l'inscription écrit « tranche de vie », la Recherche
   l'appelle `tranche` et l'affiche « tranche de vie ». On rapproche donc sur
   l'identifiant PUIS sur le mot affiché, accents ôtés : `shonen` doit retrouver
   « shōnen », et le macron ne se devine pas au clavier. */
function cleSousGenreAnime(cle){
  const c = (typeof normPf12 === 'function') ? normPf12(cle) : String(cle||'').toLowerCase();
  if(!c) return '';
  const s = sousGenresAnime().find(x=>{
    const id = (typeof normPf12 === 'function') ? normPf12(x.id) : String(x.id).toLowerCase();
    const mot = (typeof normPf12 === 'function') ? normPf12(x.mot) : String(x.mot||'').toLowerCase();
    return id === c || mot === c;
  });
  return s ? s.id : '';
}

/* ---------- LA MIGRATION ----------

   L'ancienne liste est recopiée dans les trois, et LA COPIE N'ÉCRASE JAMAIS :
   elle ajoute ce qui manque. C'est ce qui garantit la promesse — aucun goût
   déclaré ne disparaît à la mise à jour — sans reprendre au passage un genre
   que la personne vient de décocher à la main.

   ELLE SE REJOUE QUAND L'ANCIENNE CLÉ BOUGE, et pas seulement au premier
   démarrage : `genresFamDe` retient la signature des deux clés d'origine
   (`genres` et `animeSous`) telles qu'elles étaient à la dernière copie. C'est
   ce qui fait que l'inscription — qui écrit encore `g.genres`, et APRÈS le
   démarrage — pré-remplit bien les trois listes sans qu'on ait à toucher à son
   parcours. Deux `join` par appel : on peut se permettre de la rejouer à chaque
   modification des goûts. */
function migrerGenresFam(){
  const g = db.gouts;
  if(!g || typeof g !== 'object') return false;
  if(!g.genresFam || typeof g.genresFam !== 'object' || Array.isArray(g.genresFam))
    g.genresFam = {};
  GOUT_FAMILLES.forEach(f=>{ if(!Array.isArray(g.genresFam[f])) g.genresFam[f] = []; });
  const sign = (g.genres||[]).join('§') + '#' + (g.animeSous||[]).join('§');
  if(g.genresFamDe === sign) return false;
  GOUT_FAMILLES.forEach(f=>{
    goutsAnciensVers(f).forEach(n=>{
      if(g.genresFam[f].indexOf(n) < 0) g.genresFam[f].push(n);
    });
  });
  g.genresFamDe = sign;
  return true;
}

/* Ce que l'ancienne clé donne pour une famille. Séparé de la migration pour une
   raison précise : c'est AUSSI le repli de lecture (voir `genresDeclares`), et
   la traduction doit être la même des deux côtés — sinon une base non encore
   migrée et la même base migrée ne diraient pas la même chose. */
function goutsAnciensVers(famille){
  const g = db.gouts || {};
  const out = [];
  if(famille === 'anime'){
    (g.animeSous||[]).forEach(c=>{
      const id = cleSousGenreAnime(c);
      if(id && out.indexOf(id) < 0) out.push(id);
    });
    return out;
  }
  (g.genres||[]).forEach(n=>{
    const t = famille === 'serie' ? nomGenreSerie(n) : nomGenreFilm(n);
    if(t && out.indexOf(t) < 0) out.push(t);
  });
  return out;
}

/* LA LISTE DÉCLARÉE D'UNE FAMILLE — le seul point d'entrée en lecture.

   Tant que la migration n'a jamais tourné (`genresFamDe` absent), c'est
   l'ancienne clé qui fait foi, traduite à la volée. Ce repli n'est pas une
   commodité de transition : la sauvegarde en ligne peut à tout moment ramener
   un `db.gouts` écrit par un appareil resté en v86, et `fusionnerDB` remplace
   le bloc EN ENTIER (app-01). Sans ce repli, une synchro venue de l'ancien
   téléphone viderait les trois listes.

   Une fois la migration passée, la liste de la famille fait foi MÊME VIDE : on
   doit pouvoir tout décocher sans que l'ancienne clé ne ressuscite les cases. */
function genresDeclares(famille){
  const g = db.gouts || {};
  const l = (g.genresFam || {})[famille];
  if(g.genresFamDe != null && Array.isArray(l)) return l.slice();
  if(Array.isArray(l) && l.length) return l.slice();
  return goutsAnciensVers(famille);
}

/* Les mots-clés TMDB des sous-genres d'animé déclarés, prêts pour `with_keywords`.
   C'est ce qui fait que la troisième liste SERT à quelque chose : sans elle, on
   aurait ajouté un écran de cases qui ne pilote rien. Les identifiants viennent
   de `RECH_ANIMES`, ils ont été mesurés, ils ne se devinent pas. Le « | » est un
   OU chez TMDB — « shōnen OU mecha » décrit ce qu'on voulait dire, le ET ne
   décrirait presque rien. */
function motsClesAnimeRetenus(){
  const out = [];
  genresDeclares('anime').forEach(id=>{
    const s = sousGenresAnime().find(x => x.id === id);
    if(s && s.mots && out.indexOf(s.mots) < 0) out.push(s.mots);
  });
  return out.join('|');
}

/* Combien de genres ont été déclarés, toutes familles confondues et SANS
   compter deux fois le même. « Action » côté films et « Action & Adventure »
   côté séries sont un seul goût : les additionner referait le défaut du point 8
   des retours de la v85, en chiffres cette fois. */
function genresDeclaresFondus(){
  const out = [];
  ['film','serie'].forEach(f=> genresDeclares(f).forEach(n=>{
    const c = (typeof genreCanon === 'function') ? genreCanon(n) : n;
    if(out.indexOf(c) < 0) out.push(c);
  }));
  genresDeclares('anime').forEach(id=>{ if(out.indexOf(id) < 0) out.push(id); });
  return out;
}

/* B8 — toute modification des goûts est datée. C'est cet horodatage qui
   départage deux appareils à la synchro. Passer par une fonction plutôt que de
   le poser à la main dans les sept endroits qui modifient : le huitième aurait
   été oublié.

   C4 (09/08) — ELLE PREND MAINTENANT LE NOM DU SOUS-BLOC TOUCHÉ.
   Une seule date pour tout `db.gouts`, ça voulait dire qu'un « Pas pour moi »
   sur une suggestion écrasait à la synchro suivante les genres, les acteurs et
   les plateformes réglés le même jour sur l'autre appareil. Chaque écrivain
   dit désormais ce qu'il a touché, et `fusionnerGouts` (app-01) arbitre bloc
   par bloc. Les noms valides sont les clés de `GOUT_BLOCS`, déclaré là-bas.

   PLUSIEURS NOMS SONT ACCEPTÉS : `duelPasVu` touche `pasVus` ET `graines` d'un
   seul geste, il n'y a pas de raison de l'obliger à appeler deux fois.

   SANS NOM, ON DATE TOUT. C'est l'ancien comportement, et c'est le repli sûr :
   un appelant qui oublie de se nommer écrase comme avant — défaut connu et
   borné — au lieu de ne rien dater, ce qui lui ferait perdre sa modification
   dès la première synchro. Entre deux mauvais défauts, on prend le moins
   grave. Un nom inconnu est ignoré, donc traité comme une absence de nom. */
function toucheGouts(){
  const blocs = Array.prototype.slice.call(arguments).filter(n => GOUT_BLOCS[n]);
  if(db.gouts){
    /* POINT 11 — LA MIGRATION SE REJOUE ICI, et c'est le meilleur endroit du
       fichier pour la poser : c'est déjà le passage obligé de toute
       modification des goûts, y compris celles de l'inscription (app-13, qui
       écrit encore `g.genres`). Le raisonnement qui a fait naître cette
       fonction — « passer par une fonction plutôt que de le poser à la main
       dans les sept endroits qui modifient : le huitième aurait été oublié » —
       vaut mot pour mot pour la recopie. Elle ne fait rien quand rien n'a
       bougé : deux `join` et une comparaison de chaînes. */
    migrerGenresFam();
    const t = Date.now();
    /* `maj` continue d'être écrit et de monter au serveur : un appareil resté
       en v88 arbitre encore dessus et doit continuer de fonctionner. */
    db.gouts.maj = t;
    if(!db.gouts.majBlocs || typeof db.gouts.majBlocs !== 'object' || Array.isArray(db.gouts.majBlocs))
      db.gouts.majBlocs = {};
    (blocs.length ? blocs : Object.keys(GOUT_BLOCS)).forEach(n=>{ db.gouts.majBlocs[n] = t; });
  }
  saveDB();
}

/* ===========================================================================
   LOT A — LE SIGNAL D'APPRÉCIATION

   Tout ce qui précède reposait sur une équation fausse : vu = aimé. Un titre
   terminé devenait un modèle à copier, alors qu'on finit des séries par
   habitude. Ce bloc récolte ce qui a été RÉELLEMENT aimé, et rien d'autre.

   Une seule règle gouverne toute la section : l'app ne déduit rien à la place
   de la personne. Un avis se déclare, il ne se devine pas — et partout où on
   en demande un, il faut pouvoir dire « je ne peux pas répondre ». Sans cette
   porte de sortie, on récolte du bruit en croyant récolter du signal.
=========================================================================== */

/* L'avis porté sur un titre : 1, -1, ou 0 quand il n'y en a pas.
   Zéro et « pas d'avis » sont la même chose ici parce qu'aucun appelant n'a
   besoin de les distinguer ; là où la distinction compte (le poids), c'est
   `poidsTitre` qui tranche. */
function avisDe(media, id){
  const a = db.avis && db.avis[media] && db.avis[media][String(id)];
  return (a && (a.v === 1 || a.v === -1)) ? a.v : 0;
}
const aAime    = (media, id)=> avisDe(media, id) === 1;
const aPasAime = (media, id)=> avisDe(media, id) === -1;

/* ---------- POINT 2 (02/08) — LE TROISIÈME ÉTAT, 🤷 ----------
   Adrien : « je veux pouvoir sélectionner neutre, parce que dire que je n'aime
   pas c'est quand même assez fort ». Le §1.6 décrivait déjà trois états, mais
   le troisième n'avait AUCUNE cible à l'écran : on ne l'atteignait qu'en ne
   touchant à rien. Une réponse qu'on ne peut pas donner n'est pas une réponse,
   c'est un abandon.

   Ce que 🤷 vaut, et c'est tout l'équilibre du point :
     · POIDS 1, exactement comme l'absence d'avis — `avisDe` rend 0 sur un 🤷,
       donc `poidsTitre` rend `POIDS_NEUTRE` sans qu'une ligne change. Neutre ne
       pénalise pas, sinon ce serait un 👎 déguisé et personne ne l'utiliserait ;
     · le titre SORT des listes qui redemandent un avis — c'est le rôle de
       `aRepondu`, et la seule chose que 🤷 change vraiment ;
     · le titre RESTE dans le duel : il a un ORDRE, il n'a pas de SIGNE. C'est
       la distinction que tout ce fichier tient depuis le lot A. */
/* LE 🤷 VIT DANS `db.avis`, AVEC `v: 0` — c'est le contrat rouvert au point 2,
   et il l'est aux trois endroits qui le lisent : `reparerAvis` ne l'efface plus
   au démarrage, `fusionnerAvis` le fait traverser la synchro, et `payload()`
   emportait déjà `db.avis`. Le ranger ailleurs aurait marché aussi, mais aurait
   créé une seconde source de vérité sur la même question — et une réponse à
   « tu as aimé ? » qui ne se fusionne pas ligne à ligne comme les deux autres.
   MIGRATION : les bases qui portent une liste `db.gouts.neutres` (elle n'a
   existé qu'entre deux versions de ce lot) sont reversées dans `db.avis` au
   premier passage, puis la clé est vidée. Aucun 🤷 n'est perdu. */
function migrerNeutres(){
  const g = db.gouts;
  if(!g || !Array.isArray(g.neutres) || !g.neutres.length) return;
  db.avis = db.avis || { tv:{}, movie:{} };
  g.neutres.forEach(cle=>{
    const i = String(cle).indexOf(':');
    if(i < 0) return;
    const m = cle.slice(0, i), id = cle.slice(i + 1);
    if(m !== 'tv' && m !== 'movie') return;
    db.avis[m] = db.avis[m] || {};
    if(!db.avis[m][id]) db.avis[m][id] = { v:0, quand: Date.now() };
  });
  g.neutres = [];
}
function estNeutre(media, id){
  const a = db.avis && db.avis[media];
  const e = a && a[id];
  return !!(e && e.v === 0);
}
/* « A-t-on déjà répondu sur ce titre ? » — 👍, 👎 ou 🤷. À ne pas confondre avec
   `avisDe(...) !== 0`, qui répond « ce titre porte-t-il un signe ? ». Les deux
   questions étaient la même tant qu'il n'y avait que deux réponses ; elles ne
   le sont plus, et c'est là que se cachent les régressions de ce point. */
function aRepondu(media, id){
  return avisDe(media, id) !== 0 || estNeutre(media, id);
}
/* RELECTURE DU 02/08, DÉFAUT 1.3 — IL MANQUAIT LA PIERRE TOMBALE.
   `retirerAvis` pose une date d'effacement dans `db.avisRetires` ; celle-ci
   supprimait la clé sans en poser. `fusionnerAvis` faisait donc revenir le 🤷
   depuis l'autre appareil, qu'aucun effacement daté ne contredisait — et le
   retirer à nouveau n'y changeait rien, il revenait encore. Un 🤷 est une
   réponse comme les deux autres : il s'efface comme les deux autres. */
function retirerNeutre(media, id){
  const cle = String(id);
  if(!(db.avis && db.avis[media] && db.avis[media][cle] && db.avis[media][cle].v === 0)) return;
  delete db.avis[media][cle];
  db.avisRetires = db.avisRetires || { tv:{}, movie:{} };
  db.avisRetires[media] = db.avisRetires[media] || {};
  db.avisRetires[media][cle] = Date.now();
}
/* Poser 🤷. Repasser le même bouton l'ANNULE, comme les deux pouces : trois
   cibles, un seul geste de retour, le même partout.
   `apresAvis` n'est PAS appelé quand on ne fait qu'ajouter un 🤷 : il périme la
   vitrine entière, donc une quinzaine de requêtes TMDB — or un neutre pèse
   exactement ce que pesait l'absence d'avis, la vitrine ne bougerait pas d'un
   titre. On enregistre, et c'est tout. Le cas où le profil bouge vraiment — un
   👍 ou un 👎 remplacé par un 🤷 — passe par `retirerAvis`, qui périme déjà. */
function poserNeutre(media, id){
  if(estNeutre(media, id)){ retirerNeutre(media, id); saveDB(); return 0; }
  /* Deux réponses ne coexistent pas sur un même titre. */
  if(avisDe(media, id) !== 0) retirerAvis(media, id);
  db.avis = db.avis || { tv:{}, movie:{} };
  db.avis[media] = db.avis[media] || {};
  db.avis[media][String(id)] = { v:0, quand: Date.now() };
  saveDB();
  return 0;
}

/* Poser un avis. Repasser le même pouce l'ANNULE — c'est le seul geste de
   retour disponible sur la barre, qui n'a pas de bouton « Annuler », et c'est
   aussi ce qui permet de reprendre un 👎 depuis « Écartés » d'un seul appui. */
function poserAvis(media, id, v){
  if(v !== 1 && v !== -1) return retirerAvis(media, id);
  db.avis = db.avis || { tv:{}, movie:{} };
  db.avis[media] = db.avis[media] || {};
  const cle = String(id);
  if(avisDe(media, id) === v) return retirerAvis(media, id);
  db.avis[media][cle] = { v:v, quand: Date.now() };
  /* Un avis posé efface la trace de son effacement : sinon la synchro suivante
     verrait un effacement plus récent que l'avis et le reprendrait. */
  if(db.avisRetires && db.avisRetires[media]) delete db.avisRetires[media][cle];
  /* POINT 2 — un pouce chasse le 🤷 posé avant lui. Sans ça un titre porterait
     deux réponses à la fois, et les écrans se contrediraient l'un l'autre. */
  if(estNeutre(media, id)){ retirerNeutre(media, id); toucheGouts('divers'); }
  apresAvis();
  return v;
}
function retirerAvis(media, id){
  const cle = String(id);
  if(db.avis && db.avis[media]) delete db.avis[media][cle];
  db.avisRetires = db.avisRetires || { tv:{}, movie:{} };
  db.avisRetires[media] = db.avisRetires[media] || {};
  db.avisRetires[media][cle] = Date.now();
  apresAvis();
  return 0;
}
/* Un avis change ce que l'app croit savoir : la vitrine doit répondre TOUT DE
   SUITE. C'est le contrat du §3.9 — un geste qui ne change rien à l'écran est
   un geste qu'on ne refait pas. `saveDB` déclenche la synchro et `veilleBiblio`
   par-dessus ; `oublierSuggestions` force le recalcul sans attendre les 24 h de
   cache, qui feraient passer le pouce pour inopérant. */
function apresAvis(){
  if(typeof oublierSuggestions === 'function') oublierSuggestions();
  saveDB();
}

/* ---------- Le poids d'un titre dans le profil de goût ----------
   Règle commune à tous les lots, elle ne se discute pas :
     👍 → 2 · aucun avis → 1 · 👎 → 0, c'est-à-dire exclu.
   Les titres non qualifiés comptent à moitié plutôt que zéro : sans ça, au
   premier lancement personne n'a de 👍, donc personne n'a de suggestions. Une
   falaise, là où il faut une pente. */
const POIDS_AIME = 2, POIDS_NEUTRE = 1, POIDS_ECARTE = 0;
function poidsTitre(media, id){
  const v = avisDe(media, id);
  return v === 1 ? POIDS_AIME : v === -1 ? POIDS_ECARTE : POIDS_NEUTRE;
}

/* Les titres explicitement écartés, pour la liste du même nom dans Mes goûts.
   Sans retour en arrière possible, on cesse de voter — c'est le garde-fou
   nommé dans la spec, et il n'a de sens que si l'écran existe. */
function titresEcartes(){
  const out = [];
  Object.keys((db.avis && db.avis.tv) || {}).forEach(id=>{
    if(avisDe('tv', id) !== -1) return;
    const s = db.shows[id];
    out.push({ media:'tv', id:id, nom:(s && s.name) || 'Titre retiré de ta liste',
               affiche:(s && s.poster) || null, quand:db.avis.tv[id].quand || 0 });
  });
  Object.keys((db.avis && db.avis.movie) || {}).forEach(id=>{
    if(avisDe('movie', id) !== -1) return;
    const m = db.movies[id];
    out.push({ media:'movie', id:id, nom:(m && m.title) || 'Titre retiré de ta liste',
               affiche:(m && m.poster) || null, quand:db.avis.movie[id].quand || 0 });
  });
  /* SPEC-06 §6.2 — LES TITRES RÉCUSÉS EN PLEIN DUEL REJOIGNENT CETTE LISTE.
     Ce n'est pas un avis — ça ne dit rien du goût, seulement que la
     bibliothèque se trompe sur ce titre — d'où la mention distincte : un 👎 et
     un « pas vu » ne se reprennent pas pour les mêmes raisons, et l'écran ne
     doit pas laisser croire le contraire. */
  ((db.gouts && db.gouts.pasVus) || []).forEach(c=>{
    const i = String(c).indexOf(':');
    if(i < 0) return;
    const media = String(c).slice(0, i), id = String(c).slice(i + 1);
    if(media !== 'tv' && media !== 'movie') return;
    const o = media === 'tv' ? db.shows[id] : db.movies[id];
    /* CORRECTION DE RELECTURE — UNE GRAINE RÉCUSÉE N'EST PAS DANS LA
       BIBLIOTHÈQUE, par construction : c'est un titre qu'on a dit avoir aimé
       SANS l'ajouter. Elle s'affichait donc « Titre écarté du duel », sans nom
       ni affiche — impossible de savoir ce qu'on reprend, alors que le §6.2
       promet précisément qu'« on peut le reprendre ». `grainesSuspendues` porte
       le nom : on le lit. */
    const gr = ((db.gouts && db.gouts.grainesSuspendues) || [])
      .find(x => x && x.media === media && String(x.id) === String(id));
    out.push({ media:media, id:id, pasVu:true,
               nom:(o && (o.name || o.title)) || (gr && gr.nom) || 'Titre écarté du duel',
               affiche:(o && o.poster) || null, quand:0 });
  });
  return out.sort((a,b)=>b.quand-a.quand);
}

/* ===========================================================================
   LOT A — LE MODÈLE DE GOÛT (chapitre 2)

   Deux erreurs à ne pas commettre, et le code les évite explicitement :

   1. LE GENRE EST TROP GROS. Mesuré sur TMDB : « comédie » seul rend 173 456
      titres, « comédie + enquête policière » en rend 379. Un genre ne dit pas
      un goût — d'où le taux, qui au moins dit lesquels on aime.

   2. UN GOÛT N'EST PAS UNIQUE. On peut adorer la SF exigeante ET les comédies
      familiales ; la moyenne des deux ne ressemble à ni l'une ni l'autre. D'où
      DEUX moteurs séparés, `moteurHabitude` et `moteurCoeur`, qu'il ne faut
      JAMAIS fondre dans un même calcul.
=========================================================================== */

/* Un genre ne compte qu'à partir de ce nombre de titres vus. En dessous, le
   taux n'est pas une mesure : c'est un accident. « 1 vu, 1 aimé » ferait un
   genre à 100 % qui gouvernerait tout l'écran. */
const GENRE_PLANCHER = 3;

/* Tous les titres VUS d'une famille, avec leur média, leur nom et leurs genres.
   Un titre ajouté et jamais ouvert n'en est pas : il ne dit rien, ni dans un
   sens ni dans l'autre. C'est la matière première des deux moteurs et du duel,
   d'où une seule fonction pour les trois. */
function titresVus(famille){
  const out = [];
  Object.values(db.shows).forEach(s=>{
    /* Sur le nombre d'épisodes cochés et non sur `statutSerie` : une série mise
       en pause porte le statut « pause », qui masque le fait qu'on ne l'ait
       jamais ouverte. Même critère que `genresDeduits` et `famillesVues`. */
    if(!s || !progress(s).watched) return;
    const f = familleDe(s, 'tv');
    if(famille && f !== famille) return;
    out.push({ media:'tv', id:String(s.id), nom:s.name, famille:f,
               genres:s.genres || [], affiche:s.poster || null,
               date:s.first || null, fini:isFinished(s), part:progress(s).pct });
  });
  Object.values(db.movies).forEach(m=>{
    if(!m || !m.seen) return;
    if(famille && famille !== 'film') return;
    out.push({ media:'movie', id:String(m.id), nom:m.title, famille:'film',
               genres:m.genres || [], affiche:m.poster || null,
               date:m.date || null, fini:true, part:100 });
  });
  return out;
}

/* « Sur les SF que tu as vues, combien tu en as aimé ? » — et non « combien de
   SF as-tu vues ». Le volume mesure l'habitude, le taux mesure l'amour. Le
   drame passe de dernier à premier alors qu'il ne pèse que six titres, et c'est
   juste.
   Les titres 👎 comptent dans les VUS mais jamais dans les AIMÉS : c'est ce qui
   fait chuter le taux d'un genre qu'on subit. */
function tauxParGenre(famille){
  const par = {};
  titresVus(famille).forEach(t=>{
    const v = avisDe(t.media, t.id);
    (t.genres || []).forEach(g=>{
      const e = par[g] || (par[g] = { genre:g, vus:0, aimes:0, poids:0 });
      e.vus++;
      if(v === 1) e.aimes++;
      e.poids += poidsTitre(t.media, t.id) * (t.fini ? 1.5 : 1);
    });
  });
  return Object.values(par).map(e=>
    Object.assign(e, { taux: e.vus ? e.aimes / e.vus : 0, mesurable: e.vus >= GENRE_PLANCHER }));
}

/* Les genres classés AU TAUX, plancher appliqué. Exposé pour les rangées de
   Découvrir, qui ne sont pas de ce lot. */
function genresParTaux(famille){
  /* B1 (09/08) — même défaut que `genresDeFamille`, même correctif : le nom
     rendu par `tauxParGenre` est le nom TMDB BRUT de la famille (« Action &
     Adventure » côté séries), `db.gouts.exclus` ne contient que du canonique.
     `estGenreExclu` canonise les deux côtés. */
  return tauxParGenre(famille)
    .filter(e => e.mesurable && e.aimes > 0 && !estGenreExclu(e.genre))
    .sort((a,b)=> b.taux - a.taux || b.vus - a.vus)
    .map(e => e.genre);
}

/* MOTEUR 1 — L'HABITUDE. Le volume, corrigé par le taux. Il confirme, il
   remplit, il rassure : « Des drames pour toi ».

   La correction est multiplicative et bornée : un genre sans aucun 👍 garde
   exactement son poids d'avant, un genre aimé à 100 % triple. C'est ce qui
   garantit qu'au premier lancement — zéro avis partout — l'ordre est
   RIGOUREUSEMENT celui d'avant ce lot. On n'a le droit de bouger l'écran de
   quelqu'un qu'à partir du moment où il a dit quelque chose. */
function moteurHabitude(famille){
  return tauxParGenre(famille)                     // B1 — filtre canonique
    .filter(e => e.poids > 0 && !estGenreExclu(e.genre))
    .map(e => ({ genre:e.genre, score: e.poids * (1 + 2 * (e.mesurable ? e.taux : 0)) }))
    .sort((a,b)=> b.score - a.score)
    .map(e => e.genre);
}

/* MOTEUR 2 — LE CŒUR. Les titres qui servent de point de départ : « Dans
   l'esprit de Whiplash ». Il part d'un favori et explore loin.

   L'ordre dit tout le raisonnement : le podium d'abord (la personne a joué, on
   la croit), les 👍 ensuite (elle l'a dit), le reste enfin (on ne sait pas, on
   ne prétend rien). Les 👎 n'y sont jamais : poids 0 veut dire exclu.
   UN SEUL 👍 SUFFIT à ouvrir la rangée — le duel n'est jamais un péage. */
function moteurCoeur(famille){
  const rang = ((db.podium || {})[famille] || []).map(String);
  return titresVus(famille)
    .filter(t => avisDe(t.media, t.id) !== -1)
    .map(t=>{
      const i = rang.indexOf(String(t.id));
      return Object.assign({}, t, {
        rang: i,
        score: (i >= 0 ? 10000 - i * 100 : 0) + (aAime(t.media, t.id) ? 1000 : 0)
               + (t.fini ? 50 : 0) + t.part });
    })
    .sort((a,b)=> b.score - a.score);
}

/* L'ÉCHELLE DE DÉGRADATION (§2.4). Ce qu'on peut faire avec ce qu'on a — et
   ce qu'il faut DIRE quand on ne peut pas. L'app ne surjoue jamais ce qu'elle
   sait : jamais « adoré » sur un simple 👍, jamais « ton préféré » sans duel. */
function niveauProfil(){
  const podium = ['film','serie','anime'].some(f => (((db.podium||{})[f])||[]).length);
  if(podium) return 'podium';
  const aime = ['tv','movie'].some(m =>
    Object.keys((db.avis && db.avis[m]) || {}).some(id => avisDe(m, id) === 1));
  if(aime) return 'aimes';
  if(titresVus().length) return 'vus';
  return 'rien';
}

/* Le titre de tête d'une famille, et de quel signal il tire sa légitimité.
   C'est ce couple, et lui seul, qui autorise une formulation à l'écran :
     'podium' → « Ton film préféré : Whiplash »
     'aime'   → « Parce que tu as aimé Whiplash »
     'vu'     → rien de tout ça : on n'a qu'un titre regardé.
   Exposé pour les rangées de Découvrir, qui ne sont pas de ce lot. */
function titrePhare(famille){
  const l = moteurCoeur(famille);
  if(!l.length) return null;
  const t = l[0];
  return Object.assign({}, t,
    { signal: t.rang >= 0 ? 'podium' : aAime(t.media, t.id) ? 'aime' : 'vu' });
}

/* Le sous-titre de la ligne « Mes goûts » dans les réglages : il doit dire en
   un coup d'œil si l'app devine toute seule ou si on lui a donné des consignes. */
function resumeGouts(){
  const g = db.gouts || {};
  /* LOT A — les pouces comptent autant que les genres cochés : ce sont eux, et
     non la déduction, qui gouvernent désormais les suggestions. Dire
     « automatique » à quelqu'un qui a déclaré vingt titres serait faux. */
  const aimes = ['tv','movie'].reduce((n,m)=>
    n + Object.keys((db.avis && db.avis[m]) || {}).filter(id => avisDe(m, id) === 1).length, 0);
  if(!goutsManuels() && !aimes) return 'Automatique, d\'après ce que tu regardes';
  const bouts = [];
  if(aimes) bouts.push(aimes + ' titre'+(aimes>1?'s':'')+' aimé'+(aimes>1?'s':''));
  /* POINT 11 — les trois listes fondues sur le nom canonique : « 4 genres »
     plutôt que « 7 genres » chez quelqu'un qui a coché Action et Comédie et
     dont la migration les a recopiés dans deux familles. */
  const nGenres = genresDeclaresFondus().length;
  if(nGenres)                bouts.push(nGenres + (nGenres>1?' genres':' genre'));
  if((g.acteurs||[]).length) bouts.push(g.acteurs.length + (g.acteurs.length>1?' acteurs':' acteur'));
  if((g.exclus||[]).length)  bouts.push(g.exclus.length + ' écarté'+(g.exclus.length>1?'s':''));
  return bouts.join(' · ');
}

/* Le profil est-il réglé à la main, ou déduit ? Sert à l'écran des réglages. */
function goutsManuels(){
  const g = db.gouts || {};
  return genresDeclaresFondus().length > 0 ||
         (g.acteurs||[]).length > 0 || (g.exclus||[]).length > 0;
}

/* ---------- Ce que l'app déduit toute seule ---------- */

/* Les genres favoris, pondérés par ce qui a réellement été regardé : une série
   finie pèse plus qu'une série ajoutée et jamais commencée. */
function genresDeduits(){
  const poids = {};
  Object.values(db.shows).forEach(s=>{
    const p = progress(s);
    if(!p.watched) return;                       // ajoutée mais jamais ouverte : ne dit rien
    const n = p.watched + (isFinished(s) ? 10 : 0);
    (s.genres||[]).forEach(g=>{ poids[g] = (poids[g]||0) + n; });
  });
  Object.values(db.movies).forEach(m=>{
    if(!m.seen) return;
    (m.genres||[]).forEach(g=>{ poids[g] = (poids[g]||0) + 5; });
  });
  return Object.keys(poids).sort((a,b)=>poids[b]-poids[a]);
}

/* Les genres réellement retenus : ceux choisis à la main s'ils existent,
   les déduits sinon — et jamais ceux qu'on a écartés.
   Ce qui a été coché à la main est retenu EN ENTIER. Le plafond de trois
   valait pour la déduction, où la queue de liste n'est que du bruit ; appliqué
   aux choix d'Adrien, il en jetait quatre sur sept sans rien dire. */
const GENRES_DEDUITS_MAX = 3;
/* POINT 11 — ELLE PREND DÉSORMAIS UNE FAMILLE, et rend la liste DANS LA LANGUE
   DE CETTE FAMILLE : des noms de genres TMDB pour `film` et `serie`, des
   identifiants de sous-genres (`shonen`, `mecha`…) pour `anime`. Demander une
   famille, c'est justement dire dans quelle langue on veut la réponse.

   L'APPEL SANS FAMILLE SURVIT, ET IL FAUT DIRE POURQUOI : deux appelants vivent
   dans `app-12-recherche.js`, qui n'appartient pas à ce lot et que personne ne
   doit toucher à deux mains. Le repli est L'UNION DE `film` ET `serie`, jamais
   la seule liste des films — un appelant qui ne précise rien n'a aucune raison
   de perdre en silence la moitié d'un profil, et l'union redonne exactement ce
   que l'ancienne liste unique produisait. Les animés en sont EXCLUS, et c'est
   le contraire d'un oubli : leurs identifiants de sous-genres ne sont pas des
   noms de genres TMDB, et les verser dans une liste que l'appelant passera à
   `genreParNom` reviendrait à lui glisser des `null` sans le dire — exactement
   la faute silencieuse que ce point existe pour supprimer.
   Les deux appels d'app-12 sont nommés dans le compte rendu du lot ; ils
   devront prendre une famille dès que ce fichier sera rouvert. */
/* B1 (09/08) — UN GENRE ÉCARTÉ SE COMPARE SUR SON NOM CANONIQUE, ici comme
   dans `genresDeFamille`. Les deux comparaient le nom TMDB BRUT à
   `db.gouts.exclus`, qui ne contient QUE des noms canonisés (`bascGoutExclu`
   n'y pousse que du canonique). Écarter « Action » ne filtrait donc pas
   « Action & Adventure » : le genre restait dans le profil séries, la rangée
   partait quand même chez TMDB (`with_genres=10759`), puis `tamiser` — qui,
   LUI, canonise — jetait 100 % du résultat. Rangée absente sans explication, et
   une à trois requêtes brûlées pour rien.
   `estGenreExclu` est le SEUL chemin de canonisation pour la comparaison aux
   genres écartés : pas de copie locale, pas de seconde table. Il est employé
   par CINQ sites — `genresDeFamille`, `genresRetenus`, `genresParTaux`,
   `moteurHabitude` et `genreDuTaux`. Ajouter un sixième site qui compare à
   `db.gouts.exclus` sans passer par lui, c'est réinstaller ce défaut. */
function genresRetenus(famille){
  if(!famille){
    const u = [];
    ['film','serie'].forEach(f => genresRetenus(f).forEach(n=>{ if(u.indexOf(n) < 0) u.push(n); }));
    return u;
  }
  /* Les sous-genres d'animé ne sont pas des genres : `exclus` ne les connaît
     pas et ne peut pas les filtrer. Rien à déduire non plus — la bibliothèque
     ne porte aucun mot-clé — donc c'est le déclaré, ou rien. */
  if(famille === 'anime') return genresDeclares('anime');
  const dec = genresDeclares(famille);
  const base = dec.length ? dec : genresDeduits().slice(0, GENRES_DEDUITS_MAX);
  return base.filter(x => !estGenreExclu(x));    // B1 — canonique des deux côtés
}

/* Les titres qui servent de point de départ aux recommandations.
   LOT A — le nom de cette fonction MENTAIT, et c'était la cause n°1 du manque
   de pertinence de Découvrir : « fini ou vu à plus de 50 % » n'est pas « aimé »,
   c'est « regardé ». On finit des séries par habitude, par inertie, parce
   qu'elles traînaient.
   Le calcul reste le même faute de mieux — on ne peut pas inventer un signal —
   mais il obéit désormais à ce qui a été DIT :
     · un titre 👎 en sort complètement, quoi qu'on en ait regardé (poids 0) ;
     · un titre 👍 passe devant tout ce qui n'a été que regardé ;
     · un titre du podium passe devant les autres 👍.
   Sans un seul avis en base, l'ordre est exactement celui d'avant. */
function titresAimes(){
  const out = [];
  const bonus = (media, id, famille)=>{
    const rang = ((db.podium || {})[famille] || []).map(String).indexOf(String(id));
    return (rang >= 0 ? 10000 - rang * 100 : 0) + (aAime(media, id) ? 1000 : 0);
  };
  Object.values(db.shows).forEach(s=>{
    const p = progress(s);
    if(!p.total) return;
    if(aPasAime('tv', s.id)) return;
    const part = p.watched / p.total;
    const fam = familleDe(s, 'tv');
    /* Un 👍 fait entrer un titre même peu avancé : la personne vient de dire
       qu'elle l'aime, on n'a pas à lui opposer un compteur d'épisodes. */
    if(isFinished(s) || part >= 0.5 || aAime('tv', s.id))
      out.push({ media:'tv', id:s.id, nom:s.name, famille: fam,
                 score: part * 100 + p.watched + bonus('tv', s.id, fam) });
  });
  Object.values(db.movies).forEach(m=>{
    if(!m.seen || aPasAime('movie', m.id)) return;
    out.push({ media:'movie', id:m.id, nom:m.title, famille:'film',
               score: 60 + bonus('movie', m.id, 'film') });
  });
  /* D5 — les graines posées à la main sur la grille d'amorçage, quand la
     bibliothèque était encore vide. Elles comptent comme des titres aimés,
     avec un score DÉLIBÉRÉMENT BAS : dès que de vrais titres vus arrivent,
     ils passent devant. Une grille touchée le premier jour ne doit pas
     gouverner les suggestions six mois plus tard. */
  ((db.gouts && db.gouts.graines) || []).forEach(g=>{
    /* Une graine dont le titre est entré dans la bibliothèque ferait doublon. */
    if(g.media === 'tv' && db.shows[g.id]) return;
    if(g.media === 'movie' && db.movies[g.id]) return;
    /* LOT A — un 👎 posé depuis prime sur une graine posée le premier jour. */
    if(aPasAime(g.media, g.id)) return;
    out.push({ media:g.media, id:g.id, nom:g.nom||'', famille: g.famille||(g.media==='movie'?'film':'serie'),
               score: 20, graine:true });
  });
  return out.sort((a,b)=>b.score-a.score);
}

/* D5 — l'amorçage : vrai tant que la personne n'a rien vu ET n'a pas encore
   posé trois graines. C'est la seule condition d'affichage de la grille. */
/* Trois titres, c'est le MINIMUM pour que les suggestions veuillent dire
   quelque chose — pas une cible. La spec s'arrêtait à trois et faisait
   disparaître la grille à la seconde où l'on touchait la troisième affiche :
   on était éjecté d'un écran qu'on était en train d'utiliser, et le profil de
   goûts se réduisait au plus petit dénominateur possible.
   Maintenant la grille reste tant qu'on n'a pas dit qu'on avait fini. */
const GRAINES_MINI = 3;

function besoinAmorcage(){
  /* Une bibliothèque NON VIDE n'est pas une page blanche, même si rien n'y est
     encore coché : quelqu'un qui a ajouté vingt séries a déjà dit ce qu'il
     aime, et lui redemander trois titres serait insultant. La spec ne posait
     que la condition « aucun titre vu » — trop large. */
  if(Object.keys(db.shows).length + Object.keys(db.movies).length) return false;
  if(db.gouts && db.gouts.amorcageFait) return false;
  return titresAimes().filter(t=>!t.graine).length === 0;
}
/* On sort de la grille par une action explicite, jamais par surprise. */
function finirAmorcage(){
  db.gouts.amorcageFait = true;
  toucheGouts('graines');
  if(typeof oublierSuggestions === 'function') oublierSuggestions();
  render();
}
function poserGraine(media, id, nom, famille){
  db.gouts.graines = db.gouts.graines || [];
  const i = db.gouts.graines.findIndex(x=>x.media===media && String(x.id)===String(id));
  if(i >= 0) db.gouts.graines.splice(i, 1);
  else db.gouts.graines.push({ media:media, id:id, nom:nom||'', famille:famille||'' });
  toucheGouts('graines');
  /* Les suggestions repartent des nouvelles graines : sans ça, la vitrine
     resterait celle d'avant jusqu'au prochain démarrage. */
  if(typeof oublierSuggestions === 'function') oublierSuggestions();
  render();
}
const aGraine = (media, id)=>
  ((db.gouts && db.gouts.graines) || []).some(x=>x.media===media && String(x.id)===String(id));

/* De quelle famille relève un titre de la bibliothèque : film, animé, ou série.
   La langue d'origine n'est pas conservée localement — on se fie donc au genre
   « Animation », qui suffit à séparer ce qu'Adrien appelle ses animés du reste
   de ses séries. C'est une approximation assumée : un dessin animé occidental
   compterait comme un animé. Elle ne sert qu'à répartir les points de départ,
   jamais à filtrer un résultat. */
function familleDe(o, media){
  if(media === 'movie') return 'film';
  return (o.genres||[]).some(g=>/^animation$/i.test(String(g))) ? 'anime' : 'serie';
}

const FAMILLES = ['serie', 'film', 'anime'];
/* LOT D — `grainesSuggestions` a été RETIRÉE ici, et il faut dire pourquoi
   plutôt que de laisser un trou.

   Elle entrelaçait les trois familles pour choisir le point de départ des
   recommandations, à partir de `titresAimes()` — qui, malgré son nom, contient
   tout ce qui a été REGARDÉ. C'est exactement l'équation fausse du §1.1, et
   elle survivait là. Le point de départ vient désormais de `graineEsprit`, qui
   ne connaît que le podium et les 👍, et qui applique l'échelle de dégradation
   du §2.4. Aucun autre fichier ne l'appelait — vérifié avant de la retirer. */

/* Déjà dans la bibliothèque ? Alors ce n'est pas une découverte. */
function dejaChezMoi(media, id){
  return media === 'tv' ? !!db.shows[id] : !!db.movies[id];
}
/* ---------- Le moteur ---------- */

/* Le cache dure une journée : au-delà, une « suggestion du jour » qui change
   à midi n'en est plus une. */
const SUGG_TTL = 24 * 3600000;
const SUGG_MAX = 40;                // au-delà, personne ne fait défiler
/* En dessous de ce nombre de propositions issues de la bibliothèque, on
   complète par les genres. Au-dessus, on s'en passe : les rangées de genre
   sont celles qu'Adrien ne reconnaissait pas — du Batman de 1999 parce qu'il
   regarde des animés d'action. */
const SUGG_ASSEZ = 20;
/* « BIENTÔT » NE REGARDE PAS À UNE DATE, MAIS À UN NOMBRE DE TITRES.

   Première version : une fenêtre de trois mois. Adrien, le 29/07 : « on
   n'applique pas une logique de nombre de mois mais plutôt de nombre de films
   dans le carrousel ». Une fenêtre fixe se vide en creux de calendrier et
   déborde en rentrée de septembre — le carrousel, lui, doit toujours être
   plein, et ne montrer que ce qui vient.

   Donc : on demande à TMDB les titres les plus ATTENDUS à partir de demain,
   sans borne haute, sur SUGG_AVENIR_PAGES pages. C'est le vivier. On le range
   ensuite par DATE, le plus proche d'abord — « il faut rester cohérent, on va
   faire une présentation dans un ordre chronologique ».

   Le vivier est servi tel quel à la grille « Tout voir » : elle ne redemande
   rien à TMDB. Une page de plus ramènerait des titres moins attendus dont les
   dates repartiraient en arrière, et la chronologie sauterait sous les yeux. */
const SUGG_AVENIR_PAGES = 3;        // 3 × 20 titres par média
const SUGG_AVENIR_MAX = 120;        // ce que la grille dépliée montre au plus

/* Une vitrine par puce, chacune avec son cache : passer de Séries à Animés ne
   doit pas relancer quatre requêtes si on vient d'y aller. */
const cacheSugg = {};
/* LOT D — une case par rangée du catalogue du §3.4, plus la réserve de la
   proposition du jour. Le carrousel de vedettes a disparu : « une seule
   proposition justifiée en dit plus que dix génériques » (§3.3). */
function suggVide(){
  return { etat:'froid' /* froid|attente|ok|erreur */, quand:0,
           enCours:false, perime:false,
           /* B2 — le jeton de génération. `oublierSuggestions` l'incrémente ;
              un calcul en vol qui ne le retrouve pas à l'écriture se jette
              lui-même plutôt que de peindre une fournée périmée. */
           seq:0,
           /* La réserve de la proposition du jour : le premier candidat non
              écarté est celui qu'on montre. §3.8 — « la carte est remplacée
              immédiatement par le candidat suivant » ; sans réserve, « Pas pour
              moi » laisserait un trou en haut de l'écran. */
           propositions:[],
           esprit:null, favoris:null, acteur:null, genre:null,
           sections:[], cercle:null, incont:null, plates:null,
           nouveautes:[], avenir:[],
           /* SPEC-04 — les cinq rangées neuves. `top10` ne coûte aucune
              requête (il est bâti sur la bibliothèque) ; les quatre autres
              sont éditoriales et n'existent qu'au repos. `humeur` porte les
              trois rangées de l'humeur affichée, et reste `null` au repos. */
           top10:[], acclames:[], weekend:[], pepites:[], classiques:[],
           humeur:null,
           /* Ce sur quoi l'app s'est appuyée, gardé pour pouvoir le montrer :
              « je ne sais pas ce que l'app croit savoir » était le reproche. */
           base:[], genresUtilises:[] };
}
let suggestions = suggVide();       // celles de la puce affichée

/* Repointe `suggestions` sur la puce courante. Appelée par tout ce qui lit
   les suggestions : sans ça, changer de puce affichait celles de la
   précédente le temps d'un rendu. */
/* E1 — LE TRI ENTRE DANS LA CLÉ DE CACHE. Sans ça, changer d'ordre n'aurait
   eu aucun effet visible pendant 24 h (`SUGG_TTL`) : la vitrine aurait resservi
   le calcul précédent, et le réglage aurait eu l'air cassé. */
/* SPEC-04 — L'HUMEUR ENTRE DANS LA CLÉ, exactement pour la même raison que le
   tri : sans ça, toucher une humeur n'aurait rien changé pendant 24 h. Et
   surtout, c'est ce qui rend la DÉSÉLECTION instantanée et gratuite (§0.2) —
   l'écran au repos est resté dans sa propre case du cache, on ne le recalcule
   pas, on y revient. Un second appui ne coûte donc aucune requête. */
function cleSugg(){
  const t = (ui.disc && ui.disc.type) || 'tout';
  const tri = (ui.disc && ui.disc.tri) || 'populaire';
  const hum = (ui.disc && ui.disc.humeur) || '';
  return t + '|' + tri + (hum ? '|' + hum : '');
}
/* « Un calcul de vitrine est-il déjà en route pour la puce affichée ? »
   `render()` s'en sert pour ne pas en lancer un second alors que `veilleBiblio`
   vient déjà d'en déclencher un. Constat A1-2. */
function suggEnCours(){ const c = cacheSugg[cleSugg()]; return !!(c && c.enCours); }

function suggCourantes(){
  const k = cleSugg();
  if(!cacheSugg[k]) cacheSugg[k] = suggVide();
  suggestions = cacheSugg[k];
  return suggestions;
}

/* Le `sort_by` à passer à TMDB, et le plancher de votes qui va avec. Une seule
   fonction : le tri était écrit en dur dans quatre requêtes différentes. */
function triSuggestions(){
  const tri = (ui.disc && ui.disc.tri) || 'populaire';
  return tri === 'note'
    ? { sort_by:'vote_average.desc', 'vote_count.gte': String(DISC_VOTES_MINI) }
    : { sort_by:'popularity.desc',   'vote_count.gte':'120' };
}
/* Les goûts ont changé : tout est à refaire, sur toutes les puces.

   B2 (09/08) — CETTE FONCTION INVALIDE, ELLE NE DÉTRUIT PLUS. Elle faisait
   `delete cacheSugg[t]`, puis `suggCourantes()` recréait une entrée VIERGE. Un
   calcul en vol tenait toujours une référence sur l'ANCIEN objet : il continuait
   jusqu'au bout et écrivait son résultat dans un objet que plus personne ne
   lisait. Pire, le garde-fou d'entrée de `chargerSuggestions`
   (`if(c.enCours){ c.perime = true; return; }`) regardait la NOUVELLE entrée,
   où `enCours` valait faux : deux calculs complets pouvaient donc tourner en
   parallèle, dont un jeté. Répondre 👍 à « Tu as aimé ? » pendant un calcul de
   vitrine était exactement ce cas.

   On marque donc l'entrée périmée SANS la détruire — le garde `enCours`
   redevient effectif — et on incrémente un jeton de génération que
   `chargerSuggestions` revérifie avant d'écrire, comme `discSeq` (app-04) et
   `rangeeVue.seq`. `quand` est remis à zéro pour qu'un recalcul qui échoue ne
   laisse pas le TTL de 24 h resservir l'ancienne fournée. */
function oublierSuggestions(){
  Object.keys(cacheSugg).forEach(t => {
    const c = cacheSugg[t];
    c.perime = true;
    c.quand = 0;
    c.seq = (c.seq || 0) + 1;
  });
  suggCourantes();
}

/* ---------------------------------------------------------------------------
   La vitrine suit la bibliothèque

   Ce que la vitrine sait de toi, réduit à un nombre. Il change quand un titre
   entre dans la bibliothèque, quand une série se termine, quand un film est
   marqué vu — PAS quand on coche l'épisode 4 sur 12 d'une série déjà suivie :
   le profil n'a pas bougé, la sélection n'a aucune raison de bouger, et un
   recalcul coûte une douzaine de requêtes. Choix d'Adrien.
--------------------------------------------------------------------------- */
/* FLUIDITE-A (05/12/2026) — ELLE NE SE RECALCULE PLUS À CHAQUE RENDU.

   Le travail ci-dessous — 10 500 épisodes, 581 films, les avis, le podium —
   était refait à CHAQUE `render()`, sur n'importe quel écran : `renderNav()`
   pose la pastille du duel, qui appelle `compteDuelPastille`, qui appelle ceci.
   Et `renderNav()` tourne APRÈS `corpsDeVue`, donc hors du mémo de rendu
   (`entrerRendu`/`sortirRendu` n'encadrent que `corpsDeVueBrut`) : le `memo()`
   de `progress` ne jouait pas, les épisodes étaient réellement reparcourus.
   Sur Découvrir, `compoSignatureIA` la rappelait — deux passes complètes, ce
   que la sonde confirme au chiffre près.

   Le mémo est posé ICI et non chez les trois appelants, pour la raison qui vaut
   partout dans ce dépôt : une seule définition, sinon elles divergent.

   MESURÉ, parce que l'audit l'estimait à « ~56 ms d'iPhone » et qu'un chiffre
   estimé ne décide de rien : 14,7 ms par appel (médiane, CPU bridé ×4, base de
   3,68 Mo). Sur Découvrir, deux appels, donc ~29 ms par rendu.

   LE MÉMO EST CELUI DU RENDU, PAS UN CACHE À TRAVERS LES RENDUS, et ce choix
   est le résultat d'un essai raté qu'il vaut mieux raconter que répéter.
   L'audit proposait de mémoïser sur un compteur de version incrémenté dans
   `saveDB`. Essayé : le test D-9 est devenu rouge — la pastille annonçait 12
   là où elle devait annoncer 0. Le test pose le podium directement dans `db`,
   sans passer par `saveDB`, donc sans incrémenter le compteur.

   On pourrait plaider que ce raccourci n'existe pas dans l'app : tout
   changement de podium passe par `terminerDuel` → `apresAvis()` → `saveDB`,
   vérifié. Mais la règle du dépôt demande, quand un décor raccourcit un geste,
   d'écrire POURQUOI le raccourci est sans conséquence — et ici on ne peut pas :
   la conséquence est précisément qu'un cache à travers les rendus repose sur
   une convention que rien ne contrôle. Quatorze millisecondes ne valent pas
   une pastille qui peut mentir.

   `memo()` (app-02) n'a aucun de ces défauts : il est vidé à la fin de chaque
   rendu, et il est TRANSPARENT en dehors — hors rendu, il appelle simplement le
   calcul. `veilleBiblio`, qui tourne 800 ms après la sauvegarde et doit voir
   l'état frais, continue donc de le voir. Le gain est plus petit que celui que
   l'audit visait : il n'y a plus qu'un seul parcours par rendu au lieu de deux
   sur Découvrir, et les autres écrans en gardent un. C'est le gain qu'on peut
   prendre sans rien risquer. */
function signatureGouts(){
  return memo('siggouts', calculerSignatureGouts);
}

function calculerSignatureGouts(){
  let h = 0;
  const mel = n => { h = (h * 31 + (n|0)) | 0; };
  Object.keys(db.shows || {}).forEach(id=>{
    const s = db.shows[id];
    mel(Number(id) || 0);
    /* `isFinished` appelle `progress`, et `progress` était rappelé juste après :
       deux passes complètes sur les épisodes de chaque série. Or `signatureGouts`
       est appelée depuis `saveDB`, donc HORS rendu — le mémo de `memo()` ne joue
       pas. On calcule `progress` une fois et on en déduit les deux réponses ;
       la valeur de hachage est rigoureusement identique.
       Revue de stabilité du 02/08, constat A2-2. */
    const p = progress(s);
    const fini = p.total > 0 && p.watched === p.total &&
                 (s.status === 'Ended' || s.status === 'Canceled') && !s.next;
    mel(fini ? 2 : (p.watched ? 1 : 0));
  });
  Object.keys(db.movies || {}).forEach(id=>{
    mel(Number(id) || 0);
    mel(db.movies[id].seen ? 2 : 1);
  });
  const g = db.gouts || {};
  /* POINT 11 — LES TROIS LISTES, séparément. Compter l'ancienne clé unique
     aurait laissé la vitrine servir son calcul de la veille à quelqu'un qui
     vient de cocher deux genres côté séries : la longueur de `g.genres`, elle,
     n'aurait pas bougé d'une unité. Chaque famille pèse à sa place — sans quoi
     décocher un genre de films et en cocher un de séries se compenserait. */
  GOUT_FAMILLES.forEach((f, i) => mel(genresDeclares(f).length * (i + 1)));
  mel((g.exclus||[]).length); mel((g.acteurs||[]).length);
  /* Les plateformes comptent aussi : changer d'abonnement change ce qu'on peut
     regarder ce soir, et donc ce que la vitrine doit proposer. Les identifiants
     entrent dans le calcul, pas seulement leur nombre — échanger Netflix contre
     Disney+ ne bouge pas la longueur de la liste. */
  (g.plates||[]).forEach(p=> mel(p && p.id));
  mel(g.suggMesPlates ? 1 : 0);
  /* LOT A — un pouce et un duel déplacent le profil bien plus qu'un genre
     coché : ils doivent donc périmer la vitrine. Sans ces trois lignes, un 👍
     ne se serait vu à l'écran qu'au bout des 24 h de cache, et le geste aurait
     eu l'air sans effet — exactement ce que le §3.9 interdit. */
  ['tv','movie'].forEach(m=>{
    const t = (db.avis && db.avis[m]) || {};
    Object.keys(t).forEach(id=>{ mel(Number(id) || 0); mel(t[id].v); });
  });
  ['film','serie','anime'].forEach(f=>
    (((db.podium||{})[f])||[]).forEach(id=> mel(Number(id) || 0)));
  return h;
}

/* Appelée après chaque écriture de la base (`saveDB`), donc aussi bien après un
   geste ici qu'après une synchro venue d'un autre appareil. La vitrine se refait
   SOUS LES YEUX quand on est dessus, et se contente d'être marquée périmée
   ailleurs — inutile de recalculer les quatre puces pour celle qu'on regarde. */
let sigBiblio = null;
function veilleBiblio(){
  const s = signatureGouts();
  if(sigBiblio === null){ sigBiblio = s; return; }   // premier appel : on prend la mesure
  if(s === sigBiblio) return;
  sigBiblio = s;
  Object.keys(cacheSugg).forEach(t => { cacheSugg[t].perime = true; });
  /* B2 — pendant l'amorçage, la vitrine n'est pas à l'écran : la marquer
     périmée suffit, la calculer serait la calculer pour personne. */
  if(typeof besoinAmorcage === 'function' && besoinAmorcage()) return;
  if(typeof view !== 'undefined' && view === 'discover') chargerSuggestions();
}

/* Ce que chaque puce accepte. `origine` dit l'intention plutôt qu'un booléen :
     'anime'     — rien d'autre que de l'animation japonaise ;
     'sansAnime' — jamais d'animé, et rien hors du monde occidental ;
     'mixte'     — l'animation japonaise est admise, le reste du monde non.
   Adrien, sur la puce Films : « j'autorise les films d'animation ». Un film
   d'animation japonais y était écarté alors qu'un Pixar passait — la règle
   d'origine, écrite pour les séries, s'y appliquait sans raison. */
function cadreSugg(t){
  if(t === 'movie') return { medias:['movie'], origine:'mixte' };
  if(t === 'tv')    return { medias:['tv'],    origine:'sansAnime' };
  if(t === 'anime') return { medias:['tv'],    origine:'anime' };
  return { medias:['tv','movie'], origine:'mixte' };
}

/* Normalise un résultat TMDB, quel que soit son média. */
function normaliser(r, media){
  const nom = media === 'tv' ? r.name : r.title;
  if(!r || !r.id || !nom || !r.poster_path) return null;
  return { id:r.id, media:media, nom:nom, affiche:r.poster_path, bandeau:r.backdrop_path||null,
           date: media === 'tv' ? r.first_air_date : r.release_date,
           note: r.vote_average || null, votes: r.vote_count || 0,
           genre_ids: r.genre_ids || [], langue: r.original_language || null };
}

/* Un animé, au sens de la puce : japonais ET classé animation. Les deux
   conditions comptent — un drama japonais n'est pas un animé, un dessin animé
   américain non plus. */
function estUnAnime(x){
  if(x.langue !== 'ja') return false;
  const a = genreParNom(x.media, 'Animation');
  return a != null && x.genre_ids.indexOf(a) >= 0;
}
/* E7 — `estOccidental` a disparu : la règle d'origine est dans `origineAdmise`
   (app-04) et nulle part ailleurs. */
/* La règle d'origine, dépendante de la puce.
   `perso` distingue ce qui découle de la bibliothèque (recommandations d'un
   titre regardé, acteur suivi) du catalogue générique. C'était l'incohérence
   de fond : l'app déduisait les goûts d'Adrien d'une bibliothèque d'animés,
   puis s'interdisait de lui en proposer un seul. Ce qui vient de chez lui n'a
   plus d'origine imposée ; seul le ratissage général reste cadré. */
function passeOrigine(x, cadre, perso){
  if(cadre.origine === 'anime')     return estUnAnime(x);
  if(cadre.origine === 'sansAnime') return !estUnAnime(x) && origineAdmise(x.langue);
  return perso || estUnAnime(x) || origineAdmise(x.langue);
}

/* Le tamis commun à toutes les sources : jamais un titre déjà chez soi, jamais
   un genre écarté, jamais deux fois le même, et le cadre de la puce. */
function tamiser(liste, vus, cadre, perso){
  const hors = (db.gouts && db.gouts.exclus) || [];
  /* LOT C — LES DEUX identifiants, pas le premier trouvé. Ce tamis passe sur
     des films ET sur des séries mêlés ; ne retenir qu'un identifiant par genre
     écarté ne protégeait donc qu'une famille sur deux. « Pas d'horreur »
     écartait les films d'horreur et laissait passer les séries.
     Le `||` d'origine masquait le problème tant que `genreParNom('tv', …)`
     rendait `null` sur les genres de films : depuis qu'il sait traduire
     (`GENRE_SERIE`, app-04), il aurait renvoyé l'identifiant SÉRIE et cessé de
     protéger les films — l'inverse exact du défaut, sur une consigne que la
     personne a donnée explicitement. On prend les deux, une fois chacun. */
  const idsHors = [];
  hors.forEach(nom=>{
    [genreParNom('tv', nom), genreParNom('movie', nom)].forEach(id=>{
      if(id != null && idsHors.indexOf(id) < 0) idsHors.push(id);
    });
  });
  return liste.filter(x=>{
    if(!x) return false;
    if(cadre.medias.indexOf(x.media) < 0) return false;
    const cle = x.media + ':' + x.id;
    if(vus[cle]) return false;
    if(dejaChezMoi(x.media, x.id)) return false;
    /* LOT D §3.8 — « Pas pour moi » veut dire « ne me le remontre pas ». Le
       titre sort de toutes les rangées, pas seulement de celle où il a été
       refusé : le contraire ferait réapparaître deux lignes plus bas ce qu'on
       vient d'écarter. Appel gardé : app-11 ne dépend pas d'app-04. */
    if(typeof estRefuseSugg === 'function' && estRefuseSugg(x.media, x.id)) return false;
    if(idsHors.some(g => x.genre_ids.indexOf(g) >= 0)) return false;
    if(!passeOrigine(x, cadre, perso)) return false;
    vus[cle] = 1;
    return true;
  });
}

/* Le plus proche d'abord. Sert à « Bientôt », où la date est le sujet même de
   la rangée : à date égale, le plus attendu passe devant, l'ordre reçu de TMDB
   étant déjà celui de la popularité. */
function trierParDate(liste){
  return liste.map((x,i)=>({x:x,i:i}))
    .sort((a,b)=> a.x.date === b.x.date ? a.i - b.i : (a.x.date < b.x.date ? -1 : 1))
    .map(o=>o.x);
}

/* Une requête qui ne fait pas tomber tout le moteur si elle échoue : une
   source muette vaut mieux qu'un écran vide. */
async function sourceDouce(promesse){
  try{ return await promesse; }catch(e){ return null; }
}

/* Les paquets « genres » et « nouveautés » arrivent média par média. Les mettre
   bout à bout donnait vingt séries avant le premier film : le mélange n'existait
   qu'au bout du défilement. On les entrelace un pour un. */
function entrelacerSugg(paquets){
  const out = [];
  for(let i = 0; paquets.some(p => i < p.length); i++)
    paquets.forEach(p => { if(i < p.length) out.push(p[i]); });
  return out;
}

/* ---------------------------------------------------------------------------
   POINT 10 (02/08) — UNE RANGÉE DE DÉCOUVRIR SE REMPLIT VRAIMENT

   Adrien : « pourquoi j'ai que 2 suggestions, c'est pas logique… » — la rangée
   « Dans l'esprit de Le Diable s'habille en Prada » montrait deux affiches puis
   la tuile « Tout voir ».

   LA CAUSE. Chaque rangée ne demandait qu'UNE SEULE PAGE à TMDB (`page:'1'` en
   dur dans les cinq requêtes de `chargerSuggestions`). Une page vaut vingt
   titres au plus. Passe ensuite le tamis, qui retire ce qui est déjà dans la
   bibliothèque (383 films et 116 séries chez Adrien), les genres écartés, ce
   qu'une rangée servie plus tôt a déjà pris, et la proposition du jour retirée
   de sa rangée d'origine. Il reste deux titres. PLUS ON UTILISE L'APP, PLUS LES
   RANGÉES MAIGRISSENT — l'inverse exact de ce qu'on veut. Et l'incohérence
   saute aux yeux parce que « Tout voir » ne ment pas : la grille dépliée, elle,
   enchaîne déjà ses pages (`chargerRangee`).

   LA RÈGLE APPLIQUÉE ICI EST DÉJÀ ÉCRITE AILLEURS — point 21 des retours de la
   v85, pour la Recherche : « une fournée se remplit vraiment. Si un retrait
   côté client vide une page, on va chercher la suivante jusqu'à atteindre la
   cible ou jusqu'à ce que TMDB n'ait plus rien. On n'affiche pas une fournée
   courte en espérant que personne ne remarque. » Elle n'avait jamais été
   appliquée aux rangées de Découvrir.

   AUCUN PLANCHER N'EST POSÉ, et c'est une décision explicite d'Adrien du 02/08 :
   « on l'affiche quand même ». Une rangée honnêtement remplie qui ne rend que
   deux titres s'affiche avec ses deux titres — une rangée courte dit quelque
   chose de vrai (« sur ce thème, tu as déjà presque tout vu »), la masquer
   cacherait une information à sa place. Ce qui change ici est UNIQUEMENT le
   remplissage.
--------------------------------------------------------------------------- */
/* Le même garde-fou que la Recherche (`RECH_PAGES_MAX`) et que le tamis de
   Découvrir (`DISC_PAGES_MAX`) : trois pages par source, jamais plus. Au-delà
   ce n'est plus un remplissage, c'est une cascade réseau — et une rangée qui
   reste courte après soixante titres examinés est courte pour de bon. */
const SUGG_PAGES_MAX = 3;
/* La cible : ce que le rail montre avant la tuile « Tout voir ». En dessous, la
   rangée a l'air amputée ; au-dessus, on paie des requêtes pour des vignettes
   que personne ne fera défiler jusqu'au bout. On lit la valeur d'app-04 plutôt
   que d'en écrire une seconde qui se désynchroniserait. */
const SUGG_CIBLE = (typeof RANGEE_APERCU === 'number') ? RANGEE_APERCU : 10;

/* ---------------------------------------------------------------------------
   SPEC-09 LOT 1 (01/09/2026) — LA CIBLE DES RANGÉES ÉDITORIALES, QUAND L'IA
   LES CONTRÔLE.

   L'IA range ces rangées et en ÉCARTE ce qui jure avec le profil. Si on ne lui
   soumet que les dix titres du rail, quatre écartés font tomber la rangée à
   six — donc sous la règle des 10 — et il faut alors aller chercher des
   remplaçants PLUS BAS dans la liste TMDB, c'est-à-dire des titres que l'IA n'a
   jamais vus. On présenterait comme contrôlée une rangée qui ne l'est qu'à
   moitié, ce qui est pire que de ne rien contrôler.

   DÉCISION D'ADRIEN (02/09) : « on n'a qu'à faire une requête plus importante à
   TMDB ». On vise donc VINGT titres pour en afficher dix : les écartés sont
   remplacés par des titres que l'IA a vus et rangés, et un écarté ne revient
   jamais (sauf sous le plancher des 10 — la règle des 10 prime, spec §1.C
   borne 3).

   CE QUE ÇA COÛTE, ET POURQUOI ÇA RESTE BORNÉ. `remplirSugg` s'arrête dès que
   la cible est atteinte OU au bout de `SUGG_PAGES_MAX` tours : viser vingt
   consomme donc au plus UNE page de plus par flux, et souvent zéro (une page
   TMDB rend vingt résultats, deux médias en rendent quarante avant tamis). Le
   plafond du budget mesuré — trois pages par flux — ne bouge pas d'un cran.

   IA ÉTEINTE, RIEN NE CHANGE : on reste sur `SUGG_CIBLE`, donc exactement le
   nombre de requêtes d'avant ce lot. Le socle ne paie pas pour une
   fonctionnalité qu'il n'a pas.
--------------------------------------------------------------------------- */
const SUGG_CIBLE_IA = 20;
function cibleEdito(){
  const actif = (typeof iaActive === 'function') && iaActive('decouvrir');
  return actif ? SUGG_CIBLE_IA : SUGG_CIBLE;
}

/* Un FLUX : une requête `/discover` et l'endroit où l'on en est. `tampon` porte
   ce qui a été reçu et pas encore tamisé — le tamis ne peut pas se faire à la
   réception, il dépend de ce que les rangées servies plus tôt ont déjà pris. */
function fluxSugg(media, p, l, pages){
  return { media:media, p:p, tampon:l || [], page:1, pages:pages || 1 };
}
/* La page suivante du même flux. Une source muette est traitée comme une source
   ÉPUISÉE et non comme une erreur : on garde ce qu'on a et on n'insiste pas,
   exactement ce que fait `sourceDouce` partout ailleurs. */
async function pageSuivanteSugg(f){
  const p = Object.assign({}, f.p, { page:String(f.page + 1) });
  const d = await sourceDouce(tmdb('/discover/'+f.media, p));
  f.page++;
  if(!d){ f.pages = f.page; return; }
  f.pages = d.total_pages || f.pages;
  f.tampon = f.tampon.concat((d.results || []).map(x => normaliser(x, f.media)));
}
/* LE REMPLISSAGE D'UNE RANGÉE. On tamise ce qu'on a, et tant que le compte n'y
   est pas on va chercher la page suivante — jusqu'à la cible, jusqu'au bout de
   la source, ou jusqu'au garde-fou.
   Les flux d'une même rangée (films et séries, le plus souvent) avancent
   ENSEMBLE, en parallèle : une rangée coûte donc au plus deux allers-retours de
   plus, pas deux par média. Les rangées, elles, se remplissent l'une après
   l'autre — obligatoire, puisqu'elles se partagent `vus` et que la première
   servie garde les titres. Une rangée déjà pleine à la page 1 ne coûte RIEN de
   plus qu'avant : c'est le cas d'une bibliothèque encore petite. */
async function remplirSugg(flux, vus, cadre, perso, cible){
  const paquets = flux.map(()=>[]);
  for(let tour = 1; ; tour++){
    flux.forEach((f, i)=>{
      if(!f.tampon.length) return;
      paquets[i] = paquets[i].concat(
        tamiser(f.tampon.splice(0, f.tampon.length), vus, cadre, perso));
    });
    const pris = paquets.reduce((n, p)=> n + p.length, 0);
    if(pris >= cible || tour >= SUGG_PAGES_MAX) break;
    const restants = flux.filter(f => f.page < f.pages);
    if(!restants.length) break;                 // TMDB n'a plus rien : on s'arrête là
    await Promise.all(restants.map(f => pageSuivanteSugg(f)));
  }
  return entrelacerSugg(paquets).slice(0, SUGG_MAX);
}
/* ---------------------------------------------------------------------------
   Les sections d'une vitrine

   Refonte demandée par Adrien : « pas par rapport à 1 titre que j'ai vu mais
   par rapport à l'ensemble des séries ou films que j'ai consommé ». Les rangées
   partaient chacune d'un titre ; elles partent maintenant du profil de genres,
   calculé SÉPARÉMENT par famille. C'est ce qui manquait — un seul profil global
   servait aux trois, d'où du Batman de 1999 déduit de ses animés d'action.

   Et sa règle, mot pour mot : « si la personne n'a pas renseigné d'animé il n'y
   a pas de sélection d'animé ». Une section n'existe que si sa famille existe
   dans la bibliothèque. Un seul titre suffit.
--------------------------------------------------------------------------- */
const SECTIONS_TOUT = [
  { cle:'serie', titre:'Des séries pour toi', cadre:{ medias:['tv'],    origine:'sansAnime' } },
  { cle:'film',  titre:'Des films pour toi',  cadre:{ medias:['movie'], origine:'mixte'     } },
  { cle:'anime', titre:'Des animés pour toi', cadre:{ medias:['tv'],    origine:'anime'     } }
];

/* Les familles réellement présentes dans la bibliothèque, d'après ce qui a été
   regardé — pas d'après ce qui a été ajouté sans jamais être ouvert. */
function famillesVues(){
  const vu = {};
  Object.values(db.shows).forEach(s=>{
    if(progress(s).watched > 0) vu[familleDe(s,'tv')] = true;
  });
  if(Object.values(db.movies).some(m=>m.seen)) vu.film = true;
  return vu;
}

/* Les sections à construire pour la puce affichée. Sur une puce précise il n'y
   en a qu'une, celle de la puce : elle est demandée explicitement, donc elle
   s'affiche même sans historique dans cette famille. */
function sectionsPourPuce(type){
  if(type === 'tv')    return [{ cle:'serie', titre:'Des séries pour toi', cadre:cadreSugg('tv') }];
  if(type === 'movie') return [{ cle:'film',  titre:'Des films pour toi',  cadre:cadreSugg('movie') }];
  if(type === 'anime') return [{ cle:'anime', titre:'Des animés pour toi', cadre:cadreSugg('anime') }];
  const vues = famillesVues();
  return SECTIONS_TOUT.filter(s => vues[s.cle]);
}

/* Le profil de genres, calculé famille par famille. Un genre choisi à la main
   l'emporte partout : c'est la promesse de l'écran « Mes goûts », qui annonce
   que ces réglages passent avant ce que l'app devine. */
/* B1 (09/08) — même correction qu'en tête de `genresRetenus`, et pour la même
   raison : le filtre des genres écartés passe par `estGenreExclu`, qui canonise
   des deux côtés. Voir le commentaire complet là-bas. */
function genresDeFamille(famille){
  /* POINT 11 — LA LISTE DE CETTE FAMILLE, plus la liste unique. Avant, un genre
     coché s'imposait aux trois sections à la fois : cocher « Horreur » pour ses
     films imposait « Horreur » aux séries, où le genre n'existe pas, et la
     section séries partait sans aucun genre. Chaque famille lit la sienne.

     LES ANIMÉS NE PASSENT PAS PAR ICI, exprès. Leur liste déclarée tient des
     sous-genres par mots-clés, pas des noms de genres TMDB, et cette fonction
     rend des noms de genres — à ses appelants, qui les passent à `genreParNom`
     (`requeteSection`) ou les comparent aux genres d'une bibliothèque partagée
     (`cercleDepuisBiblios`). La déclaration d'animé ne s'y substitue donc pas :
     elle S'AJOUTE, sous forme de mots-clés, dans `requeteSection`. */
  if(famille !== 'anime'){
    const dec = genresDeclares(famille);
    if(dec.length) return dec.filter(x => !estGenreExclu(x));   // B1
  }

  const poids = {};
  Object.values(db.shows).forEach(s=>{
    if(familleDe(s,'tv') !== famille) return;
    const p = progress(s);
    if(!p.watched) return;
    /* LOT A — le poids du titre entre dans le calcul : un 👎 ne pèse plus rien
       (poids 0), un 👍 pèse double. Une série subie jusqu'au bout cessait
       jusqu'ici de se distinguer d'une série adorée. */
    const w = poidsTitre('tv', s.id);
    if(!w) return;
    const n = (p.watched + (isFinished(s) ? 10 : 0)) * w;
    (s.genres||[]).forEach(x=>{ poids[x] = (poids[x]||0) + n; });
  });
  if(famille === 'film') Object.values(db.movies).forEach(m=>{
    if(!m.seen) return;
    const w = poidsTitre('movie', m.id);
    if(!w) return;
    (m.genres||[]).forEach(x=>{ poids[x] = (poids[x]||0) + 5 * w; });
  });
  /* LE TAUX PLUTÔT QUE LE VOLUME (§2.2). Le volume mesure l'habitude, le taux
     mesure l'amour — mais aucun des deux seul ne suffit, donc on corrige l'un
     par l'autre plutôt que de choisir. Multiplicatif et borné : un genre sans
     aucun 👍 garde exactement son score d'avant, ce qui rend ce lot invisible
     pour qui n'a encore rien déclaré. Le plancher de trois titres protège du
     genre à un seul vu qui afficherait 100 %. */
  const taux = {};
  tauxParGenre(famille).forEach(e=>{ taux[e.genre] = e.mesurable ? e.taux : 0; });
  return Object.keys(poids)
    .map(x => ({ nom:x, score: poids[x] * (1 + 2 * (taux[x] || 0)) }))
    .sort((a,b)=> b.score - a.score)
    .map(x => x.nom)
    .filter(x => !estGenreExclu(x))               // B1
    .slice(0, GENRES_DEDUITS_MAX);
}

/* La requête d'une section. Les genres partent en OU — « action OU aventure »
   décrit ce qu'on voulait dire, « action ET aventure » ne décrit presque rien.
   Seule exception : sur les animés, l'animation japonaise n'est pas une
   préférence mais la définition de la section, elle reste donc un ET. */
function requeteSection(sec){
  const media = sec.cadre.medias[0];
  const noms = genresDeFamille(sec.cle);
  const anim = genreParNom(media, 'Animation');
  const p = Object.assign({ include_adult:'false', page:'1' }, triSuggestions());

  if(sec.cadre.origine === 'anime'){
    p.with_original_language = 'ja';
    /* Animation, plus le genre dominant s'il en existe un autre : deux
       identifiants séparés par une virgule sont un ET chez TMDB, ce qui est
       exactement ce qu'on veut ici. */
    const autre = noms.map(n=>genreParNom(media,n)).filter(x => x != null && x !== anim)[0];
    const ids = [anim, autre].filter(x => x != null);
    if(!ids.length) return null;
    p.with_genres = ids.join(',');
    /* POINT 11 — CE QUE LA TROISIÈME LISTE PILOTE RÉELLEMENT. Sans cette ligne,
       déclarer « shōnen » n'aurait rien changé à la section des animés : le
       genre TMDB ne sépare rien de ce côté (tout y est Animation + Action &
       Adventure), et c'est précisément pour ça que la liste « animés » tient
       des mots-clés. Ils s'ajoutent au genre plutôt que de le remplacer —
       « animation japonaise ET (shōnen OU mecha) ». */
    const mots = motsClesAnimeRetenus();
    if(mots) p.with_keywords = mots;
  } else {
    const ids = noms.map(n=>genreParNom(media,n)).filter(x => x != null);
    if(ids.length) p.with_genres = ids.join('|');
  }
  /* Ici plutôt qu'au point d'appel : cette fonction sert à la fois à bâtir la
     rangée et à en chercher la suite. La grille dépliée et le rail montrent
     ainsi la même chose. */
  Object.assign(p, filtreMesPlates());
  return { media:media, p:p };
}

/* Les paramètres TMDB qui restreignent aux plateformes déclarées — ou rien du
   tout si la personne n'a pas demandé cette restriction. Un objet vide se
   fusionne sans condition, ce qui évite un `if` à chaque appel. */
function filtreMesPlates(){
  return (typeof paramsMesPlates === 'function' && suggSurMesPlates())
    ? paramsMesPlates() : {};
}

/* ===========================================================================
   LOT D — LE CATALOGUE DES RANGÉES (§3.4)

   Dix rangées, un ordre fixe, et pour chacune une condition d'affichage. La
   règle qui gouverne tout le reste : UNE RANGÉE QUI N'A RIEN À DIRE NE
   S'AFFICHE PAS. Il n'y a donc aucun plafond de longueur — c'est la condition
   qui règle l'écran, pas un quota. Un profil nourri voit une dizaine de
   rangées, un profil qui démarre en voit quatre.

   Et la règle d'écriture, §3.2 : CHAQUE RANGÉE DIT D'OÙ ELLE VIENT, DANS SON
   TITRE. Pas de sous-titre, pas de pastille, aucun vocabulaire de moteur à
   l'écran. Les quatre moteurs (cœur, habitude, actu, cercle) sont un outil de
   spec ; ils ne sont écrits nulle part dans l'interface. C'est pour ça que
   chaque rangée porte ci-dessous un `titre` complet et rien d'autre : s'il
   fallait une seconde ligne pour l'expliquer, la rangée serait mal conçue.
=========================================================================== */

/* Le numéro du jour. Toute la rotation quotidienne en dépend — le titre du
   jour, l'acteur mis en avant, la décennie des incontournables (§3.9). Il est
   calculé sur la DATE et jamais tiré au sort : stable toute la journée,
   différent demain, et surtout identique d'un rendu à l'autre — sans quoi
   l'écran bougerait sous les doigts, ce que le §3.9 interdit. */
function jourVitrine(){ return Math.floor(Date.parse(todayISO()) / 86400000); }

/* Trois 👍 pour ouvrir « Ce que tes favoris ont en commun » (§3.4), et deux
   favoris au moins pour qu'un titre y entre — sinon « en commun » ne veut rien
   dire et la rangée n'est qu'une seconde « Dans l'esprit de ». */
const FAVORIS_MINI = 3, FAVORIS_CROISEMENT = 2;
/* La profondeur de la réserve de la proposition du jour. « Pas pour moi »
   remplace la carte immédiatement (§3.8) : sans réserve, le deuxième refus de
   la journée laisserait un trou en tête d'écran. Douze, c'est plus de refus
   qu'on n'en enchaîne, et ça ne coûte aucune requête de plus. */
const PROPOSITIONS_RESERVE = 12;

/* §3.4 rangée 4 — le titre de la rangée de genre. IL DOIT SE SUFFIRE (§3.2) :
   c'est lui, et rien d'autre, qui dit d'où vient la rangée.

   Deux tournures selon que le genre se compte ou non — « Des drames pour toi »
   mais « De la science-fiction pour toi ». La table porte donc l'article avec
   le mot : un pluriel mécanique aurait écrit « Des science-fictions ». Un genre
   absent de la table retombe sur une phrase qui reste vraie quel que soit le
   mot, plutôt que sur une tournure fausse. */
const GENRE_PLURIEL = {
  'action':'de l\'action', 'aventure':'de l\'aventure', 'animation':'de l\'animation',
  'comédie':'des comédies', 'crime':'des polars', 'documentaire':'des documentaires',
  'drame':'des drames', 'familial':'des histoires de famille', 'fantastique':'du fantastique',
  'histoire':'de l\'histoire', 'horreur':'de l\'horreur', 'musique':'de la musique',
  'mystère':'du mystère', 'romance':'de la romance', 'science-fiction':'de la science-fiction',
  'téléfilm':'des téléfilms', 'thriller':'des thrillers', 'western':'des westerns',
  'action & adventure':'de l\'action', 'sci-fi & fantasy':'de la science-fiction',
  'kids':'des programmes pour enfants', 'reality':'de la téléréalité',
  'soap':'des feuilletons', 'talk':'des talk-shows', 'news':'de l\'info'
};
function titreRangeeGenre(nom){
  const p = GENRE_PLURIEL[String(nom || '').toLowerCase()];
  /* POINT 16 — le repli montrait le nom TMDB brut, donc « Ce que tu aimes le
     plus souvent : War & Politics » au milieu d'une phrase française. La table
     ci-dessus couvre les genres connus ; `libelleGenre` (app-04) rattrape ce
     qu'elle ne couvre pas, aujourd'hui et le jour où TMDB en ajoutera un. */
  if(!p) return 'Ce que tu aimes le plus souvent : ' +
    ((typeof libelleGenre === 'function') ? libelleGenre(nom) : nom);
  return p.charAt(0).toUpperCase() + p.slice(1) + ' pour toi';
}

/* §3.3 — LA RAISON DE LA PROPOSITION DU JOUR, et elle ne surjoue jamais ce que
   l'app sait. Un duel joué autorise « ton préféré », un simple 👍 n'autorise
   que « tu as aimé », et sans aucun signal on ne prétend rien du tout : on dit
   que c'est un incontournable, ce qui est vrai de la source. Jamais « adoré »
   sur un simple 👍 — c'est exactement le travers dénoncé au §1.1. */
const LIB_PREFERE = { film:'Ton film préféré', serie:'Ta série préférée',
                      anime:'Ton animé préféré' };
function raisonDuJour(graine){
  if(!graine) return 'Un incontournable que tu n\'as pas encore vu';
  if(graine.signal === 'podium')
    return (LIB_PREFERE[graine.famille] || 'Ton préféré') + ' : ' + graine.nom;
  return 'Parce que tu as aimé ' + graine.nom;
}

/* Les familles couvertes par une puce. Le cadre parle en médias TMDB
   (`tv`/`movie`), le moteur de goût parle en familles (`serie`/`film`/`anime`) :
   c'est la table de passage entre les deux. */
function famillesDuCadre(cadre){
  if(cadre.origine === 'anime') return ['anime'];
  if(cadre.medias.length === 1) return [cadre.medias[0] === 'movie' ? 'film' : 'serie'];
  return ['film','serie','anime'];
}

/* Les titres réellement AIMÉS, dans le cadre de la puce, du plus légitime au
   moins légitime. C'est la matière des rangées de cœur — et la condition
   d'affichage des rangées 1 et 2 se lit directement sur sa longueur.

   Les graines de la grille d'amorçage en font partie : la question posée
   là-bas est « lesquels tu as AIMÉS ? » (§5.5), pas « lesquels tu as vus ».
   Les écarter aurait laissé sans rangée de cœur quelqu'un qui vient
   précisément de dire ce qu'il aime — le contraire de ce que la grille promet.
   Leur score reste délibérément bas : un vrai 👍 passe devant. */
function titresAimesSugg(cadre){
  const out = [], vus = {};
  famillesDuCadre(cadre).forEach(f=>{
    moteurCoeur(f).forEach(t=>{
      if(cadre.medias.indexOf(t.media) < 0) return;
      if(!aAime(t.media, t.id)) return;
      const cle = t.media+':'+t.id;
      if(vus[cle]) return; vus[cle] = 1;
      out.push({ media:t.media, id:String(t.id), nom:t.nom, famille:f,
                 rang:t.rang, score:t.score });
    });
  });
  ((db.gouts && db.gouts.graines) || []).forEach(g=>{
    if(!g || cadre.medias.indexOf(g.media) < 0) return;
    const fam = g.famille || (g.media === 'movie' ? 'film' : 'serie');
    if(famillesDuCadre(cadre).indexOf(fam) < 0) return;
    if(aPasAime(g.media, g.id)) return;
    const cle = g.media+':'+g.id;
    if(vus[cle]) return; vus[cle] = 1;
    out.push({ media:g.media, id:String(g.id), nom:g.nom||'', famille:fam,
               rang:-1, score:20, graine:true });
  });
  return out.sort((a,b)=> b.score - a.score);
}

/* Le titre dont part « Dans l'esprit de … », et LE SIGNAL QUI L'AUTORISE.

   L'ordre n'est pas cosmétique, c'est l'échelle de dégradation du §2.4 :
     · un podium existe → on part de son n°1, et on a le droit de dire
       « ton film préféré » ; il ne tourne pas, c'est un classement ;
     · pas de podium mais des 👍 → rotation quotidienne parmi eux, et on ne
       dit rien de plus que « tu as aimé » ;
     · rien du tout → pas de rangée de cœur, et l'app le dit ailleurs.
   Jamais « adoré » sur un simple 👍 : c'est le travers dénoncé au §1.1. */
/* R5 (relecture du 10/08, arbitré par Adrien) — LE PODIUM ENTRE DANS LE VIVIER,
   IL NE LE CONFISQUE PLUS.

   Version d'avant : le n°1 du podium gagnait toujours, et la rotation
   quotidienne n'était que le repli du cas « pas de podium ». Conséquence, une
   fois un duel joué : la rangée affichait le MÊME ancrage tous les jours, pour
   toujours. Ça contredisait le rythme annoncé au §1 rangée 3 (« X tourne chaque
   jour »), et surtout l'esprit anti-déjà-vu de tout ce lot — une rangée qui ne
   change jamais est une rangée qu'on cesse de regarder.

   Arbitrage d'Adrien, et c'est une troisième voie : le podium ne disparaît pas
   du calcul, il rejoint les 👍 dans un seul vivier tournant. Il y revient plus
   souvent qu'un titre isolé — un podium de dix titres pèse dix entrées — mais
   il n'a plus de priorité permanente.

   LE SIGNAL RESTE HONNÊTE, et c'est ce qui rendait le changement délicat : la
   même graine nourrit la proposition du jour, qui a le droit de dire « Ton film
   préféré : X ». On ne le dit donc QUE si le titre tiré est réellement le n°1
   de son podium ; les autres jours, on ne dit pas plus que « tu as aimé ». Le
   §1.1 ne se négocie pas parce qu'on a changé de rotation. */
function graineEsprit(cadre){
  const fams = famillesDuCadre(cadre);
  const vivier = [], vus = {};
  const pousser = (t, famille)=>{
    if(!t || cadre.medias.indexOf(t.media) < 0) return;
    const k = t.media + ':' + t.id;
    if(vus[k]) return; vus[k] = 1;
    vivier.push({ media:t.media, id:String(t.id), nom:t.nom, famille:famille });
  };
  /* Les 👍 d'abord — ils sont déjà classés par légitimité — puis ce que le
     duel a départagé et que les pouces ne connaissent pas encore. */
  titresAimesSugg(cadre).forEach(t => pousser(t, t.famille));
  fams.forEach(f => (((db.podium || {})[f]) || []).forEach(id=>{
    const t = moteurCoeur(f).find(x => String(x.id) === String(id));
    pousser(t, f);
  }));
  if(!vivier.length) return null;
  const t = vivier[jourVitrine() % vivier.length];
  const premier = (((db.podium || {})[t.famille]) || [])[0];
  return Object.assign({}, t,
    { signal: (premier != null && String(premier) === String(t.id)) ? 'podium' : 'aime' });
}

/* §3.6 — UNE SEULE RANGÉE ACTEUR, jamais trois. Trois rangées quasi
   identiques alourdissent l'écran sans rien apporter.

   « L'acteur est choisi par sa présence dans les titres aimés. » Cette
   présence ne se lit pas localement : il faut la filmographie. On en examine
   donc trois par jour — exactement le nombre de requêtes que coûtaient les
   trois rangées d'avant, à l'unité près — et la fenêtre TOURNE, ce qui donne
   son tour à chaque acteur déclaré au fil des jours. C'est la « rotation
   quotidienne parmi les mieux placés » : on classe ceux du jour, on n'en garde
   qu'un. Le défaut que ça corrige : les 3 PREMIERS acteurs ajoutés, pour
   toujours — en ajouter 30 n'en faisait jamais apparaître 27. */
const ACTEURS_EXAMEN = 3;
function acteursExamines(){
  const l = ((db.gouts || {}).acteurs) || [];
  if(l.length <= ACTEURS_EXAMEN) return l.slice();
  const d = jourVitrine() % l.length;
  const out = [];
  for(let i = 0; i < ACTEURS_EXAMEN; i++) out.push(l[(d + i) % l.length]);
  return out;
}

/* §2.2 — LE GENRE AU MEILLEUR TAUX, celui de la rangée « Des drames pour toi ».
   Pas « ce que tu regardes le plus » mais « ce que tu aimes le plus souvent ».
   Le plancher de `tauxParGenre` fait le tri : un genre à un seul titre vu
   afficherait 100 % et gouvernerait l'écran.

   Les familles sont fondues sur le nom CANONIQUE : « Action » côté films et
   « Action & Adventure » côté séries sont le même genre, et les compter deux
   fois donnait deux rangées jumelles — le même défaut que le pavé de texte du
   point 8 affichait en toutes lettres. */
function genreDuTaux(cadre){
  const par = {};
  famillesDuCadre(cadre).forEach(f=>{
    tauxParGenre(f).forEach(e=>{
      if(!e.mesurable || !e.aimes) return;
      const nom = (typeof genreCanon === 'function') ? genreCanon(e.genre) : e.genre;
      const c = par[nom] || (par[nom] = { nom:nom, vus:0, aimes:0 });
      c.vus += e.vus; c.aimes += e.aimes;
    });
  });
  /* B1 (09/08, relecture) — LE CINQUIÈME SITE. Celui-ci canonisait déjà, mais
     avec `genreCanon` seul, qui ne connaît que trois paires : écarter
     « Familial » laissait la rangée « genre du taux » se construire sur
     « Kids ». Il passe donc par le même `estGenreExclu` que les quatre autres.
     Le fondu des familles, lui, reste sur `genreCanon` : ce n'est pas le même
     travail — il regroupe deux libellés d'un même genre, il ne compare pas à
     une consigne donnée. */
  return Object.keys(par).map(k => par[k])
    .filter(e => !estGenreExclu(e.nom))
    .map(e => Object.assign(e, { taux: e.aimes / e.vus }))
    .sort((a,b)=> b.taux - a.taux || b.vus - a.vus)[0] || null;
}

/* §3.7 — LA RANGÉE QUI NE TE RESSEMBLE PAS. Bornée par ÉPOQUE, jamais par
   genre : un incontournable se voit pour se faire son idée. La décennie tourne
   au jour, sinon on sert Le Parrain et Shawshank jusqu'à la fin des temps, et
   ELLE PASSE DANS LE TITRE. Le seul garde-fou est le genre explicitement
   écarté dans Mes goûts — ce n'est pas une borne de genre, c'est le respect
   d'une consigne donnée ; `tamiser` s'en charge pour toutes les rangées. */
const DECENNIES_INCONT = [
  { cle:'1970', titre:'Les incontournables des années 70',   de:'1970-01-01', a:'1979-12-31' },
  { cle:'1980', titre:'Les incontournables des années 80',   de:'1980-01-01', a:'1989-12-31' },
  { cle:'1990', titre:'Les incontournables des années 90',   de:'1990-01-01', a:'1999-12-31' },
  { cle:'2000', titre:'Les incontournables des années 2000', de:'2000-01-01', a:'2009-12-31' },
  { cle:'2010', titre:'Les incontournables des années 2010', de:'2010-01-01', a:'2019-12-31' }
];
function decennieVitrine(){
  return DECENNIES_INCONT[jourVitrine() % DECENNIES_INCONT.length];
}
/* Beaucoup de votes ET très bien noté : c'est la définition de « forte
   reconnaissance » du §3.7. Le plancher diffère entre films et séries — le
   catalogue de séries est beaucoup plus petit, le même chiffre le viderait. */
function requeteIncont(media, dec){
  const champ = media === 'movie' ? 'primary_release_date' : 'first_air_date';
  const p = { include_adult:'false', page:'1', sort_by:'vote_count.desc',
              'vote_count.gte': media === 'movie' ? '4000' : '1500',
              'vote_average.gte':'7.3' };
  p[champ+'.gte'] = dec.de; p[champ+'.lte'] = dec.a;
  /* Pas de filtre plateformes ici, DÉLIBÉRÉMENT : cette rangée parle de
     notoriété, pas de catalogue, et sa condition d'affichage est « toujours »
     (§3.4). La restreindre aux abonnements déclarés l'aurait fait disparaître
     certains jours — une rangée « toujours » qui s'absente est un écran cassé.
     Même raison que pour « Bientôt » et « Avec X ». */
  return { media:media, p:p };
}

/* §3.4 rangée 8 — ce qui est réellement lançable ce soir. La rangée n'existe
   que si des abonnements ont été déclarés : c'est la seule chose que l'app ne
   peut pas deviner, et sans elle la requête n'a pas de sujet. */
function requetePlatesRangee(media){
  const l = (typeof mesPlates === 'function') ? mesPlates() : [];
  if(!l.length) return null;
  const p = Object.assign({ include_adult:'false', page:'1' }, triSuggestions(), {
    with_watch_providers: l.map(x=>x.id).join('|'),
    watch_region: REGION_PLATO,
    with_watch_monetization_types: 'flatrate' });
  return { media:media, p:p };
}
/* « Sur Netflix et Max » — le titre NOMME les plateformes tant qu'elles
   tiennent, parce que c'est ça qui dit d'où vient la rangée (§3.2). Au-delà de
   deux, la liste cesse d'être lisible d'un coup d'œil et on retombe sur une
   formule générale. */
function titreRangeePlates(){
  const l = (typeof mesPlates === 'function') ? mesPlates() : [];
  if(!l.length) return '';
  if(l.length === 1) return 'Sur ' + l[0].nom;
  if(l.length === 2) return 'Sur ' + l[0].nom + ' et ' + l[1].nom;
  return 'Sur tes plateformes';
}

/* §3.5 — LE CERCLE, la meilleure carte et elle est déjà dans l'app.

   Aucune donnée nouvelle à collecter : le partage existe déjà. UNE SEULE
   rangée, généraliste, qui mélange les bibliothèques de tous les proches —
   pas de rangée par personne, on n'en met aucun en avant. Pas de proches, pas
   de section, et AUCUNE invitation dans Découvrir.

   FRONTIÈRE DE CONFIANCE. Ces objets viennent de la colonne `data` d'une AUTRE
   personne, qu'elle peut écrire par appel direct à l'API. Un identifiant qui
   n'est pas une suite de chiffres n'entre pas dans le paquet (`estIdTmdb`) —
   et pas un échappement à la place : `escJs` laisserait passer un identifiant
   absurde jusqu'à `/tv/<n'importe quoi>` côté relais. */
const CERCLE_BIBLIOS_MAX = 6;      // au-delà, c'est une cascade réseau, pas une rangée
async function chargerBibliosCercle(){
  const suivis = ((typeof partage === 'object' && partage && partage.suivis) || [])
    .slice(0, CERCLE_BIBLIOS_MAX);
  if(!suivis.length) return [];
  await Promise.all(suivis.map(async p=>{
    if(biblios[p.id]) return;                     // déjà en mémoire : on ne redemande pas
    try{ await chargerBiblio(p.id); }catch(e){}
  }));
  return suivis.filter(p => biblios[p.id] && !biblios[p.id].erreur);
}

/* L'ORDRE FAIT TOUTE LA VALEUR DE LA RANGÉE, puisqu'elle est unique. Trois
   critères, dans cet ordre exact (§3.5) :
     1. combien de proches l'ont — le principe de corroboration ;
     2. la proximité avec les goûts, à égalité ;
     3. la récence chez eux.
   Et on exclut ce qu'il a déjà : `tamiser` s'en charge en aval.

   La famille se lit sur les genres, comme `familleDe` le fait déjà pour la
   bibliothèque locale : une bibliothèque partagée ne porte pas la langue
   d'origine. C'est l'approximation que l'app assume depuis toujours, elle ne
   sert ici qu'à répartir, jamais à écarter un résultat d'une requête. */
async function titresDuCercle(cadre){
  return cercleDepuisBiblios(await chargerBibliosCercle(), cadre);
}
/* Le classement est séparé de la lecture réseau, et pas par élégance : c'est
   l'ordre qui fait toute la valeur de cette rangée, et un tri qu'on ne peut
   pas éprouver sans serveur ne s'éprouve jamais. */
function cercleDepuisBiblios(gens, cadre){
  if(!gens.length) return [];
  const fams = famillesDuCadre(cadre);
  const mesGenres = {};
  fams.forEach(f => genresDeFamille(f).forEach(n=>{ mesGenres[String(n).toLowerCase()] = 1; }));

  const compte = {};
  gens.forEach(p=>{
    const b = biblios[p.id] || {};
    [['shows','tv'],['movies','movie']].forEach(([cle, media])=>{
      if(cadre.medias.indexOf(media) < 0) return;
      Object.values(b[cle] || {}).forEach(o=>{
        if(!o || o.id == null || !estIdTmdb(o.id)) return;
        const nom = media === 'tv' ? o.name : o.title;
        if(!nom || !o.poster) return;
        const genres = Array.isArray(o.genres) ? o.genres.map(String) : [];
        if(fams.indexOf(familleDe({ genres:genres }, media)) < 0) return;
        const k = media+':'+o.id;
        const e = compte[k] || (compte[k] = { media:media, o:o, nom:nom, genres:genres,
                                              n:0, quand:0 });
        e.n++;
        const q = Number(o.watchedAt || o.addedAt || 0);
        if(isFinite(q) && q > e.quand) e.quand = q;
      });
    });
  });

  return Object.keys(compte).map(k=>compte[k])
    .map(e=>{
      const proximite = e.genres.filter(g => mesGenres[g.toLowerCase()]).length;
      /* Les genres partagés sont retraduits en identifiants TMDB : sans eux, un
         genre explicitement écarté dans Mes goûts passerait au travers de
         `tamiser`, qui ne sait lire qu'une liste d'identifiants. Une consigne
         donnée par la personne ne doit sauter sur aucune source. */
      const ids = e.genres.map(g => genreParNom(e.media, g)).filter(x => x != null);
      return { corrob:e.n, proximite:proximite, quand:e.quand,
               x:{ id:e.o.id, media:e.media, nom:e.nom, affiche:e.o.poster,
                   bandeau:null,
                   date: e.media === 'tv' ? (e.o.first || null) : (e.o.date || null),
                   note: e.o.note || null, votes:0, genre_ids:ids, langue:null } };
    })
    .sort((a,b)=> b.corrob - a.corrob || b.proximite - a.proximite || b.quand - a.quand)
    .map(e => e.x);
}

/* ===========================================================================
   SPEC-04 LOT A (10/08/2026) — DÉCOUVRIR NOUVELLE GÉNÉRATION, LE SOCLE SANS IA

   Quatre choses arrivent en même temps sur cet écran, et elles sont
   indépendantes les unes des autres :

     · LA RÈGLE DES 10 — un carrousel montre dix affiches ou n'existe pas ;
     · QUATRE HUMEURS — qui se CUMULENT avec la famille (Tout/Films/Séries/Animés) ;
     · CINQ RANGÉES DE PLUS — Top 10, Acclamés, Week-end, Pépites, Classiques ;
     · DES RYTHMES — chaque rangée se renouvelle à sa cadence, jamais sous le doigt.

   AUCUNE RANGÉE EXISTANTE NE DISPARAÎT (§1). Les rangées du moteur — « Dans
   l'esprit de X » (renommée ici « Parce que tu as aimé X », §1 rangée 3), le
   croisement des favoris, l'acteur, le genre, les sections, le cercle, les
   incontournables, les plateformes, les nouveautés et « Bientôt » — sont toutes
   conservées ; elles rejoignent simplement la nouvelle liste et la règle des 10.

   CE QUE LA SPEC APPELLE « SUGGESTIONS DU JOUR » (sa rangée 1, source « moteur
   existant ») N'EST PAS UNE RANGÉE DE PLUS, et c'est un choix qu'il faut
   assumer : §3.2 de la spec fonctionnelle interdit un titre de rangée qui ne
   dit pas d'où elle vient — « Suggestions du jour » ne dit rien. Ce sont donc
   les rangées personnelles existantes, chacune nommée par sa source, qui
   occupent ce créneau. Point à trancher par Adrien s'il voulait vraiment une
   rangée nommée ainsi ; elle serait alors un doublon de ce qui est déjà à
   l'écran, ou lui volerait ses titres (`vus` est partagé).
=========================================================================== */

/* LA RÈGLE DES 10, STRICTE (§0.5). Dix titres ou la rangée n'existe pas.
   L'ordre des opérations est celui de la spec, et il est respecté à la lettre :
     (a) on ÉLARGIT d'abord via TMDB — c'est `remplirSugg`, dont la cible est
         déjà de dix et le garde-fou de trois pages (une page d'origine + DEUX
         pages supplémentaires, exactement le plafond demandé au §6) ;
     (b) si le compte n'y est toujours pas, la rangée ne s'affiche pas et ses
         titres partent dans « Aussi pour toi » ;
     (c) « Aussi pour toi » obéit à la même règle.
   Ce qui change par rapport au lot D : celui-ci affichait une rangée de deux
   titres au motif qu'« une rangée courte dit quelque chose de vrai ». La spec
   tranche dans l'autre sens — « mieux vaut 3 rangées pleines que 9 trouées »
   (§0.6) — et les orphelins ne sont plus perdus, ils vont dans la rangée de
   repli. C'est le seul renversement de décision de ce lot ; il est explicite. */
const RANGEE_MINI = 10;
/* La seule exception, et elle vient de la maquette qui fait foi — voir le
   commentaire au point d'appel, dans `rangeesSuggerees`. */
const AVENIR_MINI = 3;
/* Les rangées bâties sur une source FINIE ne peuvent pas s'élargir : le cercle
   lit des bibliothèques déjà entières, le croisement des favoris ne se recroise
   pas, « Bientôt » a été rangé par date d'un bloc. Elles passent quand même la
   règle des 10 — c'est ce que la spec demande — mais sans étape (a). */

/* ---------------------------------------------------------------------------
   LES QUATRE HUMEURS (§2)

   Chacune est une RECETTE TMDB MESURÉE, dans l'esprit de `recettes.md` : les
   volumes ci-dessous ont été relevés en direct sur le relais le 10/08/2026,
   famille par famille, AVANT d'être figés. Aucun seuil n'est deviné.

   TROIS CHOSES QUE LA MESURE A APPRISES, et qu'on ne pouvait pas deviner :

   1. TMDB N'A NI « HORREUR » NI « THRILLER » CÔTÉ SÉRIES. Sa taxonomie de
      séries s'arrête à Mystère (9648). Mesuré : Mystère seul rend 571 séries,
      mais ce sont Mentalist, New York Unité Spéciale et Esprits criminels —
      du polar de prime time, pas du frisson. Les mots-clés, eux, rendent 160
      séries et la tête de liste est Supernatural, FROM, Stranger Things,
      Dexter, Twin Peaks, Black Mirror. C'est cette voie qui est retenue.

   2. LE RÉGLAGE « TENSION VS GORE » MORD PEU. `without_keywords=10292` fait
      passer les films d'horreur-thriller de 257 à 234 (−9 %), sans changer la
      tête de liste. Il est gardé — il ne coûte rien et il retire ce qu'il
      annonce — mais il ne fait pas à lui seul la promesse « de la tension,
      jamais de gore » : c'est la couche IA du lot C qui l'affinera par profil.

   3. « RÉFLÉCHIR » PAR MOTS-CLÉS SEULS EST TROP ÉTROIT. `twist ending | plot
      twist | boucle temporelle` ne rend que 12 séries et 5 films : une rangée
      de dix ne tiendrait pas trois jours. On ajoute donc « psychological »
      (272553) côté séries — 78 titres, tête de liste Dark, Homeland, You,
      Re:Zero — et on retombe sur les GENRES côté films (878|9648, 402 titres,
      tête de liste Interstellar, Psychose, Seven, Inception).

   Le libellé de l'humeur ne parle jamais de moteur (§3.2) : « De la tension,
   pas du sang » dit ce qu'on va voir, pas comment c'est calculé.
--------------------------------------------------------------------------- */
/* `raison` est la ligne du hero d'humeur EN MODE SANS IA, et elle obéit au
   §0.4 à la lettre : elle décrit la RECETTE — ce que le titre est, et d'où il
   sort — jamais un sentiment prêté à quelqu'un. « Choisi sans gore » est
   vérifiable dans la requête ; « tu vas adorer » ne l'est pas et n'existera
   jamais dans cette app. Le lot C remplacera cette ligne par le pitch de l'IA
   quand l'interrupteur sera allumé ; tant qu'il ne l'est pas, celle-ci est la
   bonne réponse, pas un pis-aller. */
const HUMEURS = [
  { cle:'rire',      emoji:'😂', label:'Rire',             ceSoir:'Pour rire ce soir',
    principale:'Drôle, mais pas que',         sures:'Le rire, valeurs sûres',
    raison:'Choisi dans les comédies les mieux notées.' },
  { cle:'frisson',   emoji:'😱', label:'Frissonner',       ceSoir:'Pour frissonner ce soir',
    principale:'De la tension, pas du sang',  sures:'Le frisson, valeurs sûres',
    raison:'De la tension — le gore est écarté de la sélection.' },
  { cle:'reflechir', emoji:'🧠', label:'Réfléchir',        ceSoir:'Pour réfléchir ce soir',
    principale:'Des idées qui restent',       sures:'Les idées, valeurs sûres',
    raison:'Choisi parmi les récits à twist et les puzzles.' },
  { cle:'detente',   emoji:'🛋', label:'Me vider la tête', ceSoir:'Pour te vider la tête ce soir',
    principale:'Zéro effort, que du plaisir', sures:'La détente, valeurs sûres',
    raison:'Court, léger, rien à suivre d\'un épisode à l\'autre.' }
];
function humeurDef(cle){ return HUMEURS.find(h => h.cle === cle) || null; }
/* L'humeur affichée. `null` au repos — et « au repos » veut dire l'écran
   d'avant SPEC-04, augmenté de ses nouvelles rangées, rien de plus. */
function humeurActive(){
  const h = (ui.disc && ui.disc.humeur) || null;
  return humeurDef(h) ? h : null;
}

/* LES RECETTES, ET LEUR MESURE. Le nombre en fin de ligne est le
   `total_results` relevé le 10/08/2026 sur le relais de l'app. Les mots-clés
   ont été résolus par `/search/keyword`, jamais devinés :
     10292  gore              · 12565  psychological thriller
     272553 psychological     · 315058 horror        · 50009  survival horror
     326438 twist ending      · 275311 plot twist    · 10854  boucle temporelle
     193171 sitcom
   Les genres partent en OU (barre) sauf quand le ET est la DÉFINITION de la
   recette : `27,53` veut dire « horreur ET thriller », `16,35` veut dire
   « animation ET comédie ». C'est la même règle qu'ailleurs dans l'app. */
const RECETTES_HUMEUR = {
  rire: {
    /* On écarte le drame : sans ça la comédie dramatique remonte en masse, et
       ce n'est pas ce qu'on demande quand on veut rire (leçon de recettes.md). */
    movie: { with_genres:'35', without_genres:'18', 'vote_average.gte':'6.3', 'vote_count.gte':'400' }, // 1 349
    tv:    { with_genres:'35', without_genres:'18', 'vote_average.gte':'7',   'vote_count.gte':'80'  }, //   887
    anime: { with_genres:'16,35', 'vote_average.gte':'6.5', 'vote_count.gte':'40' }                     //   519
  },
  frisson: {
    movie: { with_genres:'27,53', without_keywords:'10292',
             'vote_average.gte':'6.3', 'vote_count.gte':'500' },                                        //   234
    tv:    { with_keywords:'315058|50009|12565', 'vote_average.gte':'6.8', 'vote_count.gte':'80' },     //   160
    anime: { with_genres:'16', with_keywords:'315058|50009|12565|272553', 'vote_count.gte':'40' }       //   120
  },
  reflechir: {
    movie: { with_genres:'878|9648', 'vote_average.gte':'7', 'vote_count.gte':'1000' },                 //   402
    tv:    { with_keywords:'326438|275311|10854|272553',
             'vote_average.gte':'7.5', 'vote_count.gte':'80' },                                         //    78
    /* 60 titres, et c'est la seule recette du lot qui a demandé deux passages :
       le relais avait d'abord refusé cette URL, et le chiffre venait d'une
       reconstruction par union de deux sous-requêtes. Re-mesurée en direct le
       10/08 : 60, tête de liste Death Note, Steins;Gate, Psycho-Pass,
       Evangelion, Kaiji. Un chiffre reconstruit n'est pas un chiffre mesuré,
       et celui-ci l'est maintenant. */
    anime: { with_genres:'16', with_keywords:'272553|10854|326438',
             'vote_average.gte':'7.5', 'vote_count.gte':'40' }                                          //    60
  },
  detente: {
    /* « Me vider la tête » = court et sans fil rouge. Côté films, la durée ;
       côté séries, le mot-clé `sitcom`, qui rend exactement ce qu'on cherche
       (Les Simpson, Friends, Modern Family, Futurama, The Office) là où le
       genre Comédie rend 1 671 titres dont The Rookie et Shameless. */
    movie: { with_genres:'35|10751', 'with_runtime.gte':'60', 'with_runtime.lte':'105',
             'vote_average.gte':'6.3', 'vote_count.gte':'500' },                                        // 1 450
    tv:    { with_keywords:'193171', 'vote_average.gte':'6.8', 'vote_count.gte':'80' },                 //   222
    anime: { with_genres:'16,35', 'vote_count.gte':'40' }                                               //   545
  }
};

/* Ce qui fait d'une requête une requête d'ANIMÉS : la langue et le genre
   Animation. Écrit une fois — c'était recopié dans cinq requêtes. */
function cadreAnimeParams(media, cadre){
  if(cadre.origine !== 'anime') return {};
  const a = genreParNom(media, 'Animation');
  const p = { with_original_language:'ja' };
  if(a != null) p.with_genres = String(a);
  return p;
}
/* « Il y a quinze ans » — en années glissantes, jamais en date fixe : sinon la
   recette vieillit toute seule (leçon de recettes.md, « un classique que j'ai
   raté »). */
function anneeMoins(n){
  const a = Number(String(todayISO()).slice(0, 4));
  return (isFinite(a) ? a - n : 2011) + '-12-31';
}

/* La requête d'une humeur, pour un média et une variante :
     'principale' — la rangée de tête de l'humeur ;
     'sures'      — les valeurs sûres, note ≥ 8 (§2) ;
     'courts'     — l'intersection humeur × format court.
   MESURÉ, et c'est important : « valeurs sûres » côté films de frisson ne rend
   que QUATRE titres (Shining, Psychose, Obsession, Thriller de Michael
   Jackson). La rangée ne s'affichera donc pas dans cette famille — c'est
   exactement ce que la règle des 10 doit faire, et ses quatre titres partent
   dans « Aussi pour toi ». Côté séries la même recette rend 45 titres. */
function requeteHumeur(media, cadre, cle, variante){
  const anime = cadre.origine === 'anime';
  const base = (RECETTES_HUMEUR[cle] || {})[anime ? 'anime' : media];
  if(!base) return null;
  const p = Object.assign({ include_adult:'false', page:'1', sort_by:'popularity.desc' },
                          base, cadreAnimeParams(media, cadre));
  /* L'animé impose son genre Animation ; quand la recette en porte déjà un
     (comédie), les deux partent en ET, ce qui est bien ce qu'on veut. */
  if(anime && base.with_genres) p.with_genres = base.with_genres;
  if(variante === 'sures'){ p['vote_average.gte'] = '8'; p.sort_by = 'vote_count.desc'; }
  if(variante === 'courts'){
    if(media === 'movie'){ p['with_runtime.gte'] = '60'; p['with_runtime.lte'] = '105'; }
    /* Côté séries, « une histoire complète » a un nom chez TMDB : la
       mini-série (`with_type=2`). Mesuré sur le frisson : 53 titres, tête de
       liste Ça, The Haunting of Hill House, Bly Manor, The Outsider — c'est
       très exactement la rangée qu'on décrit. Le nombre de saisons et
       d'épisodes, lui, n'est filtrable NULLE PART dans `/discover`. */
    else p.with_type = '2';
  }
  /* SPEC-04 lot C §2 (a) — L'AFFINAGE DE LA RECETTE SELON LE PROFIL, et il se
     fait ICI, localement, sans une requête. Le §2 confie cet affinage à l'IA ;
     le relais du lot B, lui, ne rendait pour `profil_humeur` qu'une PHRASE, pas
     des critères `/discover`. Deviner des mots-clés TMDB dans du texte libre
     serait précisément l'à-peu-près que le §0.4 interdit ailleurs. On garde
     donc le sens de la règle — « Frissonner pour CET utilisateur, ce n'est pas
     le même Frissonner que pour un autre » — avec la matière qu'on a déjà sous
     la main : ses 👍 et ses 👎. Une seule inflexion, la seule qui soit
     mesurable et que le §2 nomme en toutes lettres : la tension contre le gore.
     Voir `recetteAffineeHumeur` (app-14) pour la règle, et le rapport de lot
     pour la question posée à Adrien. */
  /* CORRECTION DE RELECTURE (10/08) — L'AFFINAGE EST SOUS L'INTERRUPTEUR.
     Il s'appliquait interrupteur ÉTEINT : « Frissonner » ajoutait alors
     `without_keywords=10292` et le rendu différait du lot A, alors que le §4.5
     promet que l'app éteinte est EXACTEMENT l'app d'avant. Le §2 range
     d'ailleurs cet affinage dans « Avec IA (couche optionnelle) ».
     La décision d'Adrien du 10/08 autorise à le calculer LOCALEMENT plutôt que
     par une requête ; elle ne dit pas qu'il déborde du périmètre de
     l'interrupteur. Il reste donc gratuit, et il reste optionnel. */
  if(typeof recetteAffineeHumeur === 'function' &&
     typeof iaActive === 'function' && iaActive('decouvrir')){
    const fin = recetteAffineeHumeur(cle);
    /* 10292 = « gore » chez TMDB. La recette films du frisson l'écarte déjà ;
       ce qu'on ajoute ici, c'est de l'écarter AUSSI côté séries et animés, pour
       un profil qui a dit deux fois qu'il n'en voulait pas. */
    if(fin.sansGore){
      p.without_keywords = p.without_keywords ? p.without_keywords + ',10292' : '10292';
    }
  }
  Object.assign(p, filtreMesPlates());
  return { media:media, p:p };
}

/* ---------------------------------------------------------------------------
   LES QUATRE RANGÉES ÉDITORIALES (§1, rangées 6 à 9)

   Elles ne dépendent d'AUCUN goût déclaré, et c'est ce qui fait leur valeur :
   elles sont pleines dès le premier jour, chez quelqu'un dont la bibliothèque
   est vide. Toutes les mesures datent du 10/08/2026.
--------------------------------------------------------------------------- */
/* « Acclamés par la critique » : note ≥ 8 et le plancher de votes de la maison
   (100, `DISC_VOTES_MINI`). Mesuré : 470 films, 1 124 séries, 325 animés. */
const ACCLAMES_NOTE = '8';
function requeteAcclames(media, cadre){
  const p = Object.assign({ include_adult:'false', page:'1', sort_by:'vote_count.desc',
                            'vote_average.gte': ACCLAMES_NOTE,
                            'vote_count.gte': String(typeof DISC_VOTES_MINI === 'number'
                                                     ? DISC_VOTES_MINI : 100) },
                          cadreAnimeParams(media, cadre), filtreMesPlates());
  return { media:media, p:p };
}
/* « À finir en un week-end ». La spec dit « séries : ≤ 2 saisons OU ≤ 10
   épisodes ». CE FILTRE N'EXISTE PAS DANS `/discover` — ni nombre de saisons,
   ni nombre d'épisodes — et il n'y a aucun moyen de l'obtenir sans ouvrir la
   fiche de chaque titre, c'est-à-dire vingt requêtes par rangée. Le mot que
   TMDB connaît pour « une histoire complète, courte » est la mini-série
   (`with_type=2`) : mesuré, il rend WandaVision, Chernobyl, Le Jeu de la dame,
   Frères d'armes — 695 séries, 40 animés. Côté films, la durée : 1 772 titres
   entre 1 h et 1 h 45, vérifiés cohérents sur l'échantillon rendu. */
function requeteWeekend(media, cadre){
  const p = { include_adult:'false', page:'1', sort_by:'vote_count.desc' };
  if(media === 'movie'){
    p['with_runtime.gte'] = '60'; p['with_runtime.lte'] = '105';
    p['vote_average.gte'] = '6.8'; p['vote_count.gte'] = '500';       // 1 772
  } else {
    p.with_type = '2';
    if(cadre.origine === 'anime'){ p['vote_count.gte'] = '40'; }      //    40
    else { p['vote_average.gte'] = '7'; p['vote_count.gte'] = '50'; } //   695
  }
  Object.assign(p, cadreAnimeParams(media, cadre), filtreMesPlates());
  return { media:media, p:p };
}
/* « Des pépites que tu as ratées » — LA RANGÉE QUI A DEMANDÉ TROIS MESURES.
   La spec dit « note ≥ 7,5 + popularité SOUS un plafond (à mesurer) ». TMDB
   n'a pas de `popularity.lte` ; le plafond se pose donc sur `vote_count.lte`.
   Restaient deux façons de trier dans cette fenêtre, et les deux ratent :
     · `vote_average.desc` remonte des obscurités sans intérêt (telenovelas,
       documentaires hispanophones à 200 votes) ;
     · `popularity.desc` remonte les sorties de la semaine, pas encore votées —
       Spider-Man, Toy Story 5, le Mandalorien. Une nouveauté n'est pas une
       pépite ratée.
   Ce qui marche est le troisième : `vote_count.desc` DANS la fenêtre, plus une
   borne d'ancienneté de deux ans. On obtient « les plus connus des peu
   connus », et la mesure le confirme : Lady Vengeance, Mississippi Burning,
   Une séparation, Perfect Days, La Colline aux coquelicots. 829 films,
   1 311 séries, 412 animés (Clannad, Angel Beats!, Mirai Nikki). */
const PEPITES_FRAICHEUR = 2;
function requetePepites(media, cadre){
  const champ = media === 'movie' ? 'primary_release_date' : 'first_air_date';
  const anime = cadre.origine === 'anime';
  const p = { include_adult:'false', page:'1', sort_by:'vote_count.desc',
              'vote_average.gte':'7.5' };
  if(media === 'movie'){      p['vote_count.gte'] = '300'; p['vote_count.lte'] = '2000'; }
  else if(anime){             p['vote_count.gte'] = '80';  p['vote_count.lte'] = '500';  }
  else {                      p['vote_count.gte'] = '150'; p['vote_count.lte'] = '900';  }
  p[champ + '.lte'] = anneeMoins(PEPITES_FRAICHEUR);
  Object.assign(p, cadreAnimeParams(media, cadre), filtreMesPlates());
  return { media:media, p:p };
}
/* « Les classiques à rattraper » : plus de quinze ans, note ≥ 7,5, et un
   plancher de votes ÉLEVÉ — c'est lui qui fait la différence entre un classique
   et un vieux film. Mesuré : 202 films (Inception, The Dark Knight, Fight Club,
   Les Évadés), 328 séries, 171 animés. Le plancher diffère par famille, comme
   pour les incontournables : le catalogue de séries est bien plus petit. */
const CLASSIQUES_AGE = 15;
function requeteClassiques(media, cadre){
  const champ = media === 'movie' ? 'primary_release_date' : 'first_air_date';
  const anime = cadre.origine === 'anime';
  const p = { include_adult:'false', page:'1', sort_by:'vote_count.desc',
              'vote_average.gte':'7.5',
              'vote_count.gte': media === 'movie' ? '5000' : (anime ? '100' : '500') };
  p[champ + '.lte'] = anneeMoins(CLASSIQUES_AGE);
  Object.assign(p, cadreAnimeParams(media, cadre), filtreMesPlates());
  return { media:media, p:p };
}
/* ===== LE BUDGET DE REQUÊTES, MESURÉ ET CONSIGNÉ (§6) =====

   Mesuré le 10/08/2026 en rejouant `chargerSuggestions` contre un faux
   catalogue construit pour être le PIRE cas : chaque rangée y est forcée
   d'aller chercher ses deux pages supplémentaires. Ce sont donc des plafonds,
   pas des moyennes.

     Famille        avant SPEC-04   après   2ᵉ ouverture du jour
     Tout                 42          66            0
     Films                24          36            0
     Animés               16          28            0
     Tout + une humeur    (42)        24            0

   TROIS CHOSES À LIRE LÀ-DEDANS.

   1. LE SURCOÛT EST BORNÉ, et il est entièrement dû aux quatre rangées
      éditoriales : quatre rangées × deux médias × trois pages au plus = 24.
      C'est exactement l'écart mesuré sur « Tout ». Il n'y a pas de fuite
      ailleurs.
   2. UNE HUMEUR COÛTE MOINS CHER QUE LE REPOS (24 contre 66), parce qu'elle ne
      demande QUE ses trois rangées et les nouveautés. Toucher une humeur n'est
      donc pas un geste cher, et le second appui ne coûte rien du tout : le
      repos est resté dans sa propre case de cache.
   3. LA DEUXIÈME OUVERTURE DU JOUR COÛTE ZÉRO, sur les quatre colonnes. C'est
      le cache de 24 h, inchangé. Le budget ci-dessus est un budget PAR JOUR et
      par famille visitée, pas par ouverture d'écran.

   Le script de mesure n'est pas versionné : il tient en cinquante lignes de
   Playwright et se réécrit plus vite qu'il ne se maintient. Ce qui compte est
   le chiffre, et il est ici. */

/* La table des quatre, lue par le calcul ET par « Tout voir » : une seule
   source pour la requête d'une rangée et pour la suite de cette rangée, sinon
   la grille dépliée montre autre chose que le rail. */
const RANGEES_EDITO = [
  { cle:'acclames',   titre:'Acclamés par la critique',   requete:requeteAcclames,
    periode:'semaine', melange:'jour' },
  { cle:'weekend',    titre:'À finir en un week-end',     requete:requeteWeekend,
    periode:'semaine', melange:null },
  { cle:'pepites',    titre:'Des pépites que tu as ratées', requete:requetePepites,
    periode:'semaine', melange:null },
  { cle:'classiques', titre:'Les classiques à rattraper', requete:requeteClassiques,
    periode:'mois',    melange:'semaine' }
];
function editoParCle(cle){ return RANGEES_EDITO.find(r => r.cle === cle) || null; }

/* ---------------------------------------------------------------------------
   « TOP 10 POUR TOI » (§1 rangée 2)

   RETOUR-01 POINT 3, 11/08/2026 — ELLE CHANGE DE NATURE, SUR DÉCISION D'ADRIEN.

   CE QU'ELLE ÉTAIT : la seule rangée de Découvrir qui ne proposait rien à
   découvrir. Elle montrait la bibliothèque, classée par le duel puis par les
   👍. Constat de prod : « n'affiche que des titres déjà vus — ça n'a pas de
   sens dans Découvrir ». C'est juste. Un écran qui répond à « que regarder ce
   soir ? » n'ouvre pas sur dix titres déjà regardés, et le classement des vus
   a déjà son écran — le panthéon de Mon profil, où il est chez lui.

   CE QU'ELLE EST : un TOP 10 DE RECOMMANDATIONS. Dix titres NON VUS, classés
   par affinité avec ce que le duel et les 👍 disent des goûts. Le libellé ne
   change pas — « Top 10 pour toi » décrit mieux ça que l'ancienne rangée.

   D'OÙ VIENNENT LES CANDIDATS, ET POURQUOI ÇA NE COÛTE RIEN. La rangée
   n'ouvre AUCUNE requête à elle : elle repêche dans les viviers que les autres
   rangées de l'écran ont déjà rapportés, et les RECLASSE. C'est ce qui fait
   d'elle un « top » : la crème de tout ce que Découvrir a à proposer
   aujourd'hui, sortie devant. Elle ne consomme donc PAS le `vus` partagé — un
   titre du Top 10 peut reparaître plus bas dans la rangée dont il vient, comme
   dans n'importe quel « meilleur de ». La règle « le premier servi garde les
   titres » vaut entre rangées qui PUISENT ; celle-ci ne puise pas, elle relit.

   L'INVARIANT DU POINT 3, et il n'a aucune exception : un titre de la
   bibliothèque n'entre jamais ici. `dejaChezMoi` le dit, et les viviers sont
   déjà passés par `tamiser` — la double garde est volontaire, parce que c'est
   exactement la régression qu'on corrige.

   LE CLASSEMENT. L'affinité d'abord (les genres du podium pèsent plus que ceux
   des 👍, un genre ne peut pas peser plus de trois fois), le rang du vivier
   d'origine ensuite (une recommandation du podium passe devant une nouveauté),
   la note TMDB enfin, le nom pour finir. Aucun tirage au sort : deux rendus de
   suite donnent le même ordre, exigence de §1 (« jamais de changement sous le
   doigt »).
--------------------------------------------------------------------------- */
const TOP10_TAILLE = 10;
/* Les genres qui définissent une humeur. Noms canoniques (libellé film),
   `genreCanon` s'occupe des séries. */
const GENRES_HUMEUR = {
  rire:      ['Comédie'],
  frisson:   ['Horreur','Thriller','Mystère'],
  reflechir: ['Science-Fiction','Drame','Mystère'],
  detente:   ['Comédie','Familial','Animation']
};
/* Le poids d'un genre selon d'où il vient. Le podium est un jugement rendu
   (deux titres comparés, un choisi) ; le 👍 est un jugement isolé. Le premier
   vaut donc davantage — c'est la même hiérarchie que `moteurCoeur`. */
const TOP10_PODIUM = 6, TOP10_AIME = 4, TOP10_GENRE_MAX = 3;

/* Le profil d'affinité : genre canonique en minuscules → poids. Construit sur
   la bibliothèque, sans une seule requête. */
function profilAffiniteTop10(cadre){
  const poids = {};
  const ajouter = (genres, p)=>{
    (genres || []).forEach(g=>{
      const n = String((typeof genreCanon === 'function') ? genreCanon(g) : g).toLowerCase();
      if(!n) return;
      poids[n] = Math.min((poids[n] || 0) + p, p * TOP10_GENRE_MAX);
    });
  };
  famillesDuCadre(cadre).forEach(f=>{
    moteurCoeur(f).forEach(t=>{
      if(cadre.medias.indexOf(t.media) < 0) return;
      const p = t.rang >= 0 ? TOP10_PODIUM : (aAime(t.media, t.id) ? TOP10_AIME : 0);
      if(p) ajouter(t.genres, p);
    });
  });
  return poids;
}
/* L'affinité d'un candidat TMDB. Les candidats portent des IDENTIFIANTS de
   genre, le profil des NOMS : `nomGenreParId` fait le pont, et `genreCanon`
   réconcilie les deux taxonomies (film et série ne partagent aucun id).
   Si `genresTMDB` n'est pas chargé, l'affinité vaut zéro partout et le
   classement retombe sur le rang du vivier puis la note — dégradé, jamais
   faux. */
function affiniteTop10(x, poids){
  let s = 0;
  (x.genre_ids || []).forEach(id=>{
    const n = (typeof nomGenreParId === 'function') ? nomGenreParId(x.media, id) : null;
    if(!n) return;
    s += poids[String((typeof genreCanon === 'function') ? genreCanon(n) : n).toLowerCase()] || 0;
  });
  return s;
}
/* `viviers` : [{ l:[candidats], poids:n }], le poids disant de quelle rangée
   la liste vient. Appelé une seule fois, depuis le calcul de la vitrine, quand
   toutes les rangées sont composées. */
function top10Pour(cadre, humeur, viviers){
  const voulus = humeur ? (GENRES_HUMEUR[humeur] || []).map(n => String(n).toLowerCase()) : null;
  const poids = profilAffiniteTop10(cadre);
  const colle = x => {
    if(!voulus) return true;
    return (x.genre_ids || []).some(id=>{
      const n = (typeof nomGenreParId === 'function') ? nomGenreParId(x.media, id) : null;
      return !!n && voulus.indexOf(
        String((typeof genreCanon === 'function') ? genreCanon(n) : n).toLowerCase()) >= 0;
    });
  };
  const parCle = {};
  (viviers || []).forEach(v=>{
    (v.l || []).forEach(x=>{
      if(!x || !x.id || !x.affiche) return;         // une rangée d'affiches, pas de cases grises
      if(cadre.medias.indexOf(x.media) < 0) return;
      /* L'INVARIANT DU POINT 3 : jamais un titre déjà chez soi — donc jamais un
         titre vu. C'est la régression qu'on corrige, elle se garde deux fois. */
      if(typeof dejaChezMoi === 'function' && dejaChezMoi(x.media, x.id)) return;
      if(typeof estRefuseSugg === 'function' && estRefuseSugg(x.media, x.id)) return;
      /* CORRECTION DE RELECTURE (11/08/2026) — LA GARDE DU 👎 REVIENT.
         L'ancienne `top10Pour` portait `if(avisDe(...) === -1) return;` et la
         réécriture l'a laissée tomber SANS LE DIRE — ni le commit, ni le compte
         rendu ne la mentionnaient, et le test qui la couvrait a été remplacé.
         C'est le pire genre de perte : silencieuse.
         Elle n'est pas redondante avec `dejaChezMoi`. Le chemin d'atteinte est
         réel : marquer vu → 👎 → « Retirer de ma liste » (`removeMovie` ne purge
         pas `db.avis`). Le titre explicitement détesté ressortait alors EN TÊTE
         du top, puisque son genre est celui qu'on regarde. Un 👎 n'est le top de
         personne — c'était vrai avant le point 3, ça l'est toujours. */
      if(typeof avisDe === 'function' && avisDe(x.media, x.id) === -1) return;
      if(!colle(x)) return;
      const k = x.media + ':' + x.id;
      const e = parCle[k] || (parCle[k] = { x:x, rang:0, aff:affiniteTop10(x, poids) });
      e.rang = Math.max(e.rang, v.poids || 1);
    });
  });
  return Object.keys(parCle).map(k => parCle[k])
    .sort((a, b)=> (b.aff - a.aff)
                || (b.rang - a.rang)
                || ((b.x.note || 0) - (a.x.note || 0))
                || (a.x.nom < b.x.nom ? -1 : a.x.nom > b.x.nom ? 1 : 0))
    .slice(0, TOP10_TAILLE)
    .map(e => e.x);
}

/* ---------------------------------------------------------------------------
   LES RYTHMES ET L'ANTI-DÉJÀ-VU (§1, règles transverses)

   Trois promesses à tenir, et elles tirent dans le même sens :

     · JAMAIS DE CHANGEMENT SOUS LE DOIGT. Un rail en cours de défilement ne
       bouge pas. Tout ce qui suit est donc calculé sur la DATE (`jourVitrine`)
       et jamais tiré au sort : `Math.random` ferait bouger l'écran d'un rendu
       à l'autre, et un simple repeint suffirait à perdre le titre qu'on venait
       de repérer.
     · CHAQUE RANGÉE A SA CADENCE. « Acclamés » change de contenu chaque
       semaine et d'ordre chaque jour ; « Classiques » chaque mois, et d'ordre
       chaque semaine. Une composition retenue est REJOUÉE tant que sa période
       n'a pas tourné.
     · UN TITRE VU TROIS JOURS DE SUITE SANS ÊTRE OUVERT RECULE dans sa rangée.

   OÙ C'EST RANGÉ, ET POURQUOI PAS DANS `db` : c'est de l'état d'écran, pas de
   la donnée. Le mettre dans `db` le ferait voyager à chaque synchro, créerait
   des conflits de fusion entre deux téléphones pour du contenu jetable, et
   ferait grossir une base qui part en entier sur le réseau. Il vit donc dans
   `localStorage`, sous sa propre clé, hors de tout ce que la synchro connaît.
   Un stockage indisponible n'est pas une panne : on retombe sur « pas de
   mémoire », c'est-à-dire l'ordre naturel de la source.
--------------------------------------------------------------------------- */
const MEMO_CLE = 'ms.rangees.v1';
/* Au-delà, on oublie les plus anciens. Comme `REFUS_MAX` : un journal qui ne
   se vide jamais finit par coûter plus cher que ce qu'il rend. */
const MEMO_MAX = 600;
const DEJAVU_JOURS = 3;
const MEMO_PERIODES = { jour:1, semaine:7, mois:30 };
/* §1 rangée 8 — l'anti-répétition PROPRE AUX PÉPITES : une pépite affichée
   deux semaines sans être ouverte part se reposer un mois. C'est une règle
   différente de l'anti-déjà-vu à trois jours, qui fait RECULER dans la rangée :
   ici le titre en SORT. Une rangée dont le fond de catalogue dépasse les huit
   cents titres peut se permettre d'en écarter ; une rangée personnelle, non. */
const PEPITE_PATIENCE = 14;   // jours d'affichage sans ouverture
const PEPITE_REPOS    = 30;   // jours de mise au repos
let memoRangees = null;
function memoLire(){
  if(memoRangees) return memoRangees;
  let o = null;
  try{ o = JSON.parse(localStorage.getItem(MEMO_CLE) || 'null'); }catch(e){}
  if(!o || typeof o !== 'object' || Array.isArray(o)) o = {};
  if(!o.compo || typeof o.compo !== 'object') o.compo = {};
  if(!o.vus   || typeof o.vus   !== 'object') o.vus   = {};
  if(!o.pep   || typeof o.pep   !== 'object') o.pep   = {};
  memoRangees = o;
  return o;
}

/* ===========================================================================
   B1 (relecture indépendante du 10/08) — LA DÉCISION SE PREND UNE FOIS PAR
   JOUR, PAS À CHAQUE COMPOSITION.

   LE DÉFAUT, ET IL ÉTAIT RÉEL. `noterAffichage` s'exécute à la FIN de
   `rangeesSuggerees`, donc après que `reculerDejaVus` a déjà composé la
   rangée. Un titre à deux jours consécutifs passait donc à trois APRÈS le
   premier rendu de la journée — et le rendu suivant, dans la même session, le
   faisait reculer. Reproduit sans réseau : la rangée sortait
   `1 2 3 … 12` au premier appel et `2 3 … 12 1` au second, sans qu'on ait rien
   touché. Or `render()` est rappelé constamment — un pouce, un toast, un
   retour de fiche, une synchro — et `rangeeParCle` (donc « Tout voir »)
   repasse aussi par là. C'était la violation frontale de l'invariant du §3.9 :
   « une fois l'écran affiché, il ne bouge pas sous les doigts ».

   LE CORRECTIF. On sépare LIRE et ÉCRIRE. La lecture se fait sur un instantané
   pris au premier appel de la journée et qui ne bouge plus ; l'écriture
   continue d'alimenter `localStorage` pour demain. Conséquence voulue : un
   titre vu trois jours de suite recule le QUATRIÈME jour, pas au milieu du
   troisième. C'est le prix de la stabilité, et c'est le bon prix.

   Ce n'est pas un cas particulier de l'anti-déjà-vu : la mise au repos des
   pépites passe par le même instantané, pour la même raison. Toute décision
   qui change l'ordre ou le contenu d'un rail se prend ici, une fois.
=========================================================================== */
let memoFige = null;
function memoDuJour(){
  const j = jourVitrine();
  if(memoFige && memoFige.jour === j) return memoFige;
  const m = memoLire();
  const dejaVu = {}, repos = {};
  Object.keys(m.vus).forEach(k => { dejaVu[k] = m.vus[k].n || 0; });
  Object.keys(m.pep).forEach(k => { if((m.pep[k].r || 0) > j) repos[k] = 1; });
  memoFige = { jour:j, dejaVu:dejaVu, repos:repos };
  return memoFige;
}
function memoEcrire(){
  const m = memoLire();
  const cles = Object.keys(m.vus);
  if(cles.length > MEMO_MAX)
    cles.sort((a, b) => (m.vus[a].j || 0) - (m.vus[b].j || 0))
        .slice(0, cles.length - MEMO_MAX)
        .forEach(k => { delete m.vus[k]; });
  /* Le journal des pépites se plafonne aussi, et on jette d'abord ce qui est
     sorti de repos depuis longtemps : c'est l'entrée qui ne dit plus rien. */
  const pcles = Object.keys(m.pep);
  if(pcles.length > MEMO_MAX)
    pcles.sort((a, b) => Math.max(m.pep[a].d || 0, m.pep[a].r || 0)
                       - Math.max(m.pep[b].d || 0, m.pep[b].r || 0))
         .slice(0, pcles.length - MEMO_MAX)
         .forEach(k => { delete m.pep[k]; });
  try{ localStorage.setItem(MEMO_CLE, JSON.stringify(m)); }catch(e){}
}
/* Le numéro de la période courante. `jourVitrine` est déjà un numéro de jour
   calculé sur la date locale : une semaine est un paquet de sept, un mois un
   paquet de trente. Approximation assumée — on cherche une cadence, pas un
   calendrier. */
function periodeCourante(nom){
  return Math.floor(jourVitrine() / (MEMO_PERIODES[nom] || 1));
}
function hachageMemo(s){
  let h = 0;
  for(let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
/* Un mélange REPRODUCTIBLE : même graine, même ordre, du premier rendu de la
   journée au dernier. C'est ce qui distingue « l'ordre change chaque jour » de
   « l'ordre change sous le doigt », et seul le second est un défaut. */
function melangeStable(l, graine){
  return l.map((x, i) => ({ x:x, r: hachageMemo(graine + ':' + x.media + ':' + x.id + ':' + i) }))
    .sort((a, b) => a.r - b.r)
    .map(o => o.x);
}
/* La composition d'une rangée, figée pour la durée de sa période. Un titre
   disparu de la source (ajouté à la bibliothèque, refusé) libère sa place ; ce
   que la source a de neuf s'ajoute en fin de liste plutôt qu'au milieu, pour
   que le début du rail reste celui d'hier. */
/* R8 (relecture du 10/08) — LA CLÉ PORTE LA FAMILLE, et pas seulement le nom
   de la rangée. `m.compo['acclames']` était partagé entre Tout, Films, Séries
   et Animés : la composition figée d'une famille contaminait l'ordre des trois
   autres pour toute la période, et on pouvait voir un rail d'animés ordonné
   par ce qu'on avait vu la veille sur la puce Films. `cleSugg()` est déjà la
   clé du cache de suggestions — c'est exactement le bon grain. */
function compoStable(cle0, liste, periode, melange){
  if(!liste || !liste.length) return [];
  const cle = cle0 + '@' + cleSugg();
  const m = memoLire();
  const p = periodeCourante(periode);
  const e = m.compo[cle];
  let ordre;
  if(e && e.p === p && Array.isArray(e.l)){
    const par = {};
    liste.forEach(x => { par[x.media + ':' + x.id] = x; });
    ordre = e.l.map(k => par[k]).filter(Boolean);
    const deja = {};
    ordre.forEach(x => { deja[x.media + ':' + x.id] = 1; });
    liste.forEach(x => { if(!deja[x.media + ':' + x.id]) ordre.push(x); });
  } else {
    ordre = liste.slice();
    m.compo[cle] = { p:p, l: ordre.map(x => x.media + ':' + x.id) };
    memoEcrire();
  }
  return melange ? melangeStable(ordre, cle + ':' + periodeCourante(melange)) : ordre;
}
/* On note qu'un titre a été MONTRÉ aujourd'hui. Trois jours consécutifs sans
   ouverture et il recule. Écrit au plus une fois par jour et par titre : le
   garde `bouge` évite d'écrire dans `localStorage` à chaque repeint. */
function noterAffichage(l){
  const m = memoLire(), j = jourVitrine();
  let bouge = false;
  (l || []).forEach(x => {
    const k = x.media + ':' + x.id;
    const e = m.vus[k];
    if(!e){ m.vus[k] = { j:j, n:1 }; bouge = true; return; }
    if(e.j === j) return;
    e.n = (e.j === j - 1) ? (e.n || 1) + 1 : 1;
    e.j = j; bouge = true;
  });
  if(bouge) memoEcrire();
}
/* Ouvrir un titre remet son compteur à zéro : la rangée a fait son travail. */
/* Ouvrir un titre remet ses deux compteurs à zéro : la rangée a fait son
   travail. L'instantané du jour est mis à jour LUI AUSSI, et c'est la seule
   exception à B1 — mais elle est légitime : le §3.9 autorise l'écran à répondre
   à une action directe, et ce changement-là ne peut que faire REMONTER un
   titre, jamais le déplacer sous le doigt de quelqu'un qui n'a rien demandé. */
function noterOuverture(media, id){
  const m = memoLire();
  const k = media + ':' + id;
  const f = memoDuJour();
  delete f.dejaVu[k]; delete f.repos[k];
  if(!m.vus[k] && !m.pep[k]) return;
  delete m.vus[k]; delete m.pep[k];
  memoEcrire();
}
function reculerDejaVus(l){
  const fige = memoDuJour().dejaVu;
  const use = x => (fige[x.media + ':' + x.id] || 0) >= DEJAVU_JOURS;
  const devant = l.filter(x => !use(x)), derriere = l.filter(use);
  return derriere.length ? devant.concat(derriere) : l;
}
/* §1 rangée 8 — les pépites au repos sortent de la rangée. Lecture sur
   l'instantané du jour (B1) ; l'écriture est dans `noterPepites`, appelée une
   fois par jour au même moment que `noterAffichage`. */
function filtrerPepites(l){
  const repos = memoDuJour().repos;
  return l.filter(x => !repos[x.media + ':' + x.id]);
}
function noterPepites(l){
  const m = memoLire(), j = jourVitrine();
  let bouge = false;
  (l || []).forEach(x => {
    const k = x.media + ':' + x.id;
    const e = m.pep[k];
    if(!e){ m.pep[k] = { d:j, r:0 }; bouge = true; return; }
    if(e.r > j) return;                             // déjà au repos
    if(!e.d){ e.d = j; bouge = true; return; }      // repos terminé : on repart
    if(j - e.d < PEPITE_PATIENCE) return;
    /* Deux semaines sous les yeux sans une ouverture : au repos pour un mois. */
    e.r = j + PEPITE_REPOS; e.d = 0; bouge = true;
  });
  if(bouge) memoEcrire();
}
/* « À finir en un week-end » remonte en 2ᵉ position du vendredi 17 h au
   dimanche soir (§1 rangée 7). L'horloge est passée en argument pour que le
   test puisse la simuler — sans ça, la règle ne serait vérifiable qu'un jour
   sur sept. */
function weekEndEnAvant(quand){
  const t = quand || new Date();
  const j = t.getDay();                    // 0 dimanche … 5 vendredi, 6 samedi
  if(j === 0 || j === 6) return true;
  return j === 5 && t.getHours() >= 17;
}

async function chargerSuggestions(force){
  const type = (ui.disc && ui.disc.type) || 'tout';
  const c = suggCourantes();
  /* Un calcul déjà en route : on ne le double pas, on note qu'il faudra
     repasser. Sans ça, cocher deux titres coup sur coup perdait le second. */
  if(c.enCours){ c.perime = true; return; }
  if(!force && !c.perime && c.etat === 'ok' && Date.now() - c.quand < SUGG_TTL) return;
  c.enCours = true; c.perime = false;
  /* B2 — la génération de ce calcul-ci. Relue avant l'écriture finale. */
  const seq = c.seq || 0;
  /* Recalcul EN DOUCEUR quand il y a déjà de quoi remplir l'écran : la vitrine
     reste lisible pendant qu'on la refait, au lieu de laisser la place à un
     rond qui tourne. C'est ce qui rend supportable un recalcul déclenché par un
     geste — cocher un film depuis la vitrine ne doit pas la faire disparaître. */
  const douce = c.etat === 'ok';
  if(!douce){
    c.etat = 'attente';
    if(typeof peindreDisc === 'function') peindreDisc();
  }
  try{
    await Promise.all([chargerGenres('tv'), chargerGenres('movie')]);
    /* La feuille de filtres peut s'ouvrir depuis la vitrine, sans qu'aucune
       grille n'ait jamais été chargée : sans cet appel, sa liste de plateformes
       était vide. On ne l'attend pas — elle arrive en arrière-plan. */
    if(typeof chargerPlates === 'function' && typeof discMedia === 'function')
      chargerPlates(discMedia()).catch(()=>{});

    const cadre = cadreSugg(type);
    /* SPEC-04 — L'HUMEUR CHANGE LA NATURE DE L'ÉCRAN, pas seulement son
       contenu : en mode humeur la spec ne décrit que SIX rangées (§2), et les
       rangées personnelles de l'écran au repos n'y figurent pas. On ne les
       demande donc pas. Ce n'est pas une économie de confort : c'est ce qui
       fait qu'appuyer sur une humeur coûte 8 requêtes au lieu de 38, et que
       le geste répond tout de suite. Le repos, lui, garde sa propre case de
       cache intacte — on y revient sans rien recalculer. */
    const hum = humeurActive();
    const vus = {};
    const auj = todayISO();
    const debut = isoIlYA(60);
    const demain = isoDansN(1);
    const jour = jourVitrine();
    const sections = sectionsPourPuce(type);

    /* LOT D — les rangées de cœur partent de ce qui a été AIMÉ, jamais de ce
       qui a seulement été regardé. C'était la cause n°1 du manque de
       pertinence (§1.1) : « vu = aimé » est une équation fausse. */
    const aimes = titresAimesSugg(cadre);
    const esprit = graineEsprit(cadre);
    /* §3.4 rangée 2 — « Ce que tes favoris ont en commun » ne s'ouvre qu'à
       partir de trois 👍 : en dessous, un croisement ne croise rien. */
    const favoris = aimes.length >= FAVORIS_MINI ? aimes.slice(0, FAVORIS_MINI) : [];
    const acteurs = acteursExamines();
    const genreT = genreDuTaux(cadre);
    const dec = decennieVitrine();

    const demandes = [];
    /* POINT 10 — la page 1 part comme avant, en parallèle avec tout le reste :
       elle sera consommée de toute façon, et c'est elle qui dit combien de pages
       TMDB a en réserve. Ce qui change est APRÈS, au dépouillement. */
    if(!hum) sections.forEach(sec=>{
      const r = requeteSection(sec);
      if(!r) return demandes.push(Promise.resolve({ kind:'section', sec:sec, flux:null }));
      demandes.push(sourceDouce(tmdb('/discover/'+r.media, r.p))
        .then(d => ({ kind:'section', sec:sec,
                      flux: fluxSugg(r.media, r.p, (d&&d.results||[]).map(x=>normaliser(x, r.media)),
                                     d && d.total_pages) })));
    });

    /* Les recommandations d'un titre servent DEUX rangées — « Dans l'esprit
       de X » et le croisement des favoris — et le n°1 du podium est presque
       toujours aussi le premier des favoris. On demande donc chaque titre une
       seule fois et on répartit ensuite : sans ce dédoublonnage, la même
       requête partait deux fois à chaque calcul. */
    const recoCles = [];
    if(esprit && !hum) recoCles.push(esprit.media+':'+esprit.id);
    if(!hum) favoris.forEach(t=>{
      const k = t.media+':'+t.id;
      if(recoCles.indexOf(k) < 0) recoCles.push(k);
    });
    recoCles.forEach(k=>{
      const m = k.slice(0, k.indexOf(':')), id = k.slice(k.indexOf(':')+1);
      demandes.push(sourceDouce(tmdb('/'+m+'/'+id+'/recommendations'))
        .then(d => ({ kind:'reco', cle:k,
                      l:(d&&d.results||[]).map(x=>normaliser(x, m)) })));
    });

    if(!hum) acteurs.forEach(a => demandes.push(sourceDouce(tmdb('/person/'+a.id+'/combined_credits'))
      .then(d => ({ kind:'acteur', titre:a.nom, id:a.id,
                    l:((d&&d.cast)||[])
                      .filter(x => x.media_type === 'tv' || x.media_type === 'movie')
                      .sort((x,y)=>(y.popularity||0)-(x.popularity||0))
                      .map(x => normaliser(x, x.media_type)) }))));

    /* §3.4 rangée 4 — le genre au meilleur TAUX, nommé dans le titre. */
    if(genreT && !hum) cadre.medias.forEach(m=>{
      const gid = genreParNom(m, genreT.nom);
      if(gid == null) return;
      const p = Object.assign({ include_adult:'false', page:'1' }, triSuggestions());
      if(cadre.origine === 'anime'){
        p.with_original_language = 'ja';
        const a = genreParNom(m, 'Animation');
        /* Sur les animés, l'animation japonaise est la définition de la puce et
           non une préférence : les deux identifiants partent en ET (virgule). */
        p.with_genres = (a != null && a !== gid) ? [a, gid].join(',') : String(gid);
      } else p.with_genres = String(gid);
      Object.assign(p, filtreMesPlates());
      demandes.push(sourceDouce(tmdb('/discover/'+m, p))
        .then(d => ({ kind:'genre', media:m,
                      flux: fluxSugg(m, p, (d&&d.results||[]).map(x=>normaliser(x, m)),
                                     d && d.total_pages) })));
    });

    /* §3.4 rangée 6 — le cercle. Aucune requête TMDB : la matière est déjà là. */
    if(!hum) demandes.push(titresDuCercle(cadre)
      .then(l => ({ kind:'cercle', l:l }), () => ({ kind:'cercle', l:[] })));

    /* SPEC-04 §1 — LES QUATRE RANGÉES ÉDITORIALES. Elles n'existent qu'au
       repos : en mode humeur, l'écran de la spec n'en porte aucune. */
    if(!hum) RANGEES_EDITO.forEach(def => cadre.medias.forEach(m=>{
      const r = def.requete(m, cadre);
      if(!r) return;
      demandes.push(sourceDouce(tmdb('/discover/'+m, r.p))
        .then(d => ({ kind:def.cle, media:m,
                      flux: fluxSugg(m, r.p, (d&&d.results||[]).map(x=>normaliser(x, m)),
                                     d && d.total_pages) })));
    }));

    /* SPEC-04 §2 — LES TROIS RANGÉES DE L'HUMEUR, et rien d'autre quand une
       humeur est posée. La rangée principale s'élargit via TMDB avant de céder
       (règle des 10) ; les deux autres ont le droit de disparaître, et
       « valeurs sûres » disparaît RÉELLEMENT sur les films de frisson — quatre
       titres mesurés, voir `requeteHumeur`. */
    if(hum) ['principale','sures','courts'].forEach(v => cadre.medias.forEach(m=>{
      const r = requeteHumeur(m, cadre, hum, v);
      if(!r) return;
      demandes.push(sourceDouce(tmdb('/discover/'+m, r.p))
        .then(d => ({ kind:'hum:'+v, media:m,
                      flux: fluxSugg(m, r.p, (d&&d.results||[]).map(x=>normaliser(x, m)),
                                     d && d.total_pages) })));
    }));

    /* §3.4 rangée 7 — les incontournables de la décennie du jour. */
    if(!hum) cadre.medias.forEach(m=>{
      const r = requeteIncont(m, dec);
      demandes.push(sourceDouce(tmdb('/discover/'+m, r.p))
        .then(d => ({ kind:'incont', media:m,
                      flux: fluxSugg(m, r.p, (d&&d.results||[]).map(x=>normaliser(x, m)),
                                     d && d.total_pages) })));
    });

    /* §3.4 rangée 8 — ce qui est lançable ce soir, sur les abonnements déclarés. */
    if(!hum) cadre.medias.forEach(m=>{
      const r = requetePlatesRangee(m);
      if(!r) return;
      demandes.push(sourceDouce(tmdb('/discover/'+m, r.p))
        .then(d => ({ kind:'plates', media:m,
                      flux: fluxSugg(m, r.p, (d&&d.results||[]).map(x=>normaliser(x, m)),
                                     d && d.total_pages) })));
    });
    /* Les nouveautés, sur chaque média du cadre de la puce. */
    cadre.medias.forEach(m=>{
      const champ = m === 'movie' ? 'primary_release_date' : 'first_air_date';
      /* Les nouveautés gardent leur propre ordre : trier « les mieux notées »
         une fenêtre de sorties récentes donnerait une liste sans rapport avec
         la nouveauté, ce que la rangée promet. */
      const p = { include_adult:'false', page:'1', sort_by:'popularity.desc',
                  [champ+'.gte']:debut, [champ+'.lte']:auj };
      if(cadre.origine === 'anime'){
        p.with_original_language = 'ja';
        const a = genreParNom(m,'Animation');
        if(a != null) p.with_genres = String(a);
      }
      Object.assign(p, filtreMesPlates());
      demandes.push(sourceDouce(tmdb('/discover/'+m, p))
        .then(d => ({ kind:'nouv', media:m,
                      flux: fluxSugg(m, p, (d&&d.results||[]).map(x=>normaliser(x, m)),
                                     d && d.total_pages) })));

      /* Ce qui n'est pas encore sorti : à partir de demain, SANS borne haute.
         Pas de plancher de votes ni de tri par note — ces titres n'en ont
         aucun (mesuré le 29/07 : zéro sur 2 005 films à venir). Plusieurs
         pages, parce que le vivier sera reclassé par date juste après : sur
         une seule page, « le plus proche » ne serait le plus proche que parmi
         vingt titres.

         Le filtre « seulement mes plateformes » ne s'applique PAS ici : un
         titre qui n'est pas sorti n'est encore sur aucune plateforme, et TMDB
         rendrait donc une rangée vide. « Bientôt » parle de dates, pas de
         catalogues. Même raison pour les rangées d'acteurs et « Dans l'esprit
         de » : leurs sources TMDB (filmographie, recommandations) n'acceptent
         aucun filtre de plateforme. La vitrine le dit sous les puces. */
      for(let pg = 1; !hum && pg <= SUGG_AVENIR_PAGES; pg++){
        const pa = { include_adult:'false', page:String(pg), sort_by:'popularity.desc',
                     [champ+'.gte']:demain };
        if(cadre.origine === 'anime'){
          pa.with_original_language = 'ja';
          const a = genreParNom(m,'Animation');
          if(a != null) pa.with_genres = String(a);
        }
        demandes.push(sourceDouce(tmdb('/discover/'+m, pa))
          .then(d => ({ kind:'avenir', media:m, l:(d&&d.results||[]).map(x=>normaliser(x, m)) })));
      }
    });

    const rep = await Promise.all(demandes);

    /* L'ORDRE DE DÉPOUILLEMENT SUIT L'ORDRE D'AFFICHAGE — et c'est ce qui a
       changé avec ce lot. Le premier servi garde les titres, les suivants
       héritent du reste (`vus` est partagé). Dépouiller les sections d'abord,
       comme avant, revenait à vider « Dans l'esprit de X » de ses meilleurs
       titres au profit d'une rangée générique affichée cinq crans plus bas.
       Du plus personnel au plus générique, exactement comme le §3.4 range
       l'écran. */
    const parKind = k => rep.filter(r => r && r.kind === k);
    /* Nom local distinct du cache global `recos` d'app-05 : deux choses
       différentes portaient le même nom, et le contrôle anti-collision ne
       peut pas voir un masquage local. Constat A4-2. */
    const recosSection = {};
    parKind('reco').forEach(r=>{ recosSection[r.cle] = r.l || []; });

    /* 2 — Ce que tes favoris ont en commun. Un titre n'entre que s'il est
       proposé par AU MOINS DEUX favoris : c'est le « en commun » du titre, et
       c'est aussi ce qui distingue cette rangée de la précédente. Un seul
       favori suffirait à en faire une deuxième « Dans l'esprit de ».

       ELLE EST DÉPOUILLÉE AVANT LA RANGÉE 1, ET C'EST LA SEULE EXCEPTION À
       L'ORDRE D'AFFICHAGE. Vérifié en le faisant dans l'autre sens : la
       rangée 2 sortait TOUJOURS vide. Ce n'est pas un hasard mais une
       nécessité — un titre du croisement est, par construction, recommandé
       par le favori n°1, donc déjà pris par « Dans l'esprit de » quelques
       lignes plus haut. Le croisement est la ressource rare (il faut deux
       favoris d'accord) ; la rangée 1 pioche dans vingt candidats et ne perd
       rien à passer en second. La règle générale — le premier servi garde les
       titres — n'est pas contredite : elle est ordonnée par la rareté quand
       deux rangées puisent au même endroit. */
    let favorisPret = null;
    if(favoris.length >= FAVORIS_MINI){
      const compte = {};
      favoris.forEach(t=>{
        const vusIci = {};
        (recosSection[t.media+':'+t.id] || []).forEach(x=>{
          if(!x) return;
          const k = x.media+':'+x.id;
          if(vusIci[k]) return; vusIci[k] = 1;    // un favori ne vote qu'une fois
          const e = compte[k] || (compte[k] = { n:0, x:x });
          e.n++;
        });
      });
      const croises = Object.keys(compte).map(k=>compte[k])
        .filter(e => e.n >= FAVORIS_CROISEMENT)
        .sort((a,b)=> b.n - a.n)
        .map(e => e.x);
      const l = tamiser(croises, vus, cadre, true).slice(0, SUGG_MAX);
      if(l.length) favorisPret = { l:l };
    }

    /* 1 — Dans l'esprit de X */
    let espritPret = null;
    if(esprit){
      const l = tamiser(recosSection[esprit.media+':'+esprit.id] || [], vus, cadre, true).slice(0, SUGG_MAX);
      if(l.length) espritPret = { titre:esprit.nom, id:esprit.id, media:esprit.media,
                                  signal:esprit.signal, famille:esprit.famille, l:l };
    }

    /* 3 — Avec [acteur] : une seule rangée, celle du mieux placé. Le classement
       se fait sur la présence dans les titres AIMÉS, comme le §3.6 le demande ;
       à défaut de 👍, sur la présence dans la bibliothèque ; à défaut encore,
       sur l'ordre de déclaration, que l'ordre de `rep` conserve. */
    const cleAime = {};
    aimes.forEach(t=>{ cleAime[t.media+':'+t.id] = 1; });
    let acteurPret = null, meilleur = -1;
    parKind('acteur').forEach(r=>{
      const brut = r.l || [];
      const presence = brut.reduce((n,x)=> n + (x && cleAime[x.media+':'+x.id] ? 1 : 0), 0);
      const secours = brut.reduce((n,x)=> n + (x && dejaChezMoi(x.media, x.id) ? 1 : 0), 0);
      const note = presence * 1000 + secours;
      if(note <= meilleur) return;
      meilleur = note;
      acteurPret = { id:r.id, titre:r.titre, brut:brut };
    });
    if(acteurPret){
      const l = tamiser(acteurPret.brut, vus, cadre, true).slice(0, SUGG_MAX);
      acteurPret = l.length ? { id:acteurPret.id, titre:acteurPret.titre, l:l } : null;
    }

    /* POINT 10 — les rangées de `/discover` sont désormais REMPLIES, une par
       une, dans l'ordre d'affichage. L'ordre compte autant qu'avant : `vus` est
       partagé, la première servie garde les titres, et une rangée qui va
       chercher une page de plus ne prend jamais la place d'une rangée plus
       personnelle affichée au-dessus d'elle. */
    const fluxDe = k => parKind(k).map(r => r.flux).filter(Boolean);

    /* 4 — Des drames pour toi */
    let genrePret = null;
    if(genreT){
      const l = await remplirSugg(fluxDe('genre'), vus, cadre, false, SUGG_CIBLE);
      if(l.length) genrePret = { nom:genreT.nom, titre:titreRangeeGenre(genreT.nom), l:l };
    }

    /* 5 — Des séries / des films / des animés pour toi */
    const sectionsPretes = [];
    for(const r of parKind('section')){
      if(!r.flux) continue;
      const l = await remplirSugg([r.flux], vus, r.sec.cadre, false, SUGG_CIBLE);
      if(l.length) sectionsPretes.push({ cle:r.sec.cle, titre:r.sec.titre, l:l });
    }

    /* 6 — Vu par tes proches */
    let cerclePret = null;
    parKind('cercle').forEach(r=>{
      const l = tamiser(r.l || [], vus, cadre, true).slice(0, SUGG_MAX);
      if(l.length) cerclePret = { l:l };
    });

    /* SPEC-04 — LES TROIS RANGÉES DE L'HUMEUR, dépouillées en premier quand
       une humeur est posée : ce sont elles le sujet de l'écran, et la rangée
       principale ne doit pas se faire vider par les nouveautés servies plus
       bas. Elles s'élargissent comme les autres (`remplirSugg`, cible dix,
       deux pages supplémentaires au plus). */
    let humPret = null;
    if(hum){
      const bloc = {};
      for(const v of ['principale','sures','courts'])
        bloc[v] = await remplirSugg(fluxDe('hum:'+v), vus, cadre, false, SUGG_CIBLE);
      humPret = bloc;
    }

    /* 8 — Nouveautés. Elle passe AVANT les rangées éditoriales : une sortie de
       la semaine a plus de valeur qu'un classique, et l'ordre de dépouillement
       suit l'ordre d'affichage. */
    const nouv = await remplirSugg(fluxDe('nouv'), vus, cadre, false, SUGG_CIBLE);

    /* SPEC-04 — LES QUATRE RANGÉES ÉDITORIALES, dans leur ordre d'affichage.
       Elles se partagent `vus` comme tout le reste : « Acclamés » sert en
       premier, « Classiques » hérite. */
    const edito = {};
    for(const def of RANGEES_EDITO)
      edito[def.cle] = hum ? [] : await remplirSugg(fluxDe(def.cle), vus, cadre, false, cibleEdito());

    /* 7 — Les incontournables de la décennie du jour */
    let incontPret = null;
    {
      const l = await remplirSugg(fluxDe('incont'), vus, cadre, false, cibleEdito());
      if(l.length) incontPret = { cle:dec.cle, titre:dec.titre, l:l };
    }

    /* 8 — Sur Netflix et Max */
    let platesPret = null;
    {
      const l = await remplirSugg(fluxDe('plates'), vus, cadre, false, SUGG_CIBLE);
      if(l.length) platesPret = { titre:titreRangeePlates(), l:l };
    }

    /* SPEC-04 §1 rangée 2, RÉÉCRITE PAR RETOUR-01 POINT 3 — LE TOP 10 DE
       RECOMMANDATIONS. Il vient EN DERNIER dans le dépouillement alors qu'il
       s'affiche EN PREMIER, et c'est exactement le point : il ne puise pas, il
       relit. Les viviers ci-dessous sont ceux que les autres rangées viennent
       de composer ; leur poids dit à quel point la rangée d'origine est
       personnelle. Aucune requête n'est ajoutée, `vus` n'est pas touché.
       En mode humeur il se recalcule sur les genres de l'humeur et retombe sur
       le top de la famille s'il n'atteint pas dix titres, comme le §2 le
       demande depuis le début. */
    const viviersTop = [];
    const vivier = (l, poids)=>{ if(l && l.length) viviersTop.push({ l:l, poids:poids }); };
    if(espritPret)  vivier(espritPret.l, 5);   // recommandé par le podium ou un 👍
    if(favorisPret) vivier(favorisPret.l, 5);  // recommandé par plusieurs 👍
    if(humPret) ['principale','sures','courts'].forEach(v => vivier(humPret[v], 4));
    if(acteurPret)  vivier(acteurPret.l, 3);   // un acteur suivi
    if(genrePret)   vivier(genrePret.l, 3);    // le genre au meilleur taux
    sectionsPretes.forEach(s => vivier(s.l, 2));
    if(cerclePret)  vivier(cerclePret.l, 2);
    if(incontPret)  vivier(incontPret.l, 1);
    if(platesPret)  vivier(platesPret.l, 1);
    vivier(nouv, 1);
    RANGEES_EDITO.forEach(def => vivier(edito[def.cle], 1));
    let top10 = top10Pour(cadre, hum, viviersTop);
    if(hum && top10.length < TOP10_TAILLE) top10 = top10Pour(cadre, null, viviersTop);

    /* « Bientôt » : on ne mélange pas les médias un pour un comme ailleurs —
       c'est la DATE qui range la rangée. Une affiche est exigée : un titre
       annoncé sans visuel n'est qu'une ligne de texte dans un carrousel. */
    /* R7 (relecture du 10/08) — « BIENTÔT » RÉUNIT DEUX SOURCES, comme le §1
       rangée 10 le demande depuis le début : ce qui sort (le vivier TMDB
       ci-dessus) ET ce que la personne attend déjà (`bientotPerso`, app-10 —
       ses films « à voir » et ceux dont la cloche est allumée, avec leur date
       FRANÇAISE, qui n'est pas celle de la fiche d'origine).

       CES TITRES-LÀ SONT DÉJÀ DANS LA BIBLIOTHÈQUE : ils ne passent donc pas
       par `tamiser`, qui les retirerait tous — comme le Top 10, et pour la même
       raison. Ce n'est pas une entorse : « Bientôt » ne répond pas à « que
       découvrir ? » mais à « qu'est-ce qui arrive ? », et la réponse la plus
       utile est précisément celle qu'on attend soi-même. La vignette portera sa
       coche « déjà chez toi », ce qui rend la différence lisible sans un mot.

       ON LIT `bientotPerso`, ON NE LE DÉCLENCHE PAS — et c'est une décision, pas
       une paresse. `filmsBientot()` planifie `chargerBientotPerso`, qui demande
       la date française PUIS les plateformes de CHAQUE film suivi : une à deux
       requêtes par film. Sur une liste « à voir » de cinquante titres, c'est
       cinquante à cent requêtes ajoutées à l'ouverture de Découvrir — pour une
       demi-rangée. Le dépôt a déjà retiré un sondage de dix-neuf requêtes pour
       exactement ce motif (`sonderPlates`), et le §6 demande de consigner le
       budget, pas de le faire exploser en silence.
       On se sert donc de ce qui est DÉJÀ chargé : « À suivre » le remplit, et
       Découvrir en profite sans rien payer. Tant que la personne n'a pas ouvert
       « À suivre », « Bientôt » est ce qu'elle était avant ce lot — la moitié
       TMDB, qui suffit. À signaler à Adrien : c'est la seule moitié de R7 que
       je livre, et c'est délibéré. */
    const persoAvenir = [];
    /* Ce bloc ne parle que de FILMS : sur les puces Séries et Animés, il n'a
       rien à dire et ne doit pas s'inviter. */
    if(cadre.medias.indexOf('movie') >= 0) try{
      const dedans = {};
      const dejaCharges = (typeof bientotPerso === 'object' && bientotPerso &&
                           Array.isArray(bientotPerso.films)) ? bientotPerso.films : [];
      dejaCharges.forEach(f=>{
        const m = db.movies[f.id];
        /* Le cache d'app-10 peut dater d'avant un « vu » : on revérifie ici
           plutôt que de faire confiance à sa clé. Un film déjà vu n'arrive
           plus, il est arrivé. */
        if(!m || m.seen || !m.poster || !f.dfr || dedans[f.id]) return;
        dedans[f.id] = 1;
        persoAvenir.push({ id:Number(f.id), media:'movie', nom:f.titre || m.title,
                           affiche:m.poster, bandeau:m.backdrop || null, date:f.dfr,
                           note:m.note || null, votes:0, genre_ids:[], langue:null });
      });
    }catch(e){ /* une source muette vaut mieux qu'une rangée en panne */ }

    const decouvertes = tamiser([].concat(...parKind('avenir').map(r => r.l || [])),
                                vus, cadre, false)
      .filter(x => x.affiche && x.date);
    /* Les deux sources fondues puis rangées par DATE — c'est la règle de cette
       rangée, et elle vaut pour les deux moitiés : mélanger deux blocs
       chronologiques sans les refondre ferait sauter la chronologie au milieu. */
    const dejaLa = {};
    persoAvenir.forEach(x => { dejaLa[x.media + ':' + x.id] = 1; });
    const avenir = trierParDate(
      persoAvenir.concat(decouvertes.filter(x => !dejaLa[x.media + ':' + x.id]))
    ).slice(0, SUGG_AVENIR_MAX);

    /* §3.3 — LA PROPOSITION DU JOUR. Un seul titre, plein cadre, avec sa raison
       écrite. Elle remplace le carrousel de vedettes, qui ne disait rien de la
       personne : une seule proposition justifiée en dit plus que dix
       génériques.

       On garde une RÉSERVE et pas un titre unique, parce que « Pas pour moi »
       doit remplacer la carte immédiatement (§3.8). La réserve part de la
       source la plus légitime disponible — la rangée de cœur si elle existe,
       les incontournables sinon, ce qui est exactement l'échelle du §2.4 — et
       elle est décalée d'un cran par jour : la proposition change demain sans
       jamais bouger dans la journée (§3.9). */
    /* SPEC-04 §2 — LE HERO D'HUMEUR : le meilleur candidat de la recette, non
       vu, déjà tamisé par le profil (`remplirSugg` a fait les deux). La réserve
       reste celle du §3.8 — « Pas pour moi » doit remplacer la carte tout de
       suite, y compris en mode humeur. */
    const source = hum ? ((humPret && humPret.principale) || [])
                       : (espritPret ? espritPret.l : (incontPret ? incontPret.l : []));
    const raison = hum ? ((humeurDef(hum) || {}).raison || '')
                       : raisonDuJour(espritPret ? esprit : null);
    const propositions = [];
    for(let i = 0; i < Math.min(PROPOSITIONS_RESERVE, source.length); i++)
      propositions.push(Object.assign({ pourquoi:raison }, source[(jour + i) % source.length]));

    /* B2 — L'ÉCRITURE FINALE EST SOUS JETON. Si les goûts ont été remis à plat
       pendant que ce calcul tournait (`oublierSuggestions` a incrémenté `seq`),
       cette fournée décrit un profil qui n'existe plus : on ne la peint pas.
       `c.perime` est déjà vrai, la relance est faite quelques lignes plus bas. */
    if((c.seq || 0) === seq){
      Object.assign(c, { etat:'ok', quand:Date.now(),
        propositions:propositions,
        esprit:espritPret, favoris:favorisPret, acteur:acteurPret, genre:genrePret,
        sections:sectionsPretes, cercle:cerclePret, incont:incontPret, plates:platesPret,
        nouveautes:nouv.slice(0, SUGG_MAX),
        /* SPEC-04 — les cinq neuves. `humeur` vaut `null` au repos, ce qui est
           lu par `rangeesSuggerees` comme « compose l'écran d'origine ». */
        top10:top10, humeur:humPret,
        acclames:edito.acclames || [], weekend:edito.weekend || [],
        pepites:edito.pepites || [], classiques:edito.classiques || [],
        /* Gardé en entier, pas coupé à SUGG_MAX : c'est cette liste-là que la
           grille « Tout voir » déroule, et elle est déjà dans l'ordre. */
        avenir:avenir,
        base:sections.map(s=>s.cle), genresUtilises:[] });
    }
  }catch(e){
    /* En douceur, un échec réseau ne doit pas effacer une vitrine qui marchait :
       on garde l'ancienne à l'écran et on retentera au prochain changement. */
    if(!douce) c.etat = 'erreur';
  }
  c.enCours = false;
  suggCourantes();
  /* La bibliothèque a bougé pendant le calcul : on repasse. */
  if(c.perime){ chargerSuggestions(); return; }
  /* La PUCE compte autant que l'écran : toucher « Films » pendant que la
     vitrine de « Tout » se calcule faisait repeindre l'écran avec la fournée
     qu'on venait de quitter. Constat A3-4. */
  if(view === 'discover' && type === ((ui.disc && ui.disc.type) || 'tout') &&
     typeof peindreDisc === 'function') peindreDisc();
}

/* SPEC-09 LOT 0 (29/08/2026) — LES RANGÉES ACTUELLES D'UNE PUCE, POUR LE BANC.

   Le banc d'essai (app-14) montre côte à côte ce que l'IA propose et CE QUE
   DÉCOUVRIR AFFICHE AUJOURD'HUI. La seconde moitié ne se recalcule pas : c'est
   exactement le moteur de la vitrine, appelé sur la puce demandée.

   POURQUOI CETTE FONCTION VIT ICI ET PAS DANS APP-14. Elle écrit `ui.disc.type`
   le temps du calcul, et `ui` n'est pas ouvert à app-14 (voir `ETAT_PARTAGE`,
   `tests/lance-tests.js`). Ce n'est pas une formalité : la puce est l'état de
   l'écran Découvrir, et c'est le fichier qui possède cet écran qui doit être le
   seul à la poser.

   ELLE NE CHANGE RIEN À DÉCOUVRIR : la puce est remise dans l'état exact où on
   l'a trouvée, `finally` compris, et le cache est indexé PAR PUCE — ce que ce
   calcul remplit est ce que Découvrir aurait calculé de toute façon. Les
   repeints sont gardés par `view === 'discover'` chez leurs appelants ; depuis
   le banc, ils ne font rien. */
async function rangeesActuellesDe(puce){
  const avant = (ui.disc && ui.disc.type) || 'tout';
  if(!ui.disc) return [];
  ui.disc.type = puce;
  try{
    await chargerSuggestions();
    return rangeesSuggerees().map(r => ({ cle:r.cle, titre:r.titre, l:(r.l || []).slice(0, 10) }));
  }catch(e){ return []; }
  finally{
    ui.disc.type = avant;
    suggCourantes();
  }
}

/* Les rangées de la vitrine, dans l'ordre où elles s'affichent. L'ordre des
   sections est fixe — choix d'Adrien : « toujours le même ordre », pour savoir
   où regarder sans réfléchir. */
/* Chaque rangée porte une clé stable : c'est elle qui permet à l'écran
   « Tout voir » de retrouver sa liste au retour d'une fiche, sans qu'on ait à
   recopier les titres dans les paramètres de navigation. Les acteurs sont
   désignés par leur nom faute d'identifiant conservé à ce stade — deux acteurs
   homonymes dans la même vitrine se partageraient la rangée, ce qui reste
   préférable à une clé qui change à chaque calcul. */
/* LE CATALOGUE DU §3.4, DANS SON ORDRE FIXE. On sait où regarder sans
   réfléchir, et l'ordre raconte quelque chose : du plus personnel au plus
   générique.

     1  Dans l'esprit de X               ≥ 1 titre 👍
     2  Ce que tes favoris ont en commun ≥ 3 titres 👍
     3  Avec [acteur]                    ≥ 1 acteur déclaré
     4  Des drames pour toi              ≥ 1 genre au-dessus du plancher
     5  Des séries / films / animés      idem
     6  Vu par tes proches               ≥ 1 proche
     7  Les incontournables des années X toujours
     8  Sur Netflix et Max               ≥ 1 plateforme déclarée
     9  Sorties récentes                 toujours
    10  Bientôt                          si non vide

   Ces conditions ne sont pas relues ici : elles ont déjà décidé, au calcul, si
   la case était remplie ou laissée à `null`. UNE CASE VIDE NE PRODUIT AUCUNE
   RANGÉE — c'est la règle « pas de plafond fixe » du §3.4 : c'est la condition
   qui règle la longueur de l'écran, pas un quota.

   Le titre de la proposition du jour est retiré de sa rangée d'origine : le
   voir en grand puis le revoir six vignettes plus bas donnerait l'impression
   que l'app se répète. */
function rangeesSuggerees(){
  suggCourantes();
  const out = [];
  const jour = propositionDuJour();
  /* DEUX RETRAITS À CHAQUE RENDU, et ils se font ici plutôt qu'au calcul :
     ils doivent se voir TOUT DE SUITE (§3.9), et refaire une vingtaine de
     requêtes à chaque « Pas pour moi » serait le prix d'un simple geste.

       · le titre montré en grand, qui n'a pas à revenir six vignettes plus
         bas — l'app aurait l'air de se répéter ;
       · ce qui a été écarté, dans TOUTES les rangées et pas seulement dans
         celle où le refus a eu lieu. `tamiser` s'en chargera au prochain
         calcul ; d'ici là, les listes en mémoire le contiennent encore. */
  const propre = l => l.filter(x=>{
    if(jour && x.media === jour.media && String(x.id) === String(jour.id)) return false;
    if(typeof estRefuseSugg === 'function' && estRefuseSugg(x.media, x.id)) return false;
    return true;
  });
  /* SPEC-04 — `brut` d'abord, `out` ensuite : la règle des 10 se prononce sur
     la liste ENTIÈRE, une fois toutes les rangées composées. Une rangée écartée
     n'est pas perdue, ses titres partent dans « Aussi pour toi ». */
  const brut = [];
  const poser = (cle, titre, l, opts)=>{
    if(!l || !l.length) return;
    let liste = (typeof classerParMalus === 'function') ? classerParMalus(propre(l)) : propre(l);
    /* Anti-déjà-vu : trois jours d'affilée sous les yeux sans être ouvert, et
       le titre passe derrière. Il ne sort pas de la rangée — il recule. */
    liste = reculerDejaVus(liste);
    /* SPEC-09 LOT 1 (01/09/2026) — L'ORDRE DE L'IA, S'IL Y EN A UN.
       DERNIER, et c'est réfléchi : les deux étapes ci-dessus disent ce que MOI
       je sais de cette personne (ce qu'elle a refusé, ce qu'elle a déjà vu
       passer), et ce sont des faits ; l'IA, elle, donne un avis. Un avis se
       pose au-dessus des faits, jamais dessous.
       Lecture SYNCHRONE d'un résultat calculé la veille : aucun appel réseau
       ici, donc aucun risque de faire bouger l'écran sous le doigt. `avenir`
       n'est jamais dans ce chemin — voir le pavé d'`ordreIARangee` (app-14) :
       c'est un calendrier, l'ordre EST l'information. */
    if(typeof ordreIARangee === 'function') liste = ordreIARangee(cle, liste);
    if(liste.length) brut.push(Object.assign({ cle:cle, titre:titre, l:liste }, opts || {}));
  };

  const s = suggestions;
  const hum = humeurActive();
  const hdef = hum ? humeurDef(hum) : null;
  /* RETOUR-01 POINT 3 — le Top 10 passe DÉSORMAIS par `propre` : ce sont des
     propositions, et les deux retraits du rendu les concernent comme les
     autres (le titre montré en grand ne se répète pas six vignettes plus bas,
     un titre écarté disparaît partout). Il ne passe toujours ni par
     `classerParMalus` ni par `reculerDejaVus` : c'est un CLASSEMENT, et
     reculer son n°3 le viderait de son sens. Il ne verse rien dans « Aussi
     pour toi » non plus (`sansRepli`) — ses titres sont déjà dans les rangées
     dont il les a repêchés, les remettre une troisième fois serait absurde. */
  const poserTop = ()=>{
    /* CORRECTION DE RELECTURE (11/08/2026) — « PLUS JAMAIS » VAUT AUSSI PENDANT
       LA FENÊTRE DE RECALCUL. `propre` teste le hero et les titres écartés,
       mais pas `dejaChezMoi` — et `suggCourantes()` rend son entrée de cache
       même périmée. Scénario reproduit en relecture : ouvrir un titre depuis le
       Top 10, le marquer vu, revenir sur Découvrir → il y était encore quelques
       secondes. Le reste de l'écran vit avec cette péremption asynchrone depuis
       toujours ; ici le critère d'acceptation dit « plus JAMAIS », et une
       rangée qui promet des titres non vus doit tenir sa promesse à la seconde
       près. La garde est posée ICI et pas dans `propre` : « Bientôt » montre
       délibérément des titres de la bibliothèque (R7), la mettre en commun la
       viderait. */
    const frais = (s.top10 || []).filter(x =>
      !(typeof dejaChezMoi === 'function' && dejaChezMoi(x.media, x.id)));
    const l = propre(frais).slice(0, TOP10_TAILLE);
    if(l.length) brut.push({ cle:'top10', titre:'Top 10 pour toi', l:l,
                             top:true, sansRepli:true });
  };

  if(hum && s.humeur){
    /* L'ORDRE DE LA MAQUETTE (§2), et rien de plus : hero d'humeur, rangée
       principale, valeurs sûres, format court, Top 10, nouveautés. */
    poser('hum',       hdef ? hdef.principale : 'Pour ce soir', s.humeur.principale);
    poser('humsures',  hdef ? hdef.sures : 'Valeurs sûres',     s.humeur.sures);
    poser('humcourts', 'En une soirée ou un week-end',          s.humeur.courts);
    poserTop();
    poser('nouv', 'Nouveautés', s.nouveautes);
  } else {
    /* L'ORDRE AU REPOS. Du plus personnel au plus générique, comme le §3.4 le
       demandait déjà, avec les cinq rangées de SPEC-04 insérées à leur place.
       « Dans l'esprit de X » devient « Parce que tu as aimé X » (§1 rangée 3)
       et « Sorties récentes » devient « Nouveautés » (§1 rangée 5) : les deux
       rangées existent toujours, seul leur libellé suit la spec. */
    poserTop();
    if(s.esprit)  poser('esprit',  'Parce que tu as aimé ' + s.esprit.titre, s.esprit.l);
    if(s.favoris) poser('favoris', 'Ce que tes favoris ont en commun', s.favoris.l);
    if(s.acteur)  poser('acteur:'+s.acteur.id, 'Avec ' + s.acteur.titre, s.acteur.l);
    if(s.genre)   poser('genre',   s.genre.titre, s.genre.l);
    (s.sections || []).forEach(x => poser(x.cle, x.titre, x.l));
    if(s.cercle)  poser('cercle',  'Vu par tes proches', s.cercle.l);
    poser('nouv',  'Nouveautés', s.nouveautes);
    /* Les quatre éditoriales, chacune à sa cadence : le contenu ne change qu'à
       la fin de sa période, l'ordre se remélange plus souvent. */
    RANGEES_EDITO.forEach(def =>
      poser(def.cle, def.titre,
            compoStable(def.cle,
              /* §1 rangée 8 — les pépites au repos sortent avant tout le reste :
                 les filtrer APRÈS la composition figée les remplacerait par des
                 trous, alors qu'il faut qu'elles cèdent leur place. */
              def.cle === 'pepites' ? filtrerPepites(s.pepites || []) : (s[def.cle] || []),
              def.periode, def.melange)));
    if(s.incont)  poser('incont', s.incont.titre, s.incont.l);
    if(s.plates)  poser('plates', s.plates.titre, s.plates.l);
    /* « Bientôt » vient après les nouveautés : on lit le présent avant
       l'avenir. Elle ne verse pas ses restes dans « Aussi pour toi » — un
       titre pas encore sorti n'est pas une proposition pour ce soir. */
    /* R2 (relecture du 10/08) — « BIENTÔT » A SON PROPRE PLANCHER, ET C'EST
       LA MAQUETTE QUI LE DIT. Elle code `rangee("Bientôt", …, 3)`, et l'en-tête
       de la spec dit que la maquette FAIT FOI. Le texte du §0.5 (« dix ou
       rien ») et la maquette se contredisent donc sur cette rangée-là, et la
       maquette a raison sur le fond : une rangée de dates n'est pas une rangée
       de découvertes. Trois sorties annoncées, c'est trois informations vraies
       et datées ; les cacher parce qu'il n'y en a pas dix reviendrait à taire
       une sortie que la personne attend. `sansRepli` reste : un titre pas
       encore sorti n'a rien à faire dans « Aussi pour toi ». */
    poser('avenir', 'Bientôt', s.avenir, { sansRepli:true, mini:AVENIR_MINI });
  }

  /* ===== SPEC-09 LOT 1 (2/2) — L'IA PREND LA PLACE DES RANGÉES PERSONNELLES ==
     Décision d'Adrien du 31/08 : « L'IA compose une partie des rangées, les
     autres restent locales (Bientôt, Nouveautés, Vu par tes proches). »

     LA SUBSTITUTION SE FAIT ICI, SUR `brut`, ET AVANT LA RÈGLE DES 10 : les
     rangées de l'IA doivent passer la même sentence que les autres, sinon on
     afficherait une rangée maigre parce qu'elle vient de l'IA — exactement ce
     que le §2.4 interdit. Ce que l'IA ne remplit pas retombe dans « Aussi pour
     toi » avec le reste, donc AUCUN titre local n'est perdu : c'est ça, la
     « complétion par le moteur local » de la spec, et elle est déjà écrite.

     LES RANGÉES DE L'IA PRENNENT LA PLACE DE LA PREMIÈRE personnelle, et les
     locales gardent leur ordre relatif derrière. Les mettre en tête aurait
     poussé « Bientôt » et « Vu par tes proches » hors de l'écran ; les mettre à
     la fin aurait fait payer une requête IA pour des rangées que personne ne
     fait défiler jusque-là.

     DÉGRADÉ (§4) : `compoIARangees` rend `null` dès que l'IA est coupée, en
     panne, hors quota, ou qu'aucune composition du jour n'existe. `brut` reste
     alors ce qu'il était, c'est-à-dire l'écran d'aujourd'hui à l'identique.
     Cette ligne EST le dégradé, il n'y en a pas d'autre à écrire. */
  const compoIA = (!hum && typeof compoIARangees === 'function'
                        && typeof estRangeeComposeeIA === 'function')
    ? compoIARangees((ui.disc && ui.disc.type) || 'tout') : null;
  if(compoIA && compoIA.length){
    const i0 = brut.findIndex(r => estRangeeComposeeIA(r.cle));
    const locales = brut.filter(r => !estRangeeComposeeIA(r.cle));
    /* Les titres que l'IA propose déjà ne doivent pas réapparaître dans une
       rangée locale : c'est la règle du tamis partagé, appliquée entre les deux
       moitiés de l'écran. */
    const dejaIA = {};
    compoIA.forEach(r => r.l.forEach(x => { dejaIA[x.media + ':' + x.id] = 1; }));
    locales.forEach(r => { r.l = r.l.filter(x => !dejaIA[x.media + ':' + x.id]); });
    const coupe = i0 < 0 ? 0 : locales.findIndex(r => brut.indexOf(r) > i0);
    const avant = coupe < 0 ? locales : locales.slice(0, coupe);
    const apres = coupe < 0 ? [] : locales.slice(coupe);
    brut.length = 0;
    brut.push.apply(brut, avant.concat(compoIA, apres));
  }

  /* ===== LA RÈGLE DES 10 (§0.5) =====
     Dix affiches ou la rangée n'existe pas. L'élargissement TMDB a déjà eu
     lieu au calcul (`remplirSugg`, cible dix, deux pages supplémentaires au
     plus) : ici on ne fait que prononcer la sentence, et récupérer ce qui
     tombe. */
  const orphelins = [], montres = {};
  brut.forEach(r=>{
    if(r.l.length < (r.mini || RANGEE_MINI)){
      if(!r.sansRepli) orphelins.push.apply(orphelins, r.l);
      return;
    }
    r.l.forEach(x=>{ montres[x.media + ':' + x.id] = 1; });
    out.push(r);
  });

  /* « Aussi pour toi » — les orphelins, dédupliqués de ce qui est déjà à
     l'écran, et soumis à la même règle des 10. Elle ferme l'écran. */
  const dedup = {}, repli = [];
  orphelins.forEach(x=>{
    const k = x.media + ':' + x.id;
    if(montres[k] || dedup[k]) return;
    dedup[k] = 1; repli.push(x);
  });
  if(repli.length >= RANGEE_MINI)
    out.push({ cle:'reste', titre:'Aussi pour toi', l:repli, fige:true });

  /* Du vendredi 17 h au dimanche, « À finir en un week-end » remonte en 2ᵉ
     position (§1 rangée 7). Elle ne dépasse jamais la première rangée : le
     Top 10 est ce qui appartient le plus à la personne. */
  if(!hum && weekEndEnAvant()){
    const i = out.findIndex(r => r.cle === 'weekend');
    if(i > 1) out.splice(1, 0, out.splice(i, 1)[0]);
  }

  /* Ce qui est réellement passé sous les yeux aujourd'hui — dix par rangée,
     c'est ce que le rail montre. Écrit au plus une fois par jour et par titre. */
  noterAffichage([].concat.apply([],
    out.filter(r => !r.top).map(r => r.l.slice(0, RANGEE_APERCU))));
  /* Les pépites tiennent leur propre compte : deux semaines d'affichage sans
     ouverture, et elles partent un mois. Écrit ici, LU sur l'instantané du
     jour — c'est la séparation que B1 impose. */
  const pep = out.find(r => r.cle === 'pepites');
  if(pep) noterPepites(pep.l.slice(0, RANGEE_APERCU));
  return out;
}

/* La proposition du jour effectivement à l'écran : le premier candidat de la
   réserve qui n'a pas été écarté. « Pas pour moi » consomme le suivant, et
   l'effet est visible tout de suite (§3.8). */
function propositionDuJour(){
  suggCourantes();
  const l = suggestions.propositions || [];
  for(let i = 0; i < l.length; i++){
    const x = l[i];
    if(typeof estRefuseSugg === 'function' && estRefuseSugg(x.media, x.id)) continue;
    if(dejaChezMoi(x.media, x.id)) continue;
    return x;
  }
  return null;
}

/* ---------------------------------------------------------------------------
   Aller chercher la SUITE d'une rangée

   Adrien, en voyant la première version : « à quoi sert le voir plus si on voit
   la même liste que le carrousel ? ». Il avait raison — chaque rangée ne
   demandait qu'UNE page à TMDB (vingt titres au plus), et le rail les montrait
   déjà tous. Déplier ne changeait que la mise en page.

   Maintenant la rangée est un aperçu (dix titres) et la grille va chercher la
   suite, page après page. Cette fonction rend une page supplémentaire, déjà
   normalisée et tamisée contre `vus` — la même règle que la vitrine, sinon on
   reproposerait des titres qu'on a déjà écartés dix lignes plus haut.
--------------------------------------------------------------------------- */
async function chargerPageRangee(cle, page, vus){
  const type = (ui.disc && ui.disc.type) || 'tout';
  const cadre = cadreSugg(type);

  /* Un acteur : la filmographie arrive d'un bloc, il n'y a pas de page 2.
     La vitrine n'en garde que vingt titres ; ici on les prend tous. */
  if(cle.indexOf('acteur:') === 0){
    if(page > 1) return { titres:[], pages:1 };
    const d = await tmdb('/person/'+cle.slice(7)+'/combined_credits');
    const l = ((d&&d.cast)||[])
      .filter(x => x.media_type === 'tv' || x.media_type === 'movie')
      .sort((x,y)=>(y.popularity||0)-(x.popularity||0))
      .map(x => normaliser(x, x.media_type));
    return { titres: tamiser(l, vus, cadre, true), pages:1 };
  }

  if(cle === 'esprit'){
    const e = suggCourantes().esprit;
    if(!e || !e.id) return { titres:[], pages:1 };
    const d = await tmdb('/'+e.media+'/'+e.id+'/recommendations', { page:String(page) });
    const l = ((d&&d.results)||[]).map(x=>normaliser(x, e.media));
    return { titres: tamiser(l, vus, cadre, true), pages:(d&&d.total_pages)||1 };
  }

  /* LOT D — TROIS RANGÉES QUI NE VONT RIEN RECHERCHER, et il faut dire
     pourquoi plutôt que de laisser croire à un oubli :

       · « Ce que tes favoris ont en commun » est un CROISEMENT. Sa page 2
         n'existe pas : il faudrait redemander les trois filmographies pour
         recroiser, et le croisement d'une page 2 avec une page 2 ne donne
         presque jamais rien. On sert le croisement déjà calculé.
       · « Vu par tes proches » est bâti sur des bibliothèques finies, déjà
         lues en entier. Il n'y a pas de suite à aller chercher.
       · « Bientôt » a été bâti d'un bloc et rangé par date : redemander une
         page ramènerait des titres moins attendus dont les dates repartiraient
         en arrière, et la chronologie sauterait au milieu de la grille. */
  if(cle === 'favoris' || cle === 'cercle'){
    if(page > 1) return { titres:[], pages:1 };
    const bloc = suggCourantes()[cle === 'favoris' ? 'favoris' : 'cercle'];
    const tout = (bloc && bloc.l) || [];
    return { titres: tout.filter(x => !vus[x.media+':'+x.id]), pages:1 };
  }

  /* SPEC-04 — DEUX RANGÉES SANS SUITE. Le Top 10 est borné à dix par
     définition, et « Aussi pour toi » est déjà le fond du panier : tout ce qui
     restait y est. La grille dépliée sert donc ce qui est en mémoire. */
  /* SPEC-09 lot 1 — UNE RANGÉE COMPOSÉE PAR L'IA N'A PAS DE PAGE 2, et pour
     une raison de fond : elle n'est pas une requête TMDB qu'on pourrait
     repaginer, c'est une LISTE DE NOMS que le modèle a proposée et que TMDB a
     confirmée un par un. Demander « la suite » n'aurait aucun sens — il n'y a
     pas de suite, il y a une autre composition. On sert donc ce qui est en
     mémoire, exactement comme le Top 10 et « Aussi pour toi ». */
  if(cle === 'top10' || cle === 'reste' || String(cle).indexOf('ia:') === 0){
    if(page > 1) return { titres:[], pages:1 };
    const r = (typeof rangeeParCle === 'function') ? rangeeParCle(cle) : null;
    const tout = (r && r.l) || [];
    return { titres: tout.filter(x => !vus[x.media+':'+x.id]), pages:1 };
  }

  /* SPEC-04 — LES QUATRE RANGÉES ÉDITORIALES ET LES TROIS RANGÉES D'HUMEUR.
     Exactement la requête qui a bâti la rangée, page suivante. Une seule
     source pour le rail et pour la grille : sinon « Tout voir » montre autre
     chose que ce qu'on vient de quitter, ce qui était le reproche d'Adrien sur
     la toute première version de la tuile. */
  const edito = editoParCle(cle);
  const varHum = { hum:'principale', humsures:'sures', humcourts:'courts' }[cle];
  if(edito || varHum){
    const humc = humeurActive();
    if(varHum && !humc) return { titres:[], pages:1 };
    const paquets = [], totaux = [];
    for(const m of cadre.medias){
      const r = edito ? edito.requete(m, cadre) : requeteHumeur(m, cadre, humc, varHum);
      if(!r) continue;
      r.p.page = String(page);
      const d = await sourceDouce(tmdb('/discover/'+m, r.p));
      totaux.push((d&&d.total_pages)||1);
      paquets.push(tamiser(((d&&d.results)||[]).map(x=>normaliser(x, m)), vus, cadre, false));
    }
    if(!paquets.length) return { titres:[], pages:1 };
    return { titres: entrelacerSugg(paquets), pages: Math.max.apply(null, totaux) };
  }

  /* Le genre du jour, les incontournables et les plateformes : exactement la
     requête qui a bâti la rangée, page suivante. Les médias du cadre sont
     enchaînés et entrelacés, comme pour les nouveautés — sinon on lirait vingt
     séries avant le premier film. */
  if(cle === 'genre' || cle === 'incont' || cle === 'plates'){
    const c = suggCourantes();
    const paquets = [], totaux = [];
    for(const m of cadre.medias){
      let p = null;
      if(cle === 'genre'){
        const gid = c.genre ? genreParNom(m, c.genre.nom) : null;
        if(gid == null) continue;
        p = Object.assign({ include_adult:'false' }, triSuggestions());
        if(cadre.origine === 'anime'){
          p.with_original_language = 'ja';
          const a = genreParNom(m, 'Animation');
          p.with_genres = (a != null && a !== gid) ? [a, gid].join(',') : String(gid);
        } else p.with_genres = String(gid);
        Object.assign(p, filtreMesPlates());
      } else if(cle === 'incont'){
        const dec = DECENNIES_INCONT.find(x => x.cle === (c.incont && c.incont.cle)) || decennieVitrine();
        p = requeteIncont(m, dec).p;
      } else {
        const r = requetePlatesRangee(m);
        if(!r) continue;
        p = r.p;
      }
      p.page = String(page);
      const d = await sourceDouce(tmdb('/discover/'+m, p));
      totaux.push((d&&d.total_pages)||1);
      paquets.push(tamiser(((d&&d.results)||[]).map(x=>normaliser(x, m)), vus, cadre, false));
    }
    if(!paquets.length) return { titres:[], pages:1 };
    return { titres: entrelacerSugg(paquets), pages: Math.max.apply(null, totaux) };
  }

  /* « Bientôt » ne va rien rechercher : le vivier a été bâti d'un bloc et
     rangé par date à la construction de la vitrine. La grille en sert la
     suite. Redemander une page à TMDB ramènerait des titres moins attendus,
     dont les dates repartiraient en arrière au milieu de la grille — la
     chronologie qu'Adrien a demandée sauterait sous les yeux. */
  if(cle === 'avenir'){
    if(page > 1) return { titres:[], pages:1 };
    const tout = suggCourantes().avenir || [];
    return { titres: tout.filter(x => !vus[x.media+':'+x.id]), pages:1 };
  }

  /* Les nouveautés interrogent chaque média du cadre et s'entrelacent, comme
     dans la vitrine — sinon on lirait vingt séries avant le premier film. */
  if(cle === 'nouv'){
    const auj = todayISO(), debut = isoIlYA(60);
    const paquets = [], totaux = [];
    for(const m of cadre.medias){
      const champ = m === 'movie' ? 'primary_release_date' : 'first_air_date';
      const p = { include_adult:'false', page:String(page), sort_by:'popularity.desc',
                  [champ+'.gte']:debut, [champ+'.lte']:auj };
      if(cadre.origine === 'anime'){
        p.with_original_language = 'ja';
        const a = genreParNom(m,'Animation');
        if(a != null) p.with_genres = String(a);
      }
      Object.assign(p, filtreMesPlates());
      const d = await sourceDouce(tmdb('/discover/'+m, p));
      totaux.push((d&&d.total_pages)||1);
      paquets.push(tamiser(((d&&d.results)||[]).map(x=>normaliser(x,m)), vus, cadre, false));
    }
    return { titres: entrelacerSugg(paquets), pages: Math.max.apply(null, totaux) };
  }

  /* Une section : exactement la requête qui a bâti la rangée, page suivante. */
  const sec = sectionsPourPuce(type).find(s=>s.cle===cle) || SECTIONS_TOUT.find(s=>s.cle===cle);
  if(!sec) return { titres:[], pages:1 };
  const r = requeteSection(sec);
  if(!r) return { titres:[], pages:1 };
  r.p.page = String(page);
  const d = await tmdb('/discover/'+r.media, r.p);
  const l = ((d&&d.results)||[]).map(x=>normaliser(x, r.media));
  return { titres: tamiser(l, vus, sec.cadre, false), pages:(d&&d.total_pages)||1 };
}

/* La rangée désignée par une clé, ou `null` si elle n'existe plus — cas réel :
   les suggestions ont été recalculées (24 h de cache écoulées, ou changement de
   puce) pendant qu'on était sur une fiche. L'écran doit alors le dire, pas
   afficher une grille vide. */
function rangeeParCle(cle){
  return rangeesSuggerees().find(r => r.cle === cle) || null;
}

/* ---------------------------------------------------------------------------
   « Ce que l'app croit savoir »

   Le reproche d'Adrien, mot pour mot : « je ne sais pas ce que l'app croit
   savoir ». Tant que le raisonnement reste caché, une suggestion ratée passe
   pour de l'arbitraire — alors qu'elle est presque toujours la conséquence
   visible d'une déduction discutable. On l'affiche donc là où les suggestions
   sont, pas seulement dans un écran de réglages.
--------------------------------------------------------------------------- */

/* Les deux phrases qui expliquent le profil courant. Rendues séparément pour
   que la vitrine en montre une version courte et l'écran des goûts la version
   complète, sans écrire le raisonnement à deux endroits. */
const LIB_FAMILLE = { serie:'séries', film:'films', anime:'animés' };
function explicationProfil(court){
  const g = db.gouts || {};
  /* POINT 11 — « tu as choisi ces genres toi-même » ne se lit plus sur
     l'ancienne clé unique mais sur les trois listes réunies. */
  const manuels = genresDeclaresFondus().length > 0;
  /* Le panneau doit décrire ce qui alimente RÉELLEMENT les sections : le profil
     de genres par famille, et non plus une poignée de titres de départ. C'est
     la question d'Adrien — « je ne sais pas ce que l'app croit savoir » — et la
     réponse a changé de nature en même temps que le moteur. */
  const type = (ui.disc && ui.disc.type) || 'tout';
  const parFamille = sectionsPourPuce(type).map(sec=>({
    nom: LIB_FAMILLE[sec.cle] || sec.cle,
    genres: genresDeFamille(sec.cle)
  })).filter(f => f.genres.length);
  const volume = { series: Object.values(db.shows).filter(s=>progress(s).watched>0).length,
                   films:  Object.values(db.movies).filter(m=>m.seen).length };
  /* E6 — LA FORME COURTE, celle de la vitrine. Ce commentaire annonçait les
     deux formes depuis le début ; seule la longue avait été branchée. Les
     genres des familles y sont fondus en une liste de trois : le détail par
     famille appartient à l'écran où on le corrige, pas à celui où on regarde
     des affiches. */
  if(court){
    /* POINT 8 DES RETOURS v85 — « action, action & adventure, comédie » : le
       même genre écrit deux fois, une fois en libellé film et une fois en
       libellé série. Le dédoublonnage se fait ICI, dans la fonction qui produit
       la liste, et pas dans chaque endroit qui l'affiche : le défaut venait de
       la FUSION des familles, c'est donc la fusion qu'il faut corriger.
       `genreCanon` ramène les trois libellés de séries qui ont un équivalent
       film sur ce dernier — c'est la même table que `GENRE_SERIE`, lue à
       l'envers. */
    const fondus = [];
    parFamille.forEach(f=>f.genres.forEach(n=>{
      const c = (typeof genreCanon === 'function') ? genreCanon(n) : n;
      if(fondus.indexOf(c) < 0) fondus.push(c);
    }));
    return { volume: volume, genres: fondus.slice(0, 3),
             aDire: fondus.length > 0 || volume.series > 0 || volume.films > 0 };
  }
  /* LOT A — le nom de tête de chaque famille classée. On ne nomme que ce qui
     vient d'un duel joué : un titre simplement aimé n'est pas « préféré », et
     l'app ne doit jamais prétendre en savoir plus qu'elle n'en sait. */
  const podium = [];
  DUEL_FAMILLES.forEach(f=>{
    const id = (((db.podium||{})[f.cle]) || [])[0];
    if(!id) return;
    /* Le podium ne garde que des identifiants nus, et les espaces d'identifiants
       TMDB des séries et des films se recouvrent : 550 est Fight Club côté film
       ET un identifiant de série valide. On interroge donc la bonne collection
       en premier, selon la famille — sinon « Tes préférés » nomme un titre qui
       n'a jamais été départagé. */
    const media = f.cle === 'film' ? 'movie' : 'tv';
    const o = (media === 'movie' ? db.movies[id] : db.shows[id]) ||
              db.shows[id] || db.movies[id];
    const nom = (o && (media === 'movie' ? (o.title || o.name) : (o.name || o.title))) ||
      (((g.graines||[]).find(x=> String(x.id) === String(id) && x.media === media) || {}).nom);
    if(nom) podium.push(nom);
  });
  const compter = v => ['tv','movie'].reduce((n,m)=>
    n + Object.keys((db.avis && db.avis[m]) || {}).filter(id => avisDe(m, id) === v).length, 0);
  return {
    manuels: manuels,
    parFamille: parFamille,
    volume: volume,
    aimes: compter(1),
    pasAimes: compter(-1),
    podium: podium,
    acteurs: (g.acteurs||[]).map(a=>a.nom),
    exclus: (g.exclus||[]).slice(),
    origine: manuels
      ? 'Tu as choisi ces genres toi-même : ils passent avant ce que je devine.'
      : (parFamille.length
          ? 'Calculés séparément pour chaque famille, d\'après tout ce que tu as regardé.'
          : 'Rien à déduire pour l\'instant : coche quelques épisodes.')
  };
}

/* ===========================================================================
   LOT A — LA BARRE « TU AS AIMÉ ? » (§1.3)

   Une seule barre, au format et à l'emplacement de la barre « Annuler ». Elle
   porte le FAIT, formulé comme un moment et non comme une transaction, la
   question en sous-titre, deux cibles, et une croix.

   Elle NE contient PAS de bouton « Annuler ». C'était le point le plus discuté :
   trois actions dans un mouchoir de poche, dont une destructrice, et « Annuler »
   qui perd le premier rôle alors qu'il est le plus urgent. Les deux se suivent
   donc au lieu de se mélanger — voir `filerAvis`.

   Ne pas répondre est une réponse valide : la barre s'efface seule et le titre
   reste non qualifié. Mais la sortie doit être VISIBLE : sans porte de sortie
   explicite, on apprend à ignorer la barre — y compris quand elle sert à autre
   chose.
=========================================================================== */

/* Plus long que les 10 s de la barre « Annuler » : celle-ci ne court pas après
   un regret, elle attend une réponse, et on lit avant de répondre. */
const AVIS_DUREE = 12000;
let avisAffiche = null;        // { media, id, fait } en ce moment à l'écran
/* UNE FILE, pas une seule place. Terminer une saison par un geste groupé met la
   question derrière la barre « Annuler » ; marquer un film vu pendant ces dix
   secondes écrasait purement et simplement la première question, qui n'était
   alors jamais posée. Deux titres, deux questions, l'une après l'autre. */
let avisEnFile = [];
let avisTimer = null;

/* La couche est créée à la volée plutôt que posée dans `index.html`, pour la
   même raison que le lecteur vidéo : le service worker garde la page en cache,
   et une page en retard d'une version se retrouverait sans l'emplacement
   attendu par le script. */
function coucheAvis(){
  let el = document.getElementById('barreavis');
  if(!el){
    el = document.createElement('div');
    el.id = 'barreavis'; el.className = 'barreavis';
    document.body.appendChild(el);
  }
  return el;
}

/* Le point d'entrée unique. Deux refus, tous deux volontaires :
   · un titre qui porte déjà un avis ne se redemande pas — la personne a
     répondu, la relancer à chaque fin de saison serait du harcèlement, et son
     avis reste modifiable dans Mes goûts ;
   · une barre « Annuler » occupe la place : on prend la file. Annuler reste
     Annuler, et la question ne pollue pas un geste qu'on est peut-être en train
     de regretter. */
function proposerAvis(media, id, fait){
  if(!id || !fait) return;
  /* POINT 2 — `aRepondu` et non `avisDe(...) !== 0` : un 🤷 veut dire « ne me le
     redemande pas », et c'est même sa seule raison d'être. Le tester comme une
     absence d'avis reposerait la question à chaque fin de saison. */
  if(aRepondu(media, id)) return;
  const p = { media:media, id:String(id), fait:fait };
  if(avisEnFile.some(x => x.media === p.media && x.id === p.id)) return;
  if(typeof undoData !== 'undefined' && undoData){ avisEnFile.push(p); return; }
  montrerAvis(p);
}
/* La barre « Annuler » vient de partir sans avoir été utilisée : la question
   prend sa place. Appelée par `hideUndo`. */
function filerAvis(){
  const p = avisEnFile.shift();
  if(p) montrerAvis(p);
}
/* Une action groupée vient d'être annulée : la saison n'est plus terminée, il
   n'y a plus rien à demander SUR CE TITRE. Sur les autres, si — annuler le
   cochage d'une saison de Breaking Bad ne doit pas faire disparaître la
   question posée sur le film marqué vu trente secondes plus tôt.
   Appelée par `doUndo`, qui sait quelle série il vient de remettre en état. */
function annulerFileAvis(media, id){
  if(media == null){ avisEnFile = []; return; }
  const c = String(id);
  avisEnFile = avisEnFile.filter(x => !(x.media === media && x.id === c));
  if(avisAffiche && avisAffiche.media === media && avisAffiche.id === c) fermerAvis();
}
/* Une barre « Annuler » vient d'apparaître. Les deux occupent EXACTEMENT le même
   emplacement, et la question, posée au-dessus, offrait ses pouces là où le
   doigt visait « Annuler » : on croyait annuler une saison, on posait un 👍 sur
   un film. La question recule donc dans la file, et revient quand la place est
   libre. Appelée par `pushUndo`. */
function reculerAvis(){
  if(!avisAffiche) return;
  avisEnFile.unshift(avisAffiche);
  fermerAvis();
}

function montrerAvis(p){
  if(aRepondu(p.media, p.id)) return;       // répondu entre-temps, d'un autre écran
  /* Le toast occupe le même bas d'écran, avec un z-index plus fort : « Marqué
     comme vu ✓ » recouvrait pendant deux secondes le fait et le pouce 👎 de la
     question qu'il venait lui-même de déclencher. La barre dit mieux la même
     chose — le toast s'efface. */
  if(typeof cacherToast === 'function') cacherToast();
  avisAffiche = p;
  const el = coucheAvis();
  el.innerHTML =
    '<div class="bacol"><span>'+esc(p.fait)+'</span><small>Tu as aimé&nbsp;?</small></div>'+
    /* POINT 2 (02/08) — TROIS CIBLES, ET DANS L'ORDRE 👍 · 🤷 · 👎.
       Adrien : « je préfère l'ordre suivant : 👍 🤷 👎 ». La phrase se lit dans
       le sens de la lecture, du oui au non, et la sortie est AU MILIEU : trois
       marches d'une même échelle, pas deux camps plus une option.
       L'ordre change ICI ET DANS `ecranRattrapage` EN MÊME TEMPS — deux écrans
       qui posent la même question dans deux ordres différents, et on répond de
       travers une fois sur deux.
       Coût assumé, mesuré : 👍 passe le plus à gauche, donc le plus loin du
       pouce droit, alors que c'est la réponse la plus fréquente. Et la barre
       perd 44 px de texte (217 → 172 px pour le titre) : rien ne casse.
       Les boutons GARDENT leurs 38 × 34 px et leur rayon de 9 — une maquette
       les avait passés à 46 × 46 et Adrien l'a vu tout de suite. */
    '<div class="bapouces">'+
      '<button class="bapouce oui" aria-label="J\'ai aimé" '+
        'onclick="repondreAvis(1)">👍</button>'+
      '<button class="bapouce cl1bof" aria-label="Sans avis" '+
        'onclick="repondreAvis(0)">🤷</button>'+
      '<button class="bapouce non" aria-label="Je n\'ai pas aimé" '+
        'onclick="repondreAvis(-1)">👎</button>'+
    '</div>'+
    '<button class="bacroix" aria-label="Fermer sans répondre" '+
      'onclick="fermerAvis()">'+I.close+'</button>';
  el.classList.add('show');
  document.body.classList.add('avis');
  clearTimeout(avisTimer);
  avisTimer = setTimeout(fermerAvis, AVIS_DUREE);
}
function fermerAvis(){
  clearTimeout(avisTimer);
  const el = document.getElementById('barreavis');
  if(el) el.classList.remove('show');
  document.body.classList.remove('avis');
  avisAffiche = null;
}
function repondreAvis(v){
  const p = avisAffiche;
  if(!p) return;
  fermerAvis();
  /* POINT 2 — 0 est une RÉPONSE, pas un « rien ». Elle ne passe donc pas par
     `poserAvis`, qui la lirait comme un effacement. */
  if(v === 0) poserNeutre(p.media, p.id); else poserAvis(p.media, p.id, v);
  /* Un message court, et qui dit à quoi ça sert. « Enregistré » n'apprend
     rien ; ce qui donne envie de recommencer, c'est de voir que ça compte.
     Le 🤷 dit ce qu'il fait vraiment : il ne pèse rien, il fait taire la
     question. Promettre autre chose ferait de lui un demi-👎. */
  toast(v === 1 ? '👍 Noté — ça guidera tes suggestions'
     : v === -1 ? '👎 Noté — on t\'en proposera moins comme ça'
                : '🤷 Noté — on ne te le redemandera plus');
  if(typeof render === 'function') render();
}

/* ---------- Les deux déclenchements (§1.3) ---------- */

/* Les saisons intégralement vues, hors-série exclus. Les hors-série ne sont pas
   une saison : les compter ferait poser la question au mauvais moment, et ne
   pas les compter ne prive de rien. */
function saisonsFinies(sh){
  const out = {};
  if(!sh) return out;
  seasonNums(sh, false).forEach(n=>{
    const eps = (sh.seasons[n] || []).filter(aired);
    if(eps.length && eps.every(ep => sh.watched[key(n, ep.e)])) out[n] = 1;
  });
  return out;
}

/* À LA FIN D'UNE SAISON, jamais sur un épisode isolé. Un épisode ne dit rien —
   et la question, posée à chaque coche, deviendrait le bruit de fond de l'app.
   Appelée par `applyWatched`, qui est le passage unique de toute modification
   des épisodes vus : un seul point d'accroche, donc aucun chemin oublié. */
function signalerSaisonsFinies(sh, avant, apres){
  const neuves = Object.keys(apres).filter(n => !avant[n]).map(Number);
  if(!neuves.length) return;
  const derniere = Math.max.apply(null, neuves);
  /* Sans guillemets : la ligne ne fait qu'une hauteur et tronque au-delà d'une
     vingtaine de caractères, or « … » en coûte quatre pour rien. */
  const fait = isFinished(sh)
    ? sh.name+', terminée 🎉'
    : sh.name+', saison '+derniere+' terminée 🎉';
  proposerAvis('tv', sh.id, fait);
}

/* À CHAQUE FILM MARQUÉ VU. Un film est binaire : il n'y a pas d'autre moment
   où poser la question, et pas de raison de la reporter. */
function signalerFilmVu(id){
  const m = db.movies[id];
  if(!m || !m.seen) return;
  proposerAvis('movie', id, m.title+', vu 🎉');
}

/* ===========================================================================
   LOT A — LE DUEL (§1.5)

   Comparer est beaucoup plus facile que juger dans l'absolu. « Est-ce que j'ai
   aimé Ozark ? » n'a pas de réponse nette ; « Ozark ou Breaking Bad ? » se
   tranche en une seconde.

   Cinq règles, toutes actées, toutes implémentées ici :
     1. même famille — film contre film, série contre série, animé contre animé ;
     2. adversaires CHOISIS, pas tirés au hasard : on apprend quand c'est serré ;
     3. session courte et bornée — dix duels, jamais de puits sans fond ;
     4. une sortie honnête — « Je ne sais pas / les deux » ;
     5. ça finit TOUJOURS par un résultat, et la boucle se ferme dans la session.

   Et deux garde-fous : un titre mal classé ne devient jamais un 👎, et un 👎
   doit pouvoir être repris (liste « Écartés », plus bas).
=========================================================================== */

const DUEL_TAILLE = 10;      // dix duels, ~40 secondes
const DUEL_MINI = 10;        // une famille s'ouvre à partir de dix titres éligibles
const DUEL_ALEA = 3;         // les premiers duels au hasard, faute de repères
const DUEL_VOISINS = 4;      // parmi combien de rangs voisins on cherche l'adversaire
const RATTRAPAGE_MAX = 10;   // une dizaine de lignes, jamais cent

/* ---------------------------------------------------------------------------
   R1 · point 11 — LE CLASSEMENT GLOBAL ET PERMANENT

   Avant : les scores de duel étaient JETÉS à la fin de chaque partie, et seuls
   dix identifiants survivaient — puis revenaient sous forme de bonus de départ
   (`1000 + (rang.length − i) × 12`). Le n°1 sortant démarrait 120 points devant
   un titre jamais classé, et avec K = 32 il fallait trois victoires directes
   pour le déloger. Comme l'appariement ne confrontait que des voisins de
   classement, ces trois rencontres n'arrivaient jamais. On jetait le travail et
   on gardait le résultat : le podium ne pouvait mécaniquement plus bouger.

   Maintenant : chaque titre porte SON score, en permanence, dans
   `db.classement`. Une partie ne recommence plus à zéro, elle continue. Et
   `db.podium` — que beaucoup de code lit — n'est plus la source de vérité mais
   une PROJECTION, recalculée à la fin de chaque partie. Sa forme, son nom et
   son contenu attendu ne changent pas d'un caractère.
--------------------------------------------------------------------------- */
const DUEL_SCORE0 = 1000;    // score d'un titre jamais rencontré
const DUEL_K = 32;           // le K de l'Elo, inchangé
/* Un titre est CLASSÉ dès son premier duel, mais n'entre au podium qu'à partir
   de trois confrontations : sans ce seuil, un titre qui a gagné une fois par
   chance coifferait un titre qui a gagné quinze fois. */
const DUEL_MINI_N = 3;
/* Sur les dix duels d'une session, au moins quatre opposent un titre jamais
   joué à un titre déjà présent au podium. Un classement global ne bouge que sur
   ce qui est joué : sans cette règle, on aurait immobilisé le classement plus
   proprement, c'est tout. */
const DUEL_NEUFS = 4;

/* La famille du classement, créée à la demande. `reparerBase` la crée déjà au
   démarrage ; ce garde couvre une base arrivée d'ailleurs entre-temps. */
function classementFamille(fam){
  if(!db.classement || typeof db.classement !== 'object')
    db.classement = { film:{}, serie:{}, anime:{}, maj:0 };
  if(!db.classement[fam] || typeof db.classement[fam] !== 'object') db.classement[fam] = {};
  return db.classement[fam];
}
function scoreClassement(fam, id){
  const e = classementFamille(fam)[String(id)];
  return e && typeof e.s === 'number' ? e.s : DUEL_SCORE0;
}
function duelsJoues(fam, id){
  const e = classementFamille(fam)[String(id)];
  return e && typeof e.n === 'number' ? e.n : 0;
}
function ecrireClassement(fam, id, s, n){
  classementFamille(fam)[String(id)] = { s:s, n:n };
  db.classement.maj = Date.now();
}
/* LA PROJECTION. `db.podium` garde exactement la forme qu'il a toujours eue —
   au plus dix identifiants par famille, du meilleur au moins bon — mais il est
   désormais DÉDUIT du classement au lieu d'être entretenu à la main. C'est ce
   qui le garde juste sans que les rangées de Découvrir, les suggestions ni le
   point de départ du jeu de Recherche aient à changer d'une ligne.
   L'égalité de score se départage sur l'identifiant : un podium doit être le
   même sur les deux téléphones, y compris quand deux titres se valent. */
function classementTrie(fam){
  const c = classementFamille(fam);
  return Object.keys(c)
    .filter(id => (c[id] && c[id].n || 0) >= DUEL_MINI_N)
    .sort((x,y)=> (c[y].s - c[x].s) || (x < y ? -1 : x > y ? 1 : 0));
}
/* LE SEUIL COMMANDE L'ENTRÉE AU PODIUM, JAMAIS LA SORTIE.
   Première écriture de cette fonction : elle remplaçait le podium par la seule
   projection. Conséquence, trouvée à la relecture et rejouée sur la vraie base
   d'Adrien : le classement démarrant vide, aucun titre n'atteint trois duels
   avant plusieurs parties — la projection rendait donc une liste presque vide
   QUI ÉCRASAIT UN PODIUM DE DIX TITRES. Une seule partie et l'app se croyait
   revenue au premier jour ; il fallait une quinzaine de parties pour revenir à
   dix. On aurait corrigé l'immobilité du podium en le vidant.
   Donc : on complète la projection avec les identifiants de l'ancien podium
   encore absents, dans leur ordre, jusqu'à dix. Un titre entre au podium quand
   il a joué ses trois duels ; il n'en sort que poussé dehors par un meilleur.
   Le podium ne rétrécit jamais — c'est aussi ce que la fusion entre deux
   appareils suppose pour lire une famille vide comme « rien joué ici ». */
function projeterPodium(fam){
  db.podium = db.podium || {};
  const ancien = Array.isArray(db.podium[fam]) ? db.podium[fam].map(String) : [];
  const neuf = classementTrie(fam).slice(0, PODIUM_MAX);
  const deja = {};
  neuf.forEach(id=>{ deja[id] = 1; });
  for(const id of ancien){
    if(neuf.length >= PODIUM_MAX) break;
    if(deja[id]) continue;
    deja[id] = 1; neuf.push(id);
  }
  db.podium[fam] = neuf;
  db.podium.maj = Date.now();
}

const DUEL_FAMILLES = [
  { cle:'film',  nom:'films',  titre:'Départage tes films'  },
  { cle:'serie', nom:'séries', titre:'Départage tes séries' },
  { cle:'anime', nom:'animés', titre:'Départage tes animés' }
];
/* `vus` — les titres réellement APPARUS dans les paires de la session, dans
   l'ordre où ils sont passés à l'écran. C'est la matière de « Encore une
   chose » (point 12) : le paquet entier ne dit pas ce qu'on a vu.
   `neufs` — combien de duels « titre jamais joué contre titre du podium » ont
   déjà été servis (point 11, règle 3). */
const DUEL_VIDE = { actif:false, famille:null, paquet:[], scores:{}, joues:{},
                    faits:0, paire:null, choix:null, ecran:'jeu',
                    classe:[], sugg:null, rattrapage:[], vus:[], neufs:0,
                    podiumPret:false, tete:null,
                    /* POINT 1 — combien de lignes de classement sont ouvertes
                       sous le podium. Posé par `terminerDuel`, pas ici : la
                       valeur se déduit de `CL_JUSQUA`, déclaré plus bas. */
                    montre:0,
                    /* RETOUR-08 (29/08/2026) — D'OÙ L'ARÈNE A ÉTÉ OUVERTE, quand
                       ce n'est pas depuis Mes goûts. `ouvrirDuel` navigue vers
                       `gouts` pour poser son arène : sans cette mémoire, le
                       retour ne fermait que l'arène et laissait à l'écran Mes
                       goûts — un écran que la personne n'avait JAMAIS vu, et un
                       appui de retour de plus pour en sortir. Voir `goBack` et
                       l'écouteur `popstate` (app-02). */
                    venuDe:null };
let duel = Object.assign({}, DUEL_VIDE);

/* QUI ENTRE DANS LE JEU. Un titre vu y entre, qu'il porte un 👍 ou rien du
   tout — c'est justement ce qu'on cherche à départager. Un titre ajouté et
   jamais ouvert reste dans « à voir un jour » : il n'a rien à dire. Un titre
   👎 sort du jeu : aucune suggestion ne sera bâtie dessus, le classer serait du
   temps perdu.
   Les graines de la grille d'amorçage en font partie : ce sont des titres
   déclarés aimés, et sans elles quelqu'un qui vient de s'inscrire n'aurait
   jamais assez de matière pour jouer. */
/* FLUIDITE-A (05/12/2026) — ENVELOPPÉE DANS LE MÉMO DE RENDU.

   Trois appelants la rappellent dans le même rendu : `famillesDuel` (une fois
   par famille jouable), `bandeauDuelJour` et `carteProfilPauvre`. La sonde
   relève 7 appels pour un rendu de Mon profil et 4 pour un rendu de Découvrir,
   chacun parcourant tous les titres vus de la famille.

   `memo()` existait déjà pour exactement ça (app-02) et c'est le mécanisme
   qu'emploient `progress`, `isFinished` et `statutSerie`. Il est actif pendant
   un rendu et transparent en dehors : hors rendu, `memo` appelle simplement le
   calcul. Un appel depuis `ouvrirDuel` ou `tirerPaire` — donc depuis un geste,
   hors rendu — continue donc de voir l'état frais, ce qui est exactement ce
   qu'il faut : une paire se tire sur la bibliothèque du moment.

   LA CLÉ PORTE LA FAMILLE, sans quoi la liste des films servirait pour les
   séries. `famille` peut être indéfinie (tous les titres) : `String()` en fait
   une clé stable plutôt que de laisser `'ted' + undefined` se confondre avec
   une famille qui s'appellerait « undefined ». */
function titresEligiblesDuel(famille){
  return memo('ted:' + String(famille == null ? '' : famille),
              () => calculerTitresEligiblesDuel(famille));
}

function calculerTitresEligiblesDuel(famille){
  const pasVus = (db.gouts && db.gouts.pasVus) || [];
  const recuse = c => pasVus.indexOf(c) >= 0;
  const out = [], deja = {};
  titresVus(famille).forEach(t=>{
    const c = t.media+':'+t.id;
    if(avisDe(t.media, t.id) === -1 || recuse(c)) return;
    deja[c] = 1; out.push(t);
  });
  ((db.gouts && db.gouts.graines) || []).forEach(g=>{
    const fam = g.famille || (g.media === 'movie' ? 'film' : 'serie');
    if(famille && fam !== famille) return;
    const c = g.media+':'+g.id;
    if(deja[c] || recuse(c) || avisDe(g.media, g.id) === -1) return;
    deja[c] = 1;
    out.push({ media:g.media, id:String(g.id), nom:g.nom || 'Sans titre', famille:fam,
               genres:[], affiche:null, date:null, fini:false, part:0, graine:true });
  });
  return out;
}

/* LE JEU NE PROPOSE QUE LES FAMILLES PRÊTES. Quarante films et six animés :
   on départage les films, pas les animés. En dessous de dix titres, un podium
   ne veut rien dire — on classerait ce qu'on a, pas ce qu'on préfère. */
function famillesDuel(){
  return DUEL_FAMILLES.filter(f => titresEligiblesDuel(f.cle).length >= DUEL_MINI);
}
function duelDisponible(){ return famillesDuel().length > 0; }

/* « 4 nouveaux titres à départager », jamais « viens jouer ». Le duel revient
   quand il a de la matière, et l'invitation le DIT : ce qui n'a pas encore été
   classé et sur quoi rien n'a été déclaré. Zéro nouveau titre = aucune raison
   de relancer, et l'app ne prétend pas le contraire. */
function nouveauxADepartager(famille){
  const rang = ((db.podium || {})[famille] || []).map(String);
  return titresEligiblesDuel(famille)
    .filter(t => rang.indexOf(String(t.id)) < 0 && !aAime(t.media, t.id)).length;
}

const cleDuel = t => t.media+':'+t.id;

function ouvrirDuel(famille){
  const paquet = titresEligiblesDuel(famille);
  if(paquet.length < DUEL_MINI)
    return toast('Il faut une dizaine de titres vus pour départager');
  /* B7 (09/08) — la session précédente est rangée AVANT d'en ouvrir une neuve :
     minuteur de vote coupé, vote en attente soldé. C'est le défaut 1.2 pris à
     sa racine — relancer « Départager » dans les 320 ms d'un vote faisait
     retomber l'ancien minuteur sur la paire de la NOUVELLE partie. */
  oublierDuel();
  /* R1 · point 11 — LE SCORE VIENT DU CLASSEMENT, PLUS DU PODIUM.
     Le bonus de départ reconstruit depuis le podium a disparu, et avec lui le
     petit bonus de 25 points d'un 👍 : le contrat de données ne connaît qu'un
     score de départ, 1000, pour un titre jamais rencontré. Une session ne
     recommence plus à zéro, elle reprend là où la précédente s'est arrêtée. */
  const scores = {};
  paquet.forEach(t=>{ scores[cleDuel(t)] = scoreClassement(famille, t.id); });
  duel = Object.assign({}, DUEL_VIDE,
    { actif:true, famille:famille, paquet:paquet, scores:scores, joues:{},
      faits:0, ecran:'jeu', classe:[], sugg:null, rattrapage:[], vus:[], neufs:0,
      /* RETOUR-08 — l'arène est-elle ouverte SUR PLACE (bouton « Départager »
         de Mes goûts) ou DEPUIS AILLEURS (bandeau de Découvrir, carte duel de
         Mon profil) ? Dans le second cas, le retour doit rendre l'écran d'où
         l'on vient, et pas Mes goûts au passage. */
      venuDe: (view !== 'gouts') ? view : null });
  duelSuivant();
  if(view !== 'gouts') go('gouts', { from: view });
  else render();
}

function fermerDuel(){
  oublierDuel();
  render();
}
/* Range la session sans rien redessiner. Appelée par `go()` dès qu'on quitte
   Mes goûts : la barre du bas reste atteignable pendant une partie, et un duel
   laissé actif après un changement d'onglet empoisonnait toute l'app — le
   premier appui sur « retour » était mangé par `goBack`, le geste de bord
   restait désarmé partout, et revenir dans Mes goûts rouvrait l'arène au lieu
   de l'écran. Le podium, lui, est déjà enregistré : on ne perd rien d'acquis. */
/* Le vote est appliqué 320 ms après l'appui, le temps que la carte gagnante
   s'éclaire. Quitter l'écran dans cet intervalle rangeait la session AVANT
   l'échéance : la carte s'était éclairée sous les yeux de l'utilisateur, et le
   duel n'était jamais compté. On solde le vote en attente avant d'effacer.
   Revue de stabilité du 02/08, constat A3-8. */
/* La poignée du minuteur de vote — voir `duelVote`. */
let duelVoteTimer = null;
function oublierDuel(){
  /* On coupe AVANT de solder : sans ça, le vote partait deux fois — une fois
     ici, une fois quand le minuteur retombait. Défaut 1.2 de la relecture. */
  clearTimeout(duelVoteTimer); duelVoteTimer = null;
  if(duel && duel.actif && duel.choix && duel.paire){
    const i = duel.paire.findIndex(t => cleDuel(t) === duel.choix);
    if(i >= 0){ try{ appliquerVote(i, true); }catch(e){} }
  }
  duel = Object.assign({}, DUEL_VIDE);
}

/* ADVERSAIRES CHOISIS, PAS TIRÉS AU HASARD. Les premiers duels au hasard —
   on n'a aucun repère — puis on fait s'affronter les titres qui se tiennent :
   c'est là que l'information est, un écart de dix places n'apprend rien.
   Le départ est pris à un rang quelconque et non toujours en tête : sinon les
   dix duels d'une session ne parleraient jamais que des dix meilleurs. */
/* R1 · point 11, règle 3 — UNE PAIRE « NEUF CONTRE PODIUM ».
   Un titre jamais joué (`n = 0`) contre un titre déjà présent au podium. C'est
   la seule façon qu'un nouveau venu a de rencontrer le haut du classement :
   laissé à l'appariement par voisinage, il ne croiserait que d'autres inconnus.
   `nouveauxADepartager` savait déjà compter les titres neufs ; l'information
   existait, elle n'était simplement pas utilisée pour composer les paires.
   Rend `null` si l'un des deux camps est vide — on n'invente rien. */
function paireNeuveDuel(marque){
  const fam = duel.famille;
  const pod = ((db.podium || {})[fam] || []).map(String);
  const neufs = duel.paquet.filter(t => duelsJoues(fam, t.id) === 0);
  const tetes = duel.paquet.filter(t => pod.indexOf(String(t.id)) >= 0);
  if(!neufs.length || !tetes.length) return null;
  const melange = l => l.slice().sort(()=> Math.random() - 0.5);
  for(const a of melange(neufs))
    for(const b of melange(tetes))
      if(cleDuel(a) !== cleDuel(b) && !duel.joues[marque(a, b)]) return [a, b];
  return null;
}

function duelSuivant(){
  /* SPEC-06 §2.3 — LE MODE « DUEL DU JOUR », EN UNE LIGNE ET PAS UN MOTEUR DE
     PLUS. La session de dix reste le moteur ; « jour » est une session dont la
     taille vaut un. Dès qu'une paire a été servie, tout ce qui rappelle
     `duelSuivant` termine — et c'est vrai des TROIS sorties du §2.4 : un vote,
     « je ne sais pas / les deux », et « je ne l'ai pas vu ». Les trois comptent
     comme joué pour la journée : on ne harcèle pas. */
  if(duel.mode === 'jour' && duel.paire) return terminerDuel();
  duel.choix = null;
  if(duel.faits >= DUEL_TAILLE || duel.paquet.length < 2) return terminerDuel();
  const p = duel.paquet;
  const marque = (a,b)=>{
    const x = cleDuel(a), y = cleDuel(b);
    return x < y ? x+'|'+y : y+'|'+x;
  };
  let a = null, b = null, neuve = false;
  /* Un duel sur deux est réservé au neuf — soit quatre sur dix, le minimum de
     la règle 3 — et si la fin de session approche sans qu'ils aient tous été
     servis, ils passent devant tout le reste. Les intercaler plutôt que de les
     mettre en bloc au début garde la partie variée. */
  const dus = DUEL_NEUFS - duel.neufs;
  if(dus > 0 && (duel.faits % 2 === 0 || dus >= DUEL_TAILLE - duel.faits)){
    const pr = paireNeuveDuel(marque);
    if(pr){ a = pr[0]; b = pr[1]; neuve = true; }
  }
  if(!b && duel.faits < DUEL_ALEA){
    for(let essai = 0; essai < 40 && !b; essai++){
      const i = Math.floor(Math.random() * p.length);
      let j = Math.floor(Math.random() * p.length);
      if(j === i) j = (i + 1) % p.length;
      if(!duel.joues[marque(p[i], p[j])]){ a = p[i]; b = p[j]; }
    }
  }
  if(!b){
    const tri = p.slice().sort((x,y)=> duel.scores[cleDuel(y)] - duel.scores[cleDuel(x)]);
    const departs = tri.map((t,i)=>i).sort(()=> Math.random() - 0.5);
    for(const i of departs){
      for(let j = i + 1; j < Math.min(tri.length, i + 1 + DUEL_VOISINS); j++){
        if(!duel.joues[marque(tri[i], tri[j])]){ a = tri[i]; b = tri[j]; break; }
      }
      if(b) break;
    }
    /* Tous les voisinages épuisés : on prend n'importe quelle paire encore
       vierge plutôt que d'arrêter la session sur une impasse. */
    if(!b) for(let i = 0; i < tri.length - 1 && !b; i++)
      for(let j = i + 1; j < tri.length && !b; j++)
        if(!duel.joues[marque(tri[i], tri[j])]){ a = tri[i]; b = tri[j]; }
  }
  if(!b) return terminerDuel();                 // plus rien à départager
  duel.joues[marque(a, b)] = 1;
  duel.paire = [a, b];
  if(neuve) duel.neufs++;
  /* R1 · point 12 — on note ce qui est PASSÉ À L'ÉCRAN, dans l'ordre. C'est ce
     qui permettra à « Encore une chose » de ne parler que du duel qu'on vient
     de finir, au lieu de repartir dans toute la bibliothèque. */
  duel.vus.push(a, b);
}

/* Le tap sur une affiche EST le vote : c'est le geste principal, il ne partage
   rien avec autre chose. Le temps d'arrêt avant le duel suivant n'est pas
   décoratif — sans lui, on ne voit pas ce qu'on vient de choisir, et on doute. */
function duelVote(i){
  if(!duel.actif || !duel.paire || duel.choix) return;
  duel.choix = cleDuel(duel.paire[i]);
  render();
  /* RELECTURE DU 02/08, DÉFAUT 1.2 — CE MINUTEUR N'AVAIT PAS DE POIGNÉE.
     Quitter l'écran puis relancer « Départager » dans les 320 ms le faisait
     retomber sur la session NEUVE : le garde `!duel.actif` la laissait passer
     puisqu'une partie était bien active, et le vote s'appliquait à l'indice `i`
     sur une paire qui n'avait rien à voir. Deux titres voyaient leur score
     bouger sans que personne n'ait choisi — et `db.classement` est permanent,
     il monte dans la synchro, et aucun écran ne permet de corriger un score.
     On garde la poignée, et `oublierDuel` la coupe. */
  clearTimeout(duelVoteTimer);
  duelVoteTimer = setTimeout(()=>{ duelVoteTimer = null; appliquerVote(i); }, 320);
}
/* `silencieux` : on solde le score sans enchaîner sur le duel suivant ni
   repeindre. Sert au seul cas d'`oublierDuel`, qui range la session pendant
   que `go()` est en train de changer d'écran — enchaîner y provoquerait un
   rendu de trop, sur l'écran qu'on quitte. Constat A3-8. */
function appliquerVote(i, silencieux){
  if(!duel.actif || !duel.paire) return;
  const g = duel.paire[i], p = duel.paire[1 - i];
  const kg = cleDuel(g), kp = cleDuel(p);
  /* B7 (09/08) — LE SCORE DE DÉPART D'UN DUEL SE RELIT DANS LE CLASSEMENT, il
     ne vient plus de l'instantané pris par `ouvrirDuel`. Une partie dure
     plusieurs minutes ; une synchro entrante peut très bien tomber au milieu.
     `fusionnerClassement` (app-01) applique alors la règle décidée — le côté
     qui a joué le PLUS de duels sur un titre l'emporte — mais le duel suivant
     repartait de la photo prise à l'ouverture et réécrivait par-dessus : les
     duels de l'autre téléphone étaient perdus en silence, dans un classement
     permanent qu'aucun écran ne permet de corriger.
     En relisant ici, l'arbitrage de la fusion est respecté sans avoir à geler
     quoi que ce soit, et le `n` écrit plus bas est déjà le `n` fusionné
     (`duelsJoues` lit la même source). Sans synchro, le comportement est
     RIGOUREUSEMENT identique : `scoreClassement` rend `DUEL_SCORE0` pour un
     titre jamais rencontré, exactement ce que `ouvrirDuel` avait posé. */
  duel.scores[kg] = scoreClassement(duel.famille, g.id);
  duel.scores[kp] = scoreClassement(duel.famille, p.id);
  /* Un classement par confrontations, à la manière des échecs : battre un titre
     bien placé rapporte plus que battre un titre déjà relégué. C'est ce qui
     permet de trouver le sommet en une dizaine de duels au lieu des centaines
     qu'un tri complet demanderait. */
  const K = DUEL_K;
  const attendu = 1 / (1 + Math.pow(10, (duel.scores[kp] - duel.scores[kg]) / 400));
  duel.scores[kg] += K * (1 - attendu);
  duel.scores[kp] -= K * (1 - attendu);
  /* R1 · point 11, règle 1 — LE SCORE SURVIT À LA PARTIE. On écrit duel par
     duel, et non à la fin : une session abandonnée en cours de route garde ce
     qu'elle a appris, et c'est aussi ce qui compte les confrontations. */
  ecrireClassement(duel.famille, g.id, duel.scores[kg], duelsJoues(duel.famille, g.id) + 1);
  ecrireClassement(duel.famille, p.id, duel.scores[kp], duelsJoues(duel.famille, p.id) + 1);
  /* Enregistré tout de suite — `saveDB` est déjà différé de 150 ms, donc dix
     duels d'affilée ne coûtent pas dix écritures. Sans cet appel, une session
     quittée en cours de route (changement d'onglet, app fermée par iOS) perdait
     tout ce qu'elle avait appris, et on aurait réinstallé exactement le défaut
     qu'on vient de corriger : jeter le travail. */
  saveDB();
  /* §1.7, L'EXCEPTION. Un titre non noté qui bat un titre 👍 passe à 👍 : la
     personne vient de déclarer qu'elle le préfère à quelque chose qu'elle aime.
     C'est une déclaration explicite, pas une déduction — et c'est exactement ce
     que la pastille « 👍 déjà aimé » rend visible sur la carte adverse. */
  /* POINT 2 — `aRepondu` et non `avisDe(...) === 0`. Les deux disaient la même
     chose tant qu'il n'y avait que deux réponses ; depuis le 🤷, non. Un titre
     sur lequel on a répondu « il ne m'a rien fait » ne devient PAS 👍 parce
     qu'il gagne un duel : ce serait une déduction posée par-dessus une réponse
     explicite, exactement ce que toute cette section refuse. L'exception ne
     vaut que pour un titre sur lequel on n'a jamais rien dit. */
  if(!aRepondu(g.media, g.id) && aAime(p.media, p.id)) poserAvis(g.media, g.id, 1);
  /* LE GARDE-FOU, et il n'y a rien à écrire pour l'obtenir : le perdant ne
     devient JAMAIS un 👎. Finir dernier parmi quarante titres aimés n'est pas
     un rejet. Le duel donne l'ordre, jamais le signe. */
  duel.faits++;
  if(silencieux) return;
  duelSuivant();
  render();
}
/* UNE SORTIE HONNÊTE. Sans elle, on tranche au hasard et on pollue son propre
   classement — un classement faux vaut moins que pas de classement du tout.
   Le duel est compté comme joué : la session reste bornée à dix. */
function duelPasse(){
  if(!duel.actif || duel.choix) return;
  duel.faits++;
  duelSuivant();
  render();
}
/* « Je ne l'ai pas vu ». Le paquet vient de titres SUPPOSÉS vus — la grille
   d'inscription et la bibliothèque — et ces deux sources contiennent forcément
   des erreurs. Le titre sort du paquet, pour cette session et pour les
   suivantes : sans mémoire, il faudrait le récuser à chaque fois.
   Ce n'est pas un avis : ça ne dit rien du goût, seulement que la bibliothèque
   se trompe. Le duel n'est donc pas compté.

   SON HISTOIRE, PARCE QU'ELLE EXPLIQUE OÙ ELLE VIT AUJOURD'HUI :

     · POINT 19 (02/08) — elle est devenue ORPHELINE. Son seul bouton vivait au
       bas de la feuille du ⓘ, et les trois boutons de cette feuille ont été
       retirés. La fonction a été gardée, entière et testée, plutôt que
       supprimée : « la supprimer, c'est la réécrire plus tard ».
     · SPEC-06 §6.1 (10/08) — rebranchée sur l'écran de duel, en deux boutons
       « 🚫 Pas vu — {titre} ».
     · RETOUR-02 POINT 6 (11/08) — les deux boutons encombraient l'écran. Le
       geste est REVENU dans la fiche ⓘ, en une ligne discrète tout en bas
       (`.du19pasvu`, voir `ficheDuel`). C'est sa place : on ouvre la fiche
       parce qu'on hésite, et c'est en la lisant qu'on se dit « en fait je ne
       l'ai jamais vu ».

   ELLE A DONC UN APPELANT, ET UN SEUL — cette ligne-là. Ce commentaire a
   affirmé le contraire pendant huit jours après le rebranchement du 10/08 :
   corrigé en relecture le 11/08. Un commentaire qui survit à son état est ce
   qui a rendu l'orphelinat possible la première fois. */
function duelPasVu(media, id){
  if(typeof closeSheet === 'function') closeSheet();
  const c = media+':'+String(id);
  duel.paquet = duel.paquet.filter(t => cleDuel(t) !== c);
  db.gouts.pasVus = db.gouts.pasVus || [];
  if(db.gouts.pasVus.indexOf(c) < 0) db.gouts.pasVus.push(c);
  /* Une graine posée par erreur sur la grille d'amorçage se retire pour de bon :
     elle nourrissait les suggestions sur la foi d'un titre jamais vu.

     À REPRENDRE DANS UN LOT SUIVANT. C'est le seul endroit du lot où une
     déclaration de la personne est DÉTRUITE sans retour possible, alors que le
     lot s'impose partout ailleurs la règle inverse : un 👎 se reprend depuis la
     liste « Titres écartés » de Mes goûts. « Je ne l'ai pas vu » devra faire
     pareil — renvoyer le titre dans cette liste plutôt que l'effacer — pour que
     le bouton du milieu, juste sous « C'est celui-là », cesse d'être le seul
     geste irréversible de l'app. Laissé tel quel sciemment : la correction
     demande un écran, pas une retouche. */
  /* SPEC-06 §6.2 (10/08) — LE TODO CI-DESSUS EST FAIT, ET C'ÉTAIT LE DERNIER
     GESTE IRRÉVERSIBLE DE L'APP. La graine n'est plus DÉTRUITE, elle est
     SUSPENDUE : elle sort du vivier des suggestions tant que le titre est
     récusé, et elle revient intacte si on le reprend depuis « Titres écartés ».
     C'est exactement ce que le commentaire d'origine demandait — « renvoyer le
     titre dans cette liste plutôt que l'effacer » — et ça ne coûte pas l'écran
     qu'il redoutait : la liste existait déjà, il suffisait d'y entrer. */
  const gr = (db.gouts && db.gouts.graines) || [];
  const i = gr.findIndex(x => x.media === media && String(x.id) === String(id));
  if(i >= 0){
    if(!Array.isArray(db.gouts.grainesSuspendues)) db.gouts.grainesSuspendues = [];
    db.gouts.grainesSuspendues.push(gr[i]);
    gr.splice(i, 1);
    if(typeof oublierSuggestions === 'function') oublierSuggestions();
  }
  toucheGouts('pasVus','graines');
  duelSuivant();
  render();
}

/* ÇA FINIT TOUJOURS PAR UN RÉSULTAT. Une session de tri sans récompense
   immédiate n'est jouée qu'une fois. */
function terminerDuel(){
  if(!duel.actif) return;
  duel.paire = null; duel.choix = null;
  /* R1 · point 11, règle 4 — LE PODIUM EST RECALCULÉ, PAS ÉCRIT.
     Les titres de la famille, triés par score décroissant, filtrés sur trois
     duels joués au moins, coupés à dix. Tout le reste de l'app continue de lire
     `db.podium` sans savoir que sa nature a changé. */
  const fam = duel.famille;
  projeterPodium(fam);
  /* Ce que l'écran de résultat montre, c'est le haut du CLASSEMENT — le vrai
     podium, celui qui vient d'être enregistré. Tant qu'aucun titre n'a atteint
     ses trois duels, il est vide : on montre alors l'ordre de la session, qui
     est ce que la personne vient réellement de faire. La phrase du bas dit
     laquelle des deux choses elle est en train de lire. */
  const parId = titresParIdDuel(fam);
  duel.paquet.forEach(t=>{ parId[String(t.id)] = t; });
  duel.classe = db.podium[fam].map(id => parId[id]).filter(Boolean);
  duel.podiumPret = duel.classe.length > 0;
  if(!duel.classe.length)
    duel.classe = duel.paquet.slice()
      .sort((a,b)=> duel.scores[cleDuel(b)] - duel.scores[cleDuel(a)]);
  /* R1 · point 2 de la relecture — NE RIEN PROMETTRE QU'ON NE TIENDRA PAS.
     L'écran de résultat annonçait « X devient ton point de départ, la rangée
     "Dans l'esprit de X" remplace la rotation au hasard ». Ce n'était vrai que
     si X est BIEN le titre dont la rangée part. Deux cas où ça ne l'était pas :
     le podium encore vide (on nommait alors le premier de la session), et une
     famille jouée alors qu'une autre porte déjà un podium — `departJeuRech`
     prend le premier podium non vide dans l'ordre films, séries, animés, pas
     celui qu'on vient de jouer.
     On demande donc directement à la fonction qui alimente la rangée quel titre
     elle retiendra, et on ne promet que s'il s'agit du nôtre.

     LA SOURCE A CHANGÉ AVEC LE POINT 20, et c'est une CORRECTION, pas un
     rafistolage. On interrogeait `departJeuRech` (app-12), le point de départ
     du PAQUET DU JEU — qui n'était déjà pas la bonne fonction : la rangée
     promise est celle de Découvrir, pas une carte du jeu. Le point 20 a
     supprimé les cinq sources du jeu, et avec elles cette fonction. On demande
     désormais à `graineEsprit`, qui est LA fonction qui choisit le titre de la
     rangée « Dans l'esprit de … ». La promesse porte enfin sur ce qu'elle
     annonce. */
  duel.tete = null;
  if(duel.podiumPret){
    const numeroUn = String((db.podium[fam] || [])[0] || '');
    const depart = (typeof graineEsprit === 'function' && typeof cadreSugg === 'function')
      ? graineEsprit(cadreSugg('tout')) : null;
    if(depart && String(depart.id) === numeroUn && depart.famille === fam)
      duel.tete = parId[numeroUn] || null;
  }
  duel.ecran = 'resultat';
  /* POINT 1 — la liste repart à sa longueur d'origine à chaque fin de partie :
     l'avoir allongée la fois d'avant ne dit rien de ce qu'on veut lire cette
     fois-ci. Les trois premiers sont en affiche, la liste va donc du 4ᵉ au 10ᵉ. */
  duel.montre = CL_JUSQUA - 3;
  /* SPEC-06 §2.2 — le duel du jour est joué : le bandeau disparaît jusqu'au
     lendemain. Posé ICI et pas au moment d'ouvrir l'écran — ouvrir sans
     répondre puis revenir en arrière ne consomme pas la journée. */
  if(duel.mode === 'jour' && typeof marquerDuelJourJoue === 'function') marquerDuelJourJoue();
  apresAvis();                      // enregistre, et périme la vitrine
  /* D-1 (relecture du 10/08) — LE DUEL DU JOUR NE DEMANDE RIEN À TMDB.
     `chargerSuggDuel` va chercher des recommandations : c'est ce que l'écran de
     résultat de SESSION affiche sous le podium. L'écran léger du duel du jour,
     lui, ne les montre pas — la requête partait donc pour une réponse que
     personne ne lisait, et le §8 de SPEC-06 exige « zéro requête réseau
     attribuable au bandeau (onglet réseau vide à l'affichage ET AU JEU) ». */
  if(duel.mode !== 'jour') chargerSuggDuel(duel.tete);
  render();
}

/* LA BOUCLE SE FERME DANS LA SESSION : cinq titres à découvrir, recalculés à
   partir du nouveau numéro un. C'est la preuve que l'effort a changé quelque
   chose, tout de suite — et c'est ça qui donne envie de rejouer. */
async function chargerSuggDuel(tete){
  if(!tete){ duel.sugg = []; return; }
  duel.sugg = 'attente';
  try{
    const d = await tmdb('/'+tete.media+'/'+tete.id+'/recommendations');
    duel.sugg = ((d && d.results) || [])
      .map(x => normaliser(x, tete.media))
      .filter(x => x && !dejaChezMoi(x.media, x.id))
      .slice(0, 5);
  }catch(e){ duel.sugg = []; }      // une source muette vaut mieux qu'un écran bloqué
  if(view === 'gouts' && duel.actif) render();
}

function rejouerDuel(){ ouvrirDuel(duel.famille); }

/* ---------------------------------------------------------------------------
   LA LISTE DE RATTRAPAGE (§1.6)

   Le duel vient de mettre la personne en mode « je juge » : c'est là qu'elle
   est le plus disposée à enchaîner. Et surtout, le duel ne saura JAMAIS dire
   « celui-là, je l'ai détesté » — il ne fait que classer. La liste complète ce
   trou. Le duel donne l'ordre, la liste donne le signe.

   La liste est figée à l'entrée : répondre ne doit pas faire disparaître la
   ligne sous le doigt ni décaler les suivantes.
--------------------------------------------------------------------------- */
/* R1 · point 12 — SEULEMENT LE DUEL QUI VIENT DE FINIR.
   La liste prenait le paquet PUIS toute la bibliothèque. Un titre départagé à
   l'écran précédent revenait en tête avec « tu l'as aimé ? » — « je viens de te
   répondre, et tu me redemandes » — et le reste (Yu-Gi-Oh, Naruto, Death Note…)
   n'avait été vu nulle part dans la session : rien ne reliait l'écran au duel.
   L'intention était pourtant juste, et elle est écrite dans le code : le duel
   donne un ORDRE, jamais un SIGNE. C'est sa présentation qui échouait.
   Désormais : les titres réellement apparus dans les paires, les derniers vus
   en haut, sans ceux qui portent déjà un 👍 ou un 👎. */
function titresARattraper(){
  /* Un titre récusé pendant la partie (« Je ne l'ai pas vu ») est sorti du
     paquet ; il n'a rien à faire ici non plus. Demander « tu l'as aimé ? » à
     quelqu'un qui vient de dire qu'il ne l'a pas vu est la même faute que celle
     que le point 12 corrige, à un écran de distance. */
  const recuse = (db.gouts && db.gouts.pasVus) || [];
  const vus = {}, out = [];
  for(let i = (duel.vus || []).length - 1; i >= 0; i--){
    const t = duel.vus[i], c = cleDuel(t);
    /* POINT 2 — un 🤷 sort de la liste au même titre qu'un pouce : c'est une
       réponse donnée, la redemander est exactement la faute que le point 12
       corrigeait un écran plus tôt. */
    if(vus[c] || recuse.indexOf(c) >= 0 || aRepondu(t.media, t.id)) continue;
    vus[c] = 1; out.push(t);
  }
  return out.slice(0, RATTRAPAGE_MAX);
}
function ouvrirRattrapage(){
  duel.rattrapage = titresARattraper();
  /* LISTE VIDE ⇒ ÉCRAN SAUTÉ. Un écran qui ne demande rien ne s'affiche pas.
     Le bouton du résultat dit déjà « Terminer » dans ce cas (`ecranDuelResultat`) ;
     ce garde couvre le chemin par lequel on arriverait quand même ici. */
  if(!duel.rattrapage.length) return fermerDuel();
  duel.ecran = 'rattrapage';
  render();
}
/* QUATRE ÉTATS DEPUIS LE POINT 2, et il faut les distinguer : 👍, 👎, 🤷 — une
   réponse à part entière, enregistrée, qui fait taire la question — et RIEN, le
   défaut, qui reste valide et ne s'affiche nulle part. Repasser le même bouton
   ramène toujours à RIEN. */
function avisRattrapage(media, id, v){
  if(v === 0) poserNeutre(media, id); else poserAvis(media, id, v);
  render();
}

/* ---------------------------------------------------------------------------
   POINT 19 (02/08) — DE QUOI PEINDRE LA FICHE D'UN TITRE DU DUEL

   La feuille du ⓘ ne montrait qu'un synopsis, et n'allait donc chercher qu'un
   synopsis. Depuis qu'elle montre LA FICHE (voir `ficheDuel`, plus bas), il lui
   faut ce que la fiche affiche : image d'ambiance, affiche, note, genres,
   saisons ou durée. La requête est la même — `/movie/550` — on garde juste la
   réponse entière au lieu d'en jeter tout sauf une ligne.

   DEUX SOURCES, ET C'EST LA RAISON D'ÊTRE DE CE CACHE. Le paquet du duel
   mélange des titres de la BIBLIOTHÈQUE (`db.movies`, `db.shows` — qui portent
   déjà tout ce qu'il faut, `viewMovie` et `viewShow` ne lisent rien d'autre) et
   des GRAINES de la grille d'inscription, qui ne sont dans aucune des deux :
   pour celles-là, et pour elles seules, on va voir TMDB. Une fiche déjà en
   bibliothèque s'affiche donc instantanément et ne coûte aucun aller-retour.
--------------------------------------------------------------------------- */
const fichesDuel = {};               // 'tv:1399' → réponse TMDB | 'attente' | null

/* Rend la fiche TMDB si elle est là, `null` sinon — et lance le chargement au
   premier appel. L'appelant se dessine sans, et `repeindreDuelFiche` refait
   l'écran à l'arrivée : c'est la règle des zones asynchrones de la fiche
   (`chargerFiche`, `chargerRecos`), appliquée ici au reste du contenu. */
function detailDuel(media, id){
  const k = media+':'+id;
  if(fichesDuel[k] === undefined){
    fichesDuel[k] = 'attente';
    tmdb('/'+media+'/'+id)
      .then(d=>{ fichesDuel[k] = (d && d.id) ? d : null; repeindreDuelFiche(k); })
      .catch(()=>{ fichesDuel[k] = null; repeindreDuelFiche(k); });
  }
  const d = fichesDuel[k];
  return (d && d !== 'attente') ? d : null;
}

/* La clé de la fiche ⓘ ouverte en ce moment. Sans elle, une réponse tardive
   repeindrait une feuille refermée depuis, ou pire : la feuille de l'AUTRE
   jaquette, ouverte entre-temps. */
let duel19Ouverte = '';

/* Le redessin complet plutôt qu'un `textContent` sur le seul synopsis : ce qui
   arrive avec la réponse, ce sont aussi la note, les genres et le nombre de
   saisons, c'est-à-dire trois endroits de l'en-tête. `openSheet` conserve la
   position de lecture d'un panneau déjà ouvert (app-02), donc redessiner ne
   renvoie personne en haut de la fiche. */
function repeindreDuelFiche(k){
  if(k !== duel19Ouverte) return;
  const s = document.getElementById('sheet');
  if(!s || !s.classList.contains('show')) return;    // refermée entre-temps
  const i = k.indexOf(':');
  ficheDuel(k.slice(0, i), k.slice(i + 1));
}

/* ---------------------------------------------------------------------------
   L'écran du duel

   Deux affiches empilées, un VS au milieu, la question au-dessus, et sous les
   cartes la sortie neutre. « 3 / 10 » et une barre qui avance : c'est ce qui
   fait aller au bout — un jeu sans fin visible est un jeu qu'on quitte à la
   troisième carte.
--------------------------------------------------------------------------- */
/* La taille se choisit à l'appel : la même fonction sert la carte du duel
   (plein cadre), le podium (pleine colonne), la jaquette de 96 px et la
   vignette de 44 px des listes — pour laquelle un w342 est sept fois trop
   gros en pixels. Constat A5-4. */
function affDuel(t, cls, taille){
  const src = srcImage(t.affiche, taille || 'w342');
  return src
    ? '<img class="'+cls+'" src="'+src+'" alt="" onerror="posterFail(this)">'
    : '<div class="'+cls+' ph">'+esc((t.nom || '?').slice(0, 22))+'</div>';
}
function carteDuel(t, i){
  const etat = !duel.choix ? '' : (duel.choix === cleDuel(t) ? ' gagne' : ' perd');
  const an = t.date ? year(t.date) : '';
  return '<button class="dcarte'+etat+'" onclick="duelVote('+i+')" '+
      'aria-label="Choisir '+esc(t.nom)+'">'+
    affDuel(t, 'dcimg')+
    /* LA PASTILLE « déjà aimé » rend visible la règle du §1.7 : un titre non
       qualifié qui bat un titre aimé devient aimé à son tour. Sans elle, la
       règle s'appliquerait dans le dos de la personne. */
    (aAime(t.media, t.id) ? '<span class="dpouce">👍 déjà aimé</span>' : '')+
    /* R1 · point 1 — `.dinfo` s'appelait comme le bloc titre de l'aperçu de
       Recherche et l'écrasait. Renommée `.dpastille`, nom vérifié libre. */
    '<span class="dpastille" onclick="event.stopPropagation();ficheDuel(\''+t.media+'\',\''+
      escJs(String(t.id))+'\')" role="button" aria-label="Voir la fiche">i</span>'+
    '<span class="dtxt"><b>'+esc(t.nom)+'</b>'+
      (an ? '<i>'+esc(an)+'</i>' : '')+'</span>'+
  '</button>';
}
function ecranDuelJeu(){
  const [a, b] = duel.paire || [];
  if(!a || !b) return '<div class="empty"><p>Plus rien à départager.</p></div>';
  /* B8 (09/08) — LA BARRE COMPTE LE DUEL EN COURS, comme le compteur du haut.
     Sur `duel.faits` seul, elle affichait 0 % pendant le premier duel et 90 %
     pendant le dixième et dernier : elle n'atteignait jamais 100 %, et la
     partie se terminait sur une barre incomplète. Le texte de `ecranDuel` fait
     déjà `Math.min(duel.faits + 1, DUEL_TAILLE)` — les deux disent maintenant
     la même chose, ce qui est la moindre des choses pour deux affichages de la
     même progression, à trente pixels l'un de l'autre. */
  const avance = Math.round(Math.min(duel.faits + 1, DUEL_TAILLE) / DUEL_TAILLE * 100);
  /* §2.3 — pas de barre de progression sur le duel du jour : une barre qui va
     de 0 à 100 % en un geste ne mesure rien, elle décore. */
  return '<div class="darene">'+
    (duel.mode === 'jour' ? '' : '<div class="dbarre"><i style="width:'+avance+'%"></i></div>')+
    '<div class="dquest">Lequel tu as préféré&nbsp;?</div>'+
    '<div class="dsous">Il n\'y a pas de mauvaise réponse.</div>'+
    '<div class="dcartes">'+carteDuel(a, 0)+'<span class="dvs">VS</span>'+carteDuel(b, 1)+'</div>'+
    /* Une sortie honnête, écrite en toutes lettres. */
    '<button class="dneutre" onclick="duelPasse()">Je ne sais pas / les deux</button>'+
    /* RETOUR-02 POINT 6 (11/08/2026) — LES DEUX BOUTONS « 🚫 Pas vu » PARTENT.
       Décision d'Adrien : ils encombrent l'écran. SPEC-06 §6.1 les avait posés
       ici, sous « Je ne sais pas / les deux », en faisant valoir que les deux
       titres étaient déjà à l'écran. C'est vrai, et ce n'est pas ce qui pose
       problème : le problème est que deux gros boutons de plus font trois
       commandes empilées sous un geste qui doit durer une seconde.

       LE GESTE NE DISPARAÎT PAS, IL DÉMÉNAGE — et c'est la moitié de ce point.
       `duelPasVu` a déjà été rendue orpheline une fois (point 19 du 02/08) ;
       elle est repartie dans la FICHE ⓘ, où l'on est justement en train de
       regarder de quel titre il s'agit, et où une ligne discrète suffit.
       L'écran de duel ne garde donc que : les deux cartes, « Je ne sais pas /
       les deux », et la sortie. Voir `ficheDuel`.
       PIERRE TOMBALE : la classe `.dpasvu` quitte `app.css` avec ce point. */
  '</div>';
}

/* ---------------------------------------------------------------------------
   POINT 19 (02/08) — LE ⓘ DU DUEL OUVRE LA VRAIE FICHE

   Ce que la feuille montrait : un titre, une année, un synopsis, une
   bande-annonce, et trois boutons empilés. Ni les genres, ni la note, ni les
   plateformes, ni les saisons — c'est-à-dire rien de ce qu'on vient chercher
   quand on hésite entre deux titres. Un résumé, là où l'app a une fiche.

   ON GARDE LA FEUILLE, ON Y MET LA FICHE. Adrien, le 02/08 : « je ne comprends
   pas la complexité que tu ajoutes à ma demande, qui est simple. Si changer de
   page est vraiment complexe, peut faire une espèce de popup qui s'ouvre du
   bas. » La popup du bas existe déjà — c'est cette feuille. Il n'y a donc
   AUCUNE navigation ici, aucun état de duel à sauver, aucun retour à gérer :
   LE DUEL N'EST JAMAIS QUITTÉ, il reste derrière, à 3 / 10.

   RIEN N'EST RÉÉCRIT. L'ordre et les blocs sont ceux de `viewMovie` (app-05) —
   `hero`, `dhead`, la ligne bande-annonce, `actions`, Synopsis,
   `blocPlateformes`, `zoneCasting`, `zoneRecos` — et ce sont LES MÊMES
   fonctions. C'est l'argument principal du point : le jour où la fiche change,
   la feuille change avec elle. Le point 3 (tous les genres, principal en tête)
   et le point 9 (la bande-annonce en ligne pleine largeur) s'y appliquent sans
   qu'une ligne d'ici ait à le savoir.
   Corollaire : on n'AJOUTE rien. Une première maquette y avait glissé un bloc
   « Dans ton cercle » — « ça n'existe pas sur les fiches actuelles et c'est pas
   nécessaire ». Ce qui n'est pas sur `viewMovie` / `viewShow` n'est pas ici.

   LES TROIS BOUTONS DU BAS DISPARAISSENT. « les 3 boutons du bas sont moches,
   fais la fiche normale avec la possibilité de fermer la fiche, c'est tout. »
   Il reste une croix en haut à droite ; la poignée qu'on tire et l'appui à côté
   existaient déjà et restent — les trois gestes cohabitent.
   CE QUE ÇA COÛTE, dit une fois : « C'est celui-là » et « Revenir au duel » ne
   manquent pas (on referme, on touche la jaquette), mais « Je ne l'ai pas vu »
   n'a AUCUN équivalent — c'était le seul geste qui retirait un titre du paquet
   en cours de partie, « Je ne sais pas / les deux » passe la paire sans récuser
   le titre. — MISE À JOUR DU 11/08/2026 : ce paragraphe décrivait l'état du
   02/08. Le geste est REVENU dans cette feuille avec RETOUR-02 point 6, en une
   ligne discrète tout en bas plutôt qu'en gros bouton. `duelPasVu` a donc bien
   un appelant, et c'est ici. Corrigé en relecture.

   CHAQUE ⓘ OUVRE SON TITRE, et plus par un index. La version précédente avait
   besoin de `duel.paire.indexOf(t)` pour son bouton « C'est celui-là » ; le
   bouton parti, l'index l'est aussi. Le titre est retrouvé par sa clé
   media+id, celle-là même que `carteDuel` pose sur la jaquette qu'on regarde :
   il n'existe plus de chemin par lequel les deux jaquettes pourraient se
   croiser.
--------------------------------------------------------------------------- */
function ficheDuel(media, id){
  const t = (duel.paire || []).find(x => x.media === media && String(x.id) === String(id));
  if(!t) return;
  const tv = media === 'tv';
  const k = media+':'+id;
  duel19Ouverte = k;

  /* UN IDENTIFIANT TMDB EST UNE SUITE DE CHIFFRES, et on le vérifie avant de
     s'en servir. Deux raisons, et la première est un défaut déjà payé une fois :
     `zoneCasting` et `zoneRecos` (app-05) posent la clé NUE dans leur attribut
     `id` — la fiche ne s'en émeut pas, ses identifiants viennent de TMDB, mais
     la feuille du duel a son test là-dessus (« la fiche ⓘ d'un duel n'écrit
     aucun identifiant brut dans la page »), et app-05 est hors du périmètre de
     ce point. La seconde : les trois zones lancent un appel réseau sur un chemin
     bâti avec l'identifiant, qu'il vaut mieux ne pas fabriquer.
     Tout ce qui n'est pas une suite de chiffres sort d'une sauvegarde abîmée ;
     une fiche sans casting vaut mieux qu'un attribut inventé. Le même contrôle
     autorise à poser le nombre nu dans les `onclick` d'action. */
  const num = /^[0-9]+$/.test(String(id)) ? String(id) : '';

  /* La bibliothèque d'abord, TMDB seulement pour ce qu'elle n'a pas : voir
     `detailDuel`. Les deux formes sont ramenées ici aux six informations que
     l'en-tête de la fiche affiche, pour n'écrire l'en-tête QU'UNE FOIS. */
  const o = tv ? db.shows[id] : db.movies[id];
  const d = o ? null : detailDuel(media, id);
  const titre   = (o ? (tv ? o.name : o.title) : (d ? (tv ? d.name : d.title) : '')) || t.nom || '';
  const fond    = o ? o.backdrop : (d ? d.backdrop_path : null);
  const affiche = o ? o.poster   : (d ? d.poster_path   : t.affiche);
  const sortie  = o ? (tv ? o.first : o.date) : (d ? (tv ? d.first_air_date : d.release_date) : t.date);
  const note    = o ? o.note : (d ? d.vote_average : null);
  const genres  = o ? (o.genres || []) : (d ? (d.genres || []).map(g => g.name) : []);
  const syn     = (o ? o.overview : (d ? d.overview : '')) || '';
  const duree   = o ? o.runtime : (d ? d.runtime : null);
  const saisons = o ? (o.seasons ? seasonNums(o, true).length : 0) : (d ? d.number_of_seasons : 0);
  const chaine  = o ? o.network : (d && d.networks && d.networks[0] ? d.networks[0].name : '');
  const etat    = o ? o.status : (d ? d.status : '');

  /* La ligne sous le titre, telle que les fiches l'écrivent : `viewMovie` pose
     « année · durée », `viewShow` « année · chaîne · pastille d'état ». Les
     saisons s'y ajoutent parce que le contenu arrêté le 02/08 les nomme
     explicitement — sur la fiche série elles vivent dans le bloc `stats`, qui
     ne fait pas partie des blocs repris ici. */
  const an = sortie ? year(sortie) : '';
  let ligne = esc(an);
  if(tv){
    if(saisons) ligne += ' · '+saisons+' saison'+(saisons > 1 ? 's' : '');
    if(chaine) ligne += ' · '+esc(chaine);
    if(etat) ligne += ' · <span class="badge '+(etat === 'Ended' || etat === 'Canceled' ? 'end' : 'live')+'">'+
      esc(etat === 'Ended' ? 'Terminée' : etat === 'Canceled' ? 'Annulée' : 'En cours')+'</span>';
  } else if(duree) ligne += ' · '+duree+' min';

  /* L'ACTION PRINCIPALE, reprise de la fiche qui correspond à l'état du titre,
     et JAMAIS une qui change d'écran : `addOrOpenShow` (app-04) termine par un
     `go('show')`, elle quitterait le duel — elle est donc écartée, et une série
     absente de la bibliothèque n'a pas de bouton ici. C'est le seul manque, et
     il est préférable à une sortie qu'on n'a pas demandée.
     Chaque action est suivie d'un `ficheDuel(...)` : l'action redessine l'écran
     du duel, derrière, mais rien ne redessine la feuille — sans ce rappel, le
     bouton resterait à « Marquer comme vu » après qu'on l'a touché. */
  const revenir = ';ficheDuel(\''+escJs(media)+'\',\''+escJs(String(id))+'\')';
  let actions = '';
  if(num && !tv){
    const m = db.movies[id];
    if(m) actions = '<button class="btn block" style="'+(m.seen ? 'background:var(--ok);color:#08130d' : '')+
        '" onclick="toggleMovie('+num+')'+revenir+'">'+
        I.check+(m.seen ? (dateVue(m.watchedAt) ? ' Vu le '+dateVue(m.watchedAt) : ' Vu') : ' Marquer comme vu')+'</button>';
    /* Un film hors bibliothèque : `marquerFilmVu` l'ajoute ET pose la question
       « tu as aimé ? » (lot A) — le même chemin que depuis un aperçu. Pas de
       rappel de la feuille : l'ajout est asynchrone, le redessin arriverait
       avant lui. Le toast de `addMovie` fait l'accusé de réception. */
    else actions = '<button class="btn block" onclick="marquerFilmVu('+num+')">'+
        I.check+' Marquer comme vu</button>';
  } else if(num && tv){
    const s = db.shows[id], nx = s ? nextToWatch(s) : null;
    if(s && nx && !s.pause) actions = '<button class="btn block" onclick="quickWatch('+num+')'+revenir+'">'+
        I.check+' Marquer '+codeEp(nx.s, nx.e)+' comme vu</button>';
  }

  openSheet(
    /* La croix. Barre de hauteur nulle et collante : elle ne pousse rien vers le
       bas et reste en vue quand la fiche défile — la feuille atteint son plafond
       (816 px mesurés) et défile toujours. */
    '<div class="du19barre"><button class="iconbtn du19x" onclick="closeSheet()" '+
      'aria-label="Fermer la fiche">'+I.close+'</button></div>'+
    /* Le conteneur annule le retrait latéral de la feuille : les blocs de la
       fiche posent leurs propres 16 px, et sans cela ils les paieraient deux
       fois — l'image d'ambiance la première, qui est pleine largeur. */
    '<div class="du19fiche">'+
      '<div class="hero">'+(srcImage(fond, 'w780') ? '<img src="'+srcImage(fond, 'w780')+'" alt="">' : '')+'</div>'+
      '<div class="dhead">'+posterEl(affiche, 'w342', '', titre)+
        '<div class="dmeta">'+
          '<h2>'+esc(titre)+'</h2>'+
          '<div class="small muted">'+ligne+'</div>'+
          (note ? '<div style="margin-top:6px"><span class="note">'+I.star+(Math.round(note*10)/10)+'</span></div>' : '')+
          /* POINT 3 — tous les genres, le principal en tête, par la SEULE
             fonction de tri des genres de l'app (`genresOrdonnes`, app-04).
             Elle est appelée ici pour la même raison que sur les trois fiches :
             une seconde version de la règle serait une divergence de plus. */
          /* POINT 16 — et le libellé français par-dessus le tri : la fiche du
             duel affichait « Action & Adventure · Sci-Fi & Fantasy » sur toute
             série. On traduit ce qu'on montre, pas ce qu'on garde. */
          '<div class="small muted" style="margin-top:6px">'+
            esc(genresOrdonnes(genres).map(n =>
              (typeof libelleGenre === 'function') ? libelleGenre(n) : n).join(' · '))+'</div>'+
        '</div></div>'+
      /* POINT 9 — la ligne pleine largeur, entre le bloc du titre et la rangée
         d'actions. Troisième argument à `true` : c'est la variante de la fiche,
         et la feuille du duel est une copie de la fiche. */
      zoneBande(media, id, true)+
      (actions ? '<div class="actions">'+actions+'</div>' : '')+
      /* POINT 21 — le bloc d'état « À voir », rendu par la même fonction que les
         trois fiches. Elle décide seule de s'afficher : rien à répéter ici. */
      blocAVoir(media, id)+
      /* `esc` protège la SOURCE de l'identifiant ; le parseur redécode
         l'attribut, si bien que le nœud porte la clé brute. Ne pas « corriger »
         l'autre bout. Le bloc est écrit même vide — la fiche est repeinte à
         l'arrivée du synopsis, et l'emplacement reste retrouvable. */
      (syn ? '<div class="sectitle">Synopsis</div>' : '')+
      '<div id="syn-'+media+':'+esc(String(id))+'" class="overview"'+
        (syn ? ' style="margin-top:0"' : '')+'>'+esc(syn)+'</div>'+
      (num ? blocPlateformes(media, id) : '')+
      (num ? zoneCasting(media, id) : '')+
      (num ? zoneRecos(media, id) : '')+
      /* RETOUR-02 POINT 6 (11/08/2026) — « JE NE L'AI PAS VU », ICI ET NULLE
         PART AILLEURS.

         Les deux boutons « 🚫 Pas vu — {titre} » ont quitté l'écran de duel :
         ils l'encombraient. Le geste, lui, ne disparaît pas — `duelPasVu` a
         déjà été rendue orpheline une fois (point 19 du 02/08) et le
         commentaire posé au-dessus d'elle a servi de rappel pendant huit jours.
         Une seconde fois serait une habitude.

         SA PLACE EST ICI, et c'est même mieux qu'avant : on ouvre la fiche
         précisément parce qu'on hésite, et c'est en la lisant qu'on se dit
         « en fait je ne l'ai jamais vu ». Plus besoin de deux boutons nommés
         pour lever l'ambiguïté — la feuille ne parle que d'un titre.

         EN BAS, ET DISCRÈTE. Ce n'est pas l'action principale de la fiche : on
         vient y lire, pas y renoncer. Elle est donc la dernière ligne, en
         retrait, sous les recommandations. La réversibilité est intacte — le
         titre part dans « Titres écartés » de Mes goûts et se reprend (§6.2) —
         et `duelPasVu` referme la feuille elle-même. Le duel n'est PAS compté :
         elle appelle `duelSuivant`, pas `appliquerVote`.

         ELLE NE S'AFFICHE QUE PENDANT UN DUEL. La garde est légère parce que
         la feuille l'est déjà : `ficheDuel` sort à sa deuxième ligne si le
         titre n'est pas dans `duel.paire`. On ajoute `duel.actif` pour dire
         l'intention plutôt que de s'en remettre à une garde située ailleurs —
         proposer d'écarter un titre d'un paquet qui n'existe pas serait une
         commande qui ne fait rien. */
      (duel.actif
        ? '<button class="du19pasvu" onclick="duelPasVu(\''+media+'\',\''+
            escJs(String(id))+'\')">Je ne l\'ai pas vu</button>'
        : '')+
    '</div>');
}

/* ---------------------------------------------------------------------------
   POINT 1 (02/08) — LE CLASSEMENT, SOUS LE PODIUM ET DANS MES GOÛTS

   Adrien : « en dessous je veux le classement de mes séries de 1 à 10 avec
   possibilité d'allonger la liste ». L'écran de résultat s'arrêtait à trois
   affiches médaillées et laissait la moitié basse vide.

   IL N'Y A RIEN À CALCULER. Depuis le lot R1, chaque titre porte son score en
   permanence dans `db.classement`, `db.podium` n'est qu'une projection des dix
   premiers, et `classementTrie` rend déjà le classement complet et ordonné. On
   jetait à l'affichage un travail qu'on garde déjà en base.

   DEUX ÉCRANS, ET ILS NE MONTRENT PAS LA MÊME CHOSE — c'est le cœur de ce qui
   a été tranché le 02/08 :

   · Sur LE RÉSULTAT DU DUEL, la liste commence à 4 (le podium au-dessus est une
     image, pas une ligne : le redire ferait doublon), elle se place APRÈS les
     deux boutons, et les titres pas encore départagés n'y figurent pas — on
     vient de jouer, on regarde ce qu'on a gagné, pas ce qui reste à faire.

   · Dans MES GOÛTS, la liste part de 1 (plus de podium à ménager), une puce par
     famille, et les non-départagés sont EN FIN DE LISTE, grisés, sans rang, avec
     ce qui leur manque. C'est là qu'ils ont un sens : on est venu voir son
     classement, donc on est prêt à voir ce qui l'empêche d'être complet.

   POURQUOI APRÈS LES BOUTONS, ET C'EST UNE MESURE QUI L'A DÉCIDÉ. Placée avant,
   la liste repousse « Encore 10 duels » et « Continuer → » de 474 px à 1 106 px,
   soit hors de l'écran. Or « Continuer → » est la sortie du parcours, celle qui
   mène à « Encore une chose », l'écran qui récolte les 👍/👎. Un bouton qu'on ne
   voit plus est une étape qu'on ne fait plus.
--------------------------------------------------------------------------- */
/* « De 1 à 10 », mot pour mot. Et le même pas pour chaque « Voir les N
   suivants » : la liste s'allonge d'une longueur d'écran à la fois. */
const CL_JUSQUA = 10;
const CL_PAS = 10;

/* Les titres d'une famille, rangés par identifiant. Le classement ne porte que
   des identifiants et des scores : l'affiche, le nom et l'année se retrouvent
   ici. Les graines d'amorçage passent par `titresEligiblesDuel`, donc elles y
   sont aussi — un classement amputé de ses graines aurait des trous sans
   raison lisible. */
function titresParIdDuel(fam){
  const parId = {};
  titresEligiblesDuel(fam).forEach(t=>{ parId[String(t.id)] = t; });
  return parId;
}
/* Le classement complet d'une famille, du meilleur au moins bon, en objets
   affichables. Un titre classé jadis puis sorti du jeu (passé 👎, retiré de la
   bibliothèque) n'a plus d'objet : il disparaît de la liste au lieu d'y laisser
   une ligne vide. */
function classementDuel(fam){
  const parId = titresParIdDuel(fam);
  return classementTrie(fam).map(id => parId[id]).filter(Boolean);
}
/* Ce qui attend encore. `classementTrie` filtre à `DUEL_MINI_N` duels joués —
   on reprend LA MÊME constante plutôt que d'en réécrire une seconde, sans quoi
   les deux listes finiraient par se recouvrir ou laisser un trou. Les plus
   proches du seuil d'abord : c'est l'ordre dans lequel on peut agir. */
function attenteClassement(fam){
  return titresEligiblesDuel(fam)
    .filter(t => duelsJoues(fam, t.id) < DUEL_MINI_N)
    .sort((a,b)=> duelsJoues(fam, b.id) - duelsJoues(fam, a.id) ||
                  (a.nom < b.nom ? -1 : a.nom > b.nom ? 1 : 0));
}
/* UNE LIGNE. Le rang, la jaquette, le titre, et SON NOMBRE DE DUELS JOUÉS.
   Ce dernier n'est pas décoratif : sans lui on ne sait pas si un titre est 4ᵉ
   parce qu'il a gagné souvent ou parce qu'il a joué une fois. C'est ce qui rend
   le rang crédible.
   L'affiche est demandée en w154 : à 38 × 57 px à l'écran, un w342 est presque
   dix fois trop gros en pixels (constat A5-4). */
function ligneClassement(t, rang, sous, gris){
  return '<button class="cl1lig'+(gris ? ' cl1gris' : '')+'" '+
      'onclick="ouvrirApercuDuel(\''+t.media+'\',\''+escJs(String(t.id))+'\')">'+
    '<span class="cl1rang">'+esc(rang)+'</span>'+
    affDuel(t, 'cl1aff', 'w154')+
    '<span class="cl1txt"><b>'+esc(t.nom)+'</b><span>'+esc(sous)+'</span></span>'+
  '</button>';
}
const ditDuels = n => n + ' duel' + (n > 1 ? 's' : '') + ' joué' + (n > 1 ? 's' : '');
/* « 2 duels · encore 1 », ou « jamais joué ». On dit ce qui manque, pas
   seulement qu'il manque quelque chose. */
function ditAttente(n){
  return n ? n + ' duel' + (n > 1 ? 's' : '') + ' · encore ' + (DUEL_MINI_N - n)
           : 'jamais joué';
}
/* Le bouton d'allongement, commun aux trois listes. Il annonce COMBIEN il va
   ouvrir, pas « voir plus » : on sait ce qu'on demande avant de le demander. */
function boutonPlusClassement(reste, appel){
  if(reste <= 0) return '';
  const n = Math.min(CL_PAS, reste);
  return '<div class="cl1plus"><button class="btn ghost block" onclick="'+appel+'">'+
    (n > 1 ? 'Voir les '+n+' suivants' : 'Voir le suivant')+'</button></div>';
}

/* B8 (09/08) — LE TOTAL SE COMPTE, IL NE S'ADDITIONNE PLUS. L'écran affichait
   `l.length + 3` : le nombre de lignes sous le podium, PLUS trois, le `+3`
   supposant que les trois médailles ont chacune leurs `DUEL_MINI_N` duels. Or
   `projeterPodium` complète délibérément la projection avec l'ANCIEN podium —
   médailles comprises — pour ne pas le vider à la première partie : un titre
   hérité peut donc y figurer avec zéro duel, et le total annonçait jusqu'à
   trois titres départagés de plus qu'il n'y en avait.
   On dérive maintenant le total d'UN SEUL ensemble, celui de `classementDuel`
   (les titres à `DUEL_MINI_N` duels au moins, podium inclus), au lieu
   d'additionner deux ensembles qui se recoupent. Fonction séparée parce
   qu'elle est le cas de test. */
function totalDepartages(fam){ return classementDuel(fam).length; }
const ditDepartages = n =>
  n > 1 ? n + ' titres départagés' : n + ' titre départagé';

/* ---------- Sur l'écran de résultat ---------- */
function allongerClassement(){ duel.montre += CL_PAS; render(); }
function blocClassementDuel(){
  /* Podium vide = aucun titre n'a encore ses trois duels, et `ecranDuelResultat`
     l'explique déjà en toutes lettres juste au-dessus. Une liste de rangs
     par-dessus cette phrase la contredirait. */
  if(!duel.podiumPret) return '';
  /* Les trois qui sont déjà en affiche sortent de la liste — on les retire PAR
     IDENTIFIANT et non en coupant les trois premiers : `projeterPodium` complète
     la projection avec l'ancien podium, les deux ordres peuvent donc différer,
     et couper à l'aveugle ferait réapparaître une médaille en quatrième ligne. */
  const haut = {};
  (duel.classe || []).slice(0, 3).forEach(t=>{ haut[String(t.id)] = 1; });
  /* B8 — UN SEUL ensemble : celui des titres réellement départagés. La liste
     affichée en dessous n'en est qu'une vue (podium retiré), et le total est
     `totalDepartages` — la fonction que le test éprouve, appelée ici pour de
     bon : un total que l'écran recalculerait dans son coin ne serait protégé
     par rien. */
  const l = classementDuel(duel.famille).filter(t => !haut[String(t.id)]);
  if(!l.length) return '';
  const n = Math.max(0, Math.min(duel.montre, l.length));
  if(!n) return '';
  return '<div class="sectitle rowt">La suite du classement'+
      '<span class="cl1aide">'+ditDepartages(totalDepartages(duel.famille))+'</span></div>'+
    '<div class="cl1liste">'+l.slice(0, n).map((t, i)=>
      ligneClassement(t, i + 4, ditDuels(duelsJoues(duel.famille, t.id)), false)).join('')+
    '</div>'+
    boutonPlusClassement(l.length - n, 'allongerClassement()');
}

/* ---------- Dans Mes goûts ---------- */
/* `fam` — la puce choisie. `n` et `na` — combien de lignes sont ouvertes dans
   chacune des deux listes. DEUX compteurs et non un seul : Adrien a 383 films,
   dont la quasi-totalité n'a jamais été départagée. Une seule liste déroulée
   d'un bloc, c'est trois cents lignes grises sous un classement de douze. */
let clGouts = { fam:null, n:CL_JUSQUA, na:CL_PAS };
/* Une famille n'a de puce que si elle a quelque chose à classer. Sans ce
   filtre, « Films » s'afficherait vide chez quelqu'un qui n'a joué que ses
   animés — un onglet qui ne mène à rien passe pour cassé. */
function famillesClassement(){
  return DUEL_FAMILLES.filter(f => classementTrie(f.cle).length);
}
function famClassementCourante(fams){
  if(clGouts.fam && fams.some(f => f.cle === clGouts.fam)) return clGouts.fam;
  return fams[0].cle;
}
function choisirFamClassement(cle){
  /* Changer de famille remet les deux listes à leur longueur d'origine : garder
     la longueur de la précédente ouvrirait quarante lignes sur une famille
     qu'on découvre. */
  clGouts = { fam:cle, n:CL_JUSQUA, na:CL_PAS };
  render();
}
function allongerClassementGouts(quoi){
  if(quoi === 'attente') clGouts.na += CL_PAS; else clGouts.n += CL_PAS;
  render();
}
function blocClassementGouts(){
  const fams = famillesClassement();
  /* Rien de départagé nulle part : la carte d'invitation au duel, juste
     au-dessus, dit déjà tout ce qu'il y a à dire. */
  if(!fams.length) return '';
  const cle = famClassementCourante(fams);
  const f = DUEL_FAMILLES.find(x => x.cle === cle) || fams[0];
  const l = classementDuel(cle);
  const att = attenteClassement(cle);
  const total = l.length + att.length;

  let html = '<div class="sectitle">Mon classement</div>';
  /* Une puce par famille — chacune a son classement, et il n'y a aucune raison
     de mélanger des films et des animés dans un même ordre. Les puces ne
     s'affichent qu'à partir de deux familles : une seule puce, toujours
     allumée, ne se choisit pas. */
  if(fams.length > 1)
    html += '<div class="wrap" style="padding-top:0"><div class="chips cl1fams">'+
      fams.map(x=>'<button class="chip '+(x.cle === cle ? 'on' : '')+'" '+
        'aria-pressed="'+(x.cle === cle)+'" onclick="choisirFamClassement(\''+
        escJs(x.cle)+'\')">'+esc(x.nom.charAt(0).toUpperCase()+x.nom.slice(1))+
        '</button>').join('')+'</div></div>';

  /* L'EN-TÊTE DIT OÙ L'ON EN EST, et le bouton est JUSTE DESSOUS : voir ce qui
     manque donne envie de le combler. La phrase « il ne repart jamais de zéro »
     n'est pas une formule — c'est la promesse du lot R1, celle qui donne un
     sens à rejouer, et personne ne pouvait la vérifier avant cet écran. */
  html += '<div class="wrap" style="padding-top:0"><div class="card cl1tete">'+
    '<b>Ton classement des '+esc(f.nom)+'</b>'+
    '<p>'+l.length+' titre'+(l.length > 1 ? 's' : '')+' départagé'+
      (l.length > 1 ? 's' : '')+' sur '+total+'. Il se complète à chaque partie, '+
      'il ne repart jamais de zéro.</p>'+
    (famillesDuel().some(x => x.cle === cle)
      ? '<button class="btn cl1rejouer" onclick="ouvrirDuel(\''+escJs(cle)+'\')">'+
          'Départager mes '+esc(f.nom)+' →</button>'
      : '')+
  '</div></div>';

  /* LA LISTE PART DE 1 : plus de podium au-dessus à ménager, elle est la seule
     chose à l'écran. C'est la seule différence de fond avec l'écran de
     résultat, et elle tient à ce qui l'entoure. */
  const n = Math.min(clGouts.n, l.length);
  html += '<div class="cl1liste">'+l.slice(0, n).map((t, i)=>
      ligneClassement(t, i + 1, ditDuels(duelsJoues(cle, t.id)), false)).join('')+
    '</div>'+
    boutonPlusClassement(l.length - n, 'allongerClassementGouts()');

  /* LES NON-DÉPARTAGÉS, EN FIN DE LISTE. Grisés, sans rang, avec ce qui leur
     manque. Ils n'ont RIEN à faire sur l'écran de résultat — c'est la même
     donnée, et elle ne dit pas la même chose selon l'endroit où on la lit. */
  if(att.length){
    const na = Math.min(clGouts.na, att.length);
    html += '<div class="sectitle">Pas encore départagés</div>'+
      '<div class="wrap" style="padding-top:0"><div class="small muted">'+
        'Un titre entre au classement à partir de '+DUEL_MINI_N+' duels joués. '+
        'Ceux-là attendent encore.</div></div>'+
      '<div class="cl1liste">'+att.slice(0, na).map(t=>
        ligneClassement(t, '—', ditAttente(duelsJoues(cle, t.id)), true)).join('')+
      '</div>'+
      boutonPlusClassement(att.length - na, 'allongerClassementGouts(\'attente\')');
  }
  return html;
}

/* Le résultat. Deux blocs, deux fonctions : le podium, c'est la fierté ; les
   cinq titres, c'est la preuve que l'effort a changé quelque chose. Et une
   note qui explique le gain en UNE phrase — c'est elle qui donne envie de
   rejouer, pas le podium. */
const RANGS = ['🥇','🥈','🥉'];
function ecranDuelResultat(){
  const trois = (duel.classe || []).slice(0, 3);
  /* PAS `trois[0]`, mais le titre dont la rangée de suggestions part réellement
     — `terminerDuel` l'a vérifié auprès de `departJeuRech`. Vaut `null` quand
     la promesse ne tient pas, et le bloc entier disparaît alors. */
  const tete = duel.tete;
  const nomFam = (DUEL_FAMILLES.find(f => f.cle === duel.famille) || {}).nom || 'titres';
  let html = '<div class="dres">'+
    '<div class="dfete">🏆</div>'+
    '<div class="drtitre">Ton podium</div>'+
    '<div class="drsous">D\'après tes '+duel.faits+' duel'+(duel.faits>1?'s':'')+'</div>'+
    /* SPEC-06 §4.3 — la jauge est demandée à TROIS endroits : la carte du
       profil, le résultat du duel du jour, et ICI, « l'écran de résultat de
       session existant ». Ce troisième manquait — relevé en relecture. */
    ((typeof jaugeDuelHtml === 'function') ? jaugeDuelHtml(duel.famille) : '');
  /* Le n°1 au milieu et plus haut : un podium se lit d'un coup d'œil, pas en
     lisant les médailles une par une. */
  const ordre = trois.length >= 3 ? [trois[1], trois[0], trois[2]]
              : trois.length === 2 ? [trois[1], trois[0]] : trois;
  html += '<div class="dpodium">'+ordre.map(t=>{
    const r = trois.indexOf(t);
    return '<div class="dpod'+(r === 0 ? ' un' : '')+'">'+
      '<div class="drang">'+RANGS[r]+'</div>'+
      affDuel(t, 'dpaff')+
      '<div class="dpnom">'+esc(t.nom)+'</div></div>';
  }).join('')+'</div>';

  if(tete){
    html += '<div class="sectitle">Ce que ça change tout de suite</div>';
    if(duel.sugg === 'attente')
      html += '<div class="wrap" style="padding-top:0"><span class="spin"></span></div>';
    else if((duel.sugg || []).length)
      html += '<div class="drail" data-rail="duelsugg">'+duel.sugg.map(x=>
        '<button class="djq" onclick="ouvrirApercuDuel(\''+x.media+'\','+x.id+')">'+
          affDuel({ affiche:x.affiche, nom:x.nom }, 'djqaff')+
          '<span class="djqnom">'+esc(x.nom)+'</span></button>').join('')+'</div>';
    /* SPEC-04 + R5 — DEUX CORRECTIONS DANS UNE SEULE PHRASE, et la seconde
       n'était dans aucun rapport.
       1. La rangée promise s'appelle désormais « Parce que tu as aimé X »
          (§1 rangée 3). On promettait une rangée dont le nom n'existe plus.
       2. Elle ne « remplace la rotation au hasard » plus vraiment : depuis
          l'arbitrage R5, l'ancrage TOURNE chaque jour parmi les titres aimés et
          le podium. Promettre la permanence serait donc faux dès demain. On
          promet ce qui est vrai — que ça change tout de suite — et rien de plus.
          C'est la même règle que le §1.1 : l'app ne prétend jamais en savoir,
          ni en tenir, plus qu'elle n'en sait. */
    html += '<div class="wrap" style="padding-top:10px"><div class="card dnote">'+
      '<b>'+esc(tete.nom)+'</b> devient ton point de départ. Découvrir s\'ouvre '+
      'sur la rangée « Parce que tu as aimé '+esc(tete.nom)+' », dès maintenant.'+
      '</div></div>';
  }
  /* R1 · point 12 — « Continuer → » n'ouvre l'écran suivant que s'il a quelque
     chose à demander. Tout est déjà qualifié : le bouton dit « Terminer » et
     referme, plutôt que de mener à une page vide. */
  const reste = titresARattraper().length;
  html += '<div class="dcta">'+
      '<button class="btn ghost" onclick="rejouerDuel()">Encore '+DUEL_TAILLE+' duels</button>'+
      (reste
        ? '<button class="btn" onclick="ouvrirRattrapage()">Continuer →</button>'
        : '<button class="btn" onclick="fermerDuel()">Terminer</button>')+
    '</div>'+
    /* R1 · point 11 — on ne dit pas « ton podium est enregistré » tant qu'il est
       vide. Un titre y entre à partir de trois duels joués : les toutes
       premières parties construisent le classement avant de figer un podium, et
       il vaut mieux l'écrire que de laisser croire à un écran cassé. */
    '<div class="tiny muted center" style="margin-top:10px">'+
      (duel.podiumPret
        ? 'Ton podium '+esc(nomFam ? 'des '+nomFam : '')+' est enregistré.'
        : 'Tes duels sont enregistrés. Un titre entre au podium à partir de '+
          DUEL_MINI_N+' duels joués — encore quelques parties et il se figera.')+
    '</div>'+
    /* POINT 1 — LE CLASSEMENT, ICI ET PAS PLUS HAUT. Adrien : « je valide le
       classement après les boutons ». La mesure a tranché : au-dessus, les deux
       boutons passent de 474 à 1 106 px et sortent de l'écran. */
    blocClassementDuel()+
  '</div>';
  return html;
}
/* Quitter le duel pour ouvrir une fiche perdrait la session : on ferme
   proprement d'abord, et on garde le podium — il est déjà enregistré. */
function ouvrirApercuDuel(media, id){
  /* B7 (09/08) — ON PASSE PAR `oublierDuel`, JAMAIS PAR UNE RÉINITIALISATION
     NUE. Cette ligne réinitialisait `duel` SANS couper `duelVoteTimer` : c'est
     très exactement la configuration du défaut 1.2 de la relecture du 02/08 —
     un minuteur de vote qui retombe sur une session neuve applique un score Elo
     à la mauvaise paire, dans un classement permanent, que rien ne permet de
     corriger. Le défaut n'était que latent ici (l'aperçu ne se rouvre pas en
     320 ms), mais la configuration, elle, était identique.
     `oublierDuel` coupe le minuteur ET solde le vote en attente : le duel qu'on
     vient de choisir avant d'ouvrir la fiche est compté, au lieu d'être perdu.
     RÈGLE : toute remise à zéro de `duel` passe par `oublierDuel`, qui est le
     seul endroit où le minuteur est coupé. Contrôle :
       git grep -n "Object.assign({}, DUEL_VIDE"
     → trois lignes seulement : la déclaration initiale, `oublierDuel`, et
     `ouvrirDuel` (qui appelle `oublierDuel` juste avant). */
  oublierDuel();
  ui.preview = { id:id, type:media, loading:true, data:null, error:'' };
  go('preview', { id:id, type:media, from:'gouts' });
  /* Après le rendu : `loadPreview` redessine seul quand la réponse arrive, et
     il ne doit pas courir avant que l'écran existe. */
  if(typeof loadPreview === 'function') setTimeout(()=> loadPreview(id, media), 0);
}

function ecranRattrapage(){
  /* Pas de titre ici : l'en-tête porte déjà « Encore une chose », et le
     répéter à dix pixels de distance donne l'impression d'un écran cassé. */
  let html = '<div class="wrap"><div class="drsous" style="text-align:left;margin:0 0 6px">'+
    'Tant que tu es lancé : ceux-là, tu les as aimés&nbsp;?</div></div>';
  if(!duel.rattrapage.length){
    html += '<div class="empty"><p>Tout est déjà qualifié. Rien à faire ici.</p></div>';
  } else {
    html += '<div class="wrap" style="padding-top:0">'+duel.rattrapage.map(t=>{
      const v = avisDe(t.media, t.id), bof = estNeutre(t.media, t.id);
      /* POINT 2 (02/08) — 👍 · 🤷 · 👎, LE MÊME ORDRE QUE LA BARRE. Le libellé
         est 🤷 et non « Bof » ou « Sans avis » : mesuré, « Sans avis » prend
         78 px au lieu de 46 et ampute le titre de 134 à 102 px. Un même geste
         doit porter le même nom aux deux endroits.
         Les trois cibles gardent les 38 × 34 px de `.rpb` : le titre passe de
         208 à 164 px, ce qui tient. */
      const cible = (val, ic, on, lib)=>
        '<button class="rpb '+ic.cls+(on ? ' on' : '')+'" aria-pressed="'+(!!on)+'" '+
          'aria-label="'+lib+'" onclick="avisRattrapage(\''+t.media+'\',\''+
          escJs(String(t.id))+'\','+val+')">'+ic.txt+'</button>';
      return '<div class="rlig">'+
        affDuel(t, 'rlaff', 'w154')+
        '<div class="rli"><b>'+esc(t.nom)+'</b>'+
          (t.date ? '<span>'+esc(year(t.date))+'</span>' : '')+'</div>'+
        '<div class="rduo">'+
          cible(1,  { cls:'oui',    txt:'👍' }, v === 1,  'J’ai aimé')+
          cible(0,  { cls:'cl1bof', txt:'🤷' }, bof,      'Sans avis')+
          cible(-1, { cls:'non',    txt:'👎' }, v === -1, 'Je n’ai pas aimé')+
        '</div></div>';
    }).join('')+'</div>';
  }
  /* La phrase du bas disait « ce que tu ne touches pas reste non qualifié ».
     Elle reste vraie, mais elle ne suffit plus : il faut dire ce que fait le
     bouton du milieu, sinon on le prend pour un demi-👎. */
  html += '<div class="wrap"><div class="card dnote">Rien n\'est obligatoire. '+
      'Ce que tu ne touches pas reste simplement non qualifié. '+
      '<b>🤷</b> est une réponse&nbsp;: le titre ne pèse ni dans un sens ni dans '+
      'l\'autre, et on ne te le redemandera plus.</div></div>'+
    '<div class="dcta"><button class="btn block" onclick="fermerDuel()">Terminer</button></div>'+
    '<div style="height:24px"></div>';
  return html;
}

function ecranDuel(){
  const jour = duel.mode === 'jour';
  const t = duel.ecran === 'jeu'
    ? (jour ? '⚔ Le duel du jour'
            : (DUEL_FAMILLES.find(f => f.cle === duel.famille) || {}).titre || 'Le duel')
    : duel.ecran === 'resultat' ? (jour ? 'Duel du jour' : 'Le résultat') : 'Encore une chose';
  const compteur = (duel.ecran === 'jeu' && !jour)
    ? '<span class="dcompte">'+Math.min(duel.faits + 1, DUEL_TAILLE)+' / '+DUEL_TAILLE+'</span>'
    : '';
  let html = header(t, { right: compteur+
    '<button class="iconbtn" onclick="fermerDuel()" aria-label="Fermer">'+I.close+'</button>' });
  html += duel.ecran === 'jeu' ? ecranDuelJeu()
        : duel.ecran === 'resultat'
            ? ((jour && typeof ecranResultatDuelJour === 'function')
                 ? ecranResultatDuelJour() : ecranDuelResultat())
            : ecranRattrapage();
  return html;
}

/* La carte d'invitation, en tête de Mes goûts. Elle dit ce qu'il y a à gagner
   et combien il reste à faire, jamais « viens jouer ». */
function carteDuelGouts(){
  const prets = famillesDuel();
  if(!prets.length){
    /* On explique l'absence plutôt que de la taire : une fonctionnalité qui
       n'apparaît pas sans raison passe pour cassée. */
    return '<div class="wrap" style="padding-top:0"><div class="card dinvit">'+
      '<div class="ditit">🏆 Le duel</div>'+
      '<div class="tiny muted">Deux affiches, tu choisis celle que tu as préférée. '+
      'Il s\'ouvre famille par famille, à partir d\'une dizaine de titres vus '+
      'dans la même famille.</div></div></div>';
  }
  const lignes = prets.map(f=>{
    const n = nouveauxADepartager(f.cle);
    const rang = ((db.podium || {})[f.cle] || []).length;
    const dit = !rang ? 'Départage tes '+f.nom
              : n ? n+' nouveau'+(n>1?'x':'')+' titre'+(n>1?'s':'')+' à départager'
                  : 'Rejouer — ton podium est à jour';
    return '<button class="dfam" onclick="ouvrirDuel(\''+f.cle+'\')">'+
      '<span class="dfnom">'+esc(f.nom.charAt(0).toUpperCase()+f.nom.slice(1))+'</span>'+
      '<span class="dfdit">'+esc(dit)+'</span>'+
      '<i>'+I.caret+'</i></button>';
  }).join('');
  return '<div class="wrap" style="padding-top:0"><div class="card dinvit">'+
    '<div class="ditit">🏆 Le duel</div>'+
    '<div class="tiny muted" style="margin-bottom:10px">Deux affiches, tu choisis '+
      'celle que tu as préférée. Dix duels, une quarantaine de secondes.</div>'+
    lignes+'</div></div>';
}

/* La liste « Écartés ». Sans retour en arrière, on cesse de voter — c'est le
   second garde-fou du §1.5, et il n'existe que si cet écran existe. */
function blocEcartes(){
  const l = titresEcartes();
  if(!l.length) return '';
  return '<div class="sectitle">Titres écartés<span class="cnt">'+l.length+'</span></div>'+
    '<div class="wrap" style="padding-top:0">'+
      '<div class="small muted" style="margin-bottom:8px">Aucune suggestion n\'est '+
        'bâtie sur ces titres. Un appui les remet dans le jeu.</div>'+
      l.map(t=>'<div class="rlig">'+
        affDuel(t, 'rlaff', 'w154')+
        '<div class="rli"><b>'+esc(t.nom)+'</b><span>'+
          (t.pasVu ? '🚫 pas vu' : '👎 écarté')+'</span></div>'+
        '<button class="btn ghost mini" onclick="reprendreEcarte(\''+t.media+'\',\''+
          escJs(String(t.id))+'\')">Remettre</button>'+
      '</div>').join('')+
    '</div>';
}
/* SPEC-06 §6.2 — LA REPRISE SAIT DE QUOI ELLE REPREND. Deux gestes différents
   ont mené ici : un 👎, qu'on retire, et un « je ne l'ai pas vu », qui sort de
   `pasVus` et rend sa graine. Les traiter pareil laisserait l'un des deux
   irréversible en silence — c'est-à-dire le défaut qu'on vient de fermer. */
function reprendreEcarte(media, id){
  const c = media + ':' + String(id);
  const pv = (db.gouts && db.gouts.pasVus) || [];
  const i = pv.indexOf(c);
  if(i >= 0){
    pv.splice(i, 1);
    const sus = (db.gouts && db.gouts.grainesSuspendues) || [];
    const j = sus.findIndex(x => x && x.media === media && String(x.id) === String(id));
    if(j >= 0){
      if(!Array.isArray(db.gouts.graines)) db.gouts.graines = [];
      db.gouts.graines.push(sus[j]);
      sus.splice(j, 1);
      if(typeof oublierSuggestions === 'function') oublierSuggestions();
    }
    toucheGouts('pasVus','graines');
    toast('Remis dans le jeu');
    render();
    return;
  }
  retirerAvis(media, id);
  toast('Remis dans le jeu');
  render();
}

/* ---------------------------------------------------------------------------
   L'écran « Mes goûts »

   Proposé une fois après la création du compte, avec un bouton « Passer » bien
   visible : ne rien remplir laisse le mode automatique, qui fonctionne déjà.
   Le même écran vit dans les réglages, pour le jour où l'on veut reprendre
   la main. Trois réglages seulement : ce qu'on aime, ce qu'on ne veut pas
   voir, et les acteurs qu'on suit.
--------------------------------------------------------------------------- */

/* `ouvert` et `yAvant` : RETOUR-02 point 8, la recherche plein écran. */
let rechActeur = { q:'', res:null, occupe:false, seq:0, ouvert:false, yAvant:0 };
/* Une seule tentative de chargement des genres par session : sans ce verrou,
   un écran sans genres se redessinait à l'infini. */
let goutsGenresDemandes = false;
/* POINT 11 — LA FAMILLE AFFICHÉE DANS LE BLOC DES GENRES. Une seule liste à la
   fois : trois blocs de cases empilés referaient exactement le formulaire que
   le point 5 vient de démonter. Les puces sont les mêmes que celles de la
   Recherche et du classement, et l'état ne survit pas au rechargement — c'est
   un point de vue sur une liste, pas un réglage. */
let goutFam = 'film';
function choisirGoutFam(cle){
  if(GOUT_FAMILLES.indexOf(cle) < 0) return;
  goutFam = cle;
  render();
}

/* Tous les genres connus, séries et films confondus, sans doublon de nom. */
/* Tous les genres connus, séries et films confondus — pour la liste des
   exclusions, qui reste UNIQUE (« jamais d'horreur » ne se dit pas par famille).

   POINT 8 DES RETOURS v85, ICI AUSSI. La fusion se faisait sur le nom brut :
   « Action » et « Action & Adventure » donnaient DEUX puces côte à côte pour un
   seul genre, et cocher l'une laissait l'autre éteinte. Le dédoublonnage se
   fait maintenant sur le nom CANONIQUE (`genreCanon`, app-04), qui ramène les
   trois libellés de séries ayant un jumeau film sur ce dernier. Restent les
   quatre qui n'existent vraiment que côté séries — News, Reality, Soap, Talk —
   et `libelleGenre` leur donne un nom français à l'affichage. */
function tousLesGenres(){
  const vus = {}, out = [];
  ['tv','movie'].forEach(m=>{
    (genresTMDB[m]||[]).forEach(g=>{
      const c = (typeof genreCanon === 'function') ? genreCanon(g.nom) : g.nom;
      if(vus[c]) return;
      vus[c] = 1; out.push(c);
    });
  });
  return out.sort((a,b)=>a.localeCompare(b,'fr'));
}

/* POINT 11 — LES GENRES PROPOSÉS POUR UNE FAMILLE.
   Films et séries lisent leur propre taxonomie chez TMDB : c'est toute l'idée
   du point, la liste des séries ne doit plus être la liste des films traduite
   à la volée. `genreUtile` (app-04) n'a rien à retirer ici — elle ne vide que
   la famille « animés », qui ne propose justement pas de genres TMDB — mais
   elle est appelée quand même, pour que le jour où quelqu'un branchera des
   genres TMDB sur les animés, la mesure du 02/08 s'applique toute seule. */
function genresProposes(famille){
  if(famille === 'anime') return sousGenresAnime().map(s => s.id);
  const media = mediaFamilleGout(famille);
  return (genresTMDB[media]||[])
    .map(g => g.nom)
    .filter(n => typeof genreUtile !== 'function' || genreUtile(n, famille))
    .sort((a,b)=>a.localeCompare(b,'fr'));
}

/* Le libellé affiché d'une entrée, selon la famille. Les animés affichent le
   mot de `RECH_ANIMES` (« shōnen »), les deux autres passent par `libelleGenre`
   (POINT 16) : on traduit ce qu'on AFFICHE, jamais ce qu'on enregistre. */
function libGoutGenre(famille, val){
  if(famille === 'anime'){
    const s = sousGenresAnime().find(x => x.id === val);
    return s ? s.mot : val;
  }
  return (typeof libelleGenre === 'function') ? libelleGenre(val) : val;
}

/* La liste d'une famille, prête à être modifiée. Elle est matérialisée au
   premier appui : tant que la migration n'a pas tourné, `genresDeclares` rend
   l'ancienne clé traduite, et pousser dans un tableau vide aurait fait
   disparaître d'un coup tout ce que la personne voyait coché à l'écran. */
function listeGoutFam(famille){
  const g = db.gouts;
  if(!g.genresFam || typeof g.genresFam !== 'object' || Array.isArray(g.genresFam))
    g.genresFam = {};
  if(!Array.isArray(g.genresFam[famille])) g.genresFam[famille] = [];
  if(!g.genresFam[famille].length) g.genresFam[famille] = genresDeclares(famille);
  return g.genresFam[famille];
}

function bascGoutFamGenre(famille, val){
  const l = listeGoutFam(famille);
  const i = l.indexOf(val);
  if(i >= 0) l.splice(i,1); else { l.push(val); retirerExclu(val); }
  oublierSuggestions(); toucheGouts('genres'); render();
}
/* Une exclusion vaut pour les trois familles et pour les deux taxonomies : on
   la pose donc sur le nom CANONIQUE et on retire le genre de la liste aimée de
   chaque famille — aimer et écarter à la fois n'a pas de sens, et ça n'en a pas
   davantage quand les deux affirmations vivent dans deux listes différentes. */
function bascGoutExclu(nom){
  const g = db.gouts;
  if(estGenreExclu(nom)) retirerExclu(nom);
  else {
    g.exclus.push(nom);
    GOUT_FAMILLES.forEach(f=>{
      const l = listeGoutFam(f);
      [nom, nomGenreFilm(nom), nomGenreSerie(nom)].forEach(v=>{
        const j = v ? l.indexOf(v) : -1;
        if(j >= 0) l.splice(j,1);
      });
    });
  }
  oublierSuggestions(); toucheGouts('genres'); render();
}
/* « Écarté » se lit sur le nom canonique : une base d'avant le point 11 peut
   contenir « Action & Adventure » là où la puce dit maintenant « Action », et
   une puce qui ne se rallume pas passe pour un réglage perdu. */
/* B1 (09/08) — LA FORME CANONIQUE D'UN GENRE ÉCARTÉ, EN UN SEUL ENDROIT.
   `genreCanon` (app-04) ne connaît que TROIS paires ; la quatrième — Kids →
   Familial — vit dans `INSC_GENRE_TV` (app-13) et n'est lue que par
   `nomGenreFilm`. Écarter « Familial » laissait donc « Kids » dans le profil
   séries, et la rangée partait quand même : le symptôme exact de B1, sur ce
   genre-là.
   `nomGenreFilm` rend une chaîne VIDE sur les genres qui n'existent que côté
   séries (News, Reality, Soap, Talk) : ceux-là n'ont pas de forme canonique, on
   les compare donc à eux-mêmes. D'où le repli.
   Cette fonction est le chemin unique de la COMPARAISON AUX GENRES ÉCARTÉS :
   `genresDeFamille`, `genresRetenus`, `genresParTaux`, `moteurHabitude` et
   `genreDuTaux` passent tous par `estGenreExclu`.
   Elle n'est pas la seule canonisation du fichier, et il ne faut pas le croire :
   `genreDuTaux` fond aussi les familles avec `genreCanon` (regrouper deux
   libellés d'un même genre n'est pas comparer à une consigne), et le tamis final
   `tamiser` résout les genres écartés en IDENTIFIANTS TMDB via `genreParNom`,
   qui s'appuie sur `genreCanon` seul — il ne rattrape donc pas la paire
   Kids/Familial. Défaut antérieur à ce lot, laissé tel quel faute d'être dans
   son périmètre ; écrit ici pour que personne ne le croie déjà traité. */
function genreExclusCanon(nom){
  const f = (typeof nomGenreFilm === 'function') ? nomGenreFilm(nom) : '';
  if(f) return f;
  return (typeof genreCanon === 'function') ? genreCanon(nom) : nom;
}
function estGenreExclu(nom){
  const c = genreExclusCanon(nom);
  return ((db.gouts && db.gouts.exclus) || []).some(x => genreExclusCanon(x) === c);
}
function retirerExclu(nom){
  const g = db.gouts;
  const c = genreExclusCanon(nom);
  g.exclus = (g.exclus||[]).filter(x => genreExclusCanon(x) !== c);
}
function retirerActeur(id){
  db.gouts.acteurs = db.gouts.acteurs.filter(a=>String(a.id) !== String(id));
  oublierSuggestions(); toucheGouts('acteurs'); render();
}
/* RETOUR-02 POINT 8 — EN PLEIN ÉCRAN, ON RESTE, ET ON LE MONTRE.

   DÉCISION D'ADRIEN DU 11/08/2026 — AMENDEMENT AU CAHIER. RETOUR-02 point 8
   écrivait « à la sélection OU à l'annulation, l'écran Mes goûts revient ». Ma
   première livraison faisait déjà l'inverse — rester en plein écran pour
   enchaîner les ajouts — sans que ce soit arbitré, et surtout SANS AUCUN RETOUR
   VISIBLE : la relecture a mesuré `db.gouts.acteurs.length` à 1 et zéro `.lact`
   à l'écran, aucun toast. L'ajout était bien enregistré et rien ne le disait.
   Sur ce point précis, c'était moins bon qu'avant le lot.

   Le cahier est amendé ainsi, et ce n'est plus un écart :
     ① le « + » de la ligne devient « ✓ » — et il le reste, un acteur déjà suivi
        n'est plus proposé à l'ajout ;
     ② l'acteur apparaît AUSSITÔT en tête, sous le champ, dans la liste des
        suivis ;
     ③ le champ se vide pour enchaîner — sans effacer les résultats, sinon le ✓
        du ① ne se verrait jamais.
   « Terminé » ou l'annulation ferment le plein écran et rendent Mes goûts à
   jour. Le critère « au moins 4 résultats visibles clavier ouvert » tient.

   Le focus n'est pas repris : on ne réécrit pas l'`<input>`, on met seulement
   sa `value` à vide — le clavier reste levé, prêt pour le nom suivant. */
function ajouterActeur(id, nom){
  if(db.gouts.acteurs.some(a=>String(a.id) === String(id))) return;
  db.gouts.acteurs.push({ id:id, nom:nom });
  oublierSuggestions(); toucheGouts('acteurs');
  if(!rechActeur.ouvert){
    /* En place (l'écran n'est pas ouvert) : comportement d'avant le lot. */
    rechActeur = Object.assign(rechActeur, { q:'', res:null, occupe:false });
    return render();
  }
  rechActeur.q = '';                       // ③ prêt pour le suivant
  const i = document.getElementById('qact');
  if(i) i.value = '';                      // sans réécrire le champ : le clavier reste
  peindreActeurs();                        // ① et ② d'un seul repeint
}

/* ===========================================================================
   RETOUR-02 POINT 8 (11/08/2026) — LA RECHERCHE D'ACTEURS PASSE EN PLEIN ÉCRAN

   CE QUI N'ALLAIT PAS, mesuré en vidéo par Adrien : clavier ouvert, on tape
   « Keanu r ». Le 1ᵉʳ résultat est visible. Le 2ᵉ passe DERRIÈRE le bouton
   « Terminé », qui flotte en `position:sticky` par-dessus la liste. Le 3ᵉ passe
   derrière la barre du bas. Un seul résultat cliquable sur huit.

   C'EST EXACTEMENT LE POINT 12 DU PROFIL, sur un autre écran — et il a déjà été
   mesuré et réglé là-bas : « clavier à sa hauteur réelle (300 px), il reste UN
   résultat visible sur sept en place ; en plein écran, quatre sur sept ». On ne
   réinvente donc rien, on APPLIQUE LE MÊME MOTIF, brique par brique :

     · un court-circuit de vue — `viewGouts` ne peint QUE cet écran quand il est
       ouvert, donc plus de « Terminé » et plus de barre du bas ;
     · `body.accueil`, posé par `render` (app-03), qui retire la barre du bas ;
     · une entrée-garde d'historique, pour que le bouton retour du téléphone
       ferme la recherche au lieu de quitter l'écran ;
     · la position de défilement mémorisée, et rendue à la fermeture ;
     · un repeint CIBLÉ des résultats, qui ne réécrit jamais le champ — sans
       quoi le curseur sauterait à chaque caractère ;
     · un délai de frappe, que cette recherche-ci n'avait pas du tout : elle
       partait à TMDB à chaque touche.

   CE QU'ON NE COPIE PAS : les « dernières recherches » du profil. Elles ont un
   sens quand on fouille sa bibliothèque plusieurs fois par jour ; on ne suit
   pas huit acteurs par semaine.
=========================================================================== */
const ACTEUR_ATTENTE = 320;
let acteurTimer = null;
/* CORRECTION DE RELECTURE (11/08/2026) — LA REQUÊTE EN VOL EST ANNULÉE, pas
   seulement ignorée. Le motif `pf12` a `pf12Abort` + `avorterPf12()` ; la copie
   se contentait d'incrémenter un jeton `seq`, donc la requête partait jusqu'au
   bout et seule sa réponse était jetée. Sur un champ où l'on tape un nom
   complet, ce sont trois ou quatre requêtes TMDB qui vivent leur vie pour rien,
   et qui retiennent une connexion sur un réseau lent. Une divergence de plus
   entre le clone et son modèle — celle-ci coûtait quelque chose. */
let acteurAbort = null;

function ouvrirRechActeur(){
  rechActeur.ouvert = true;
  rechActeur.yAvant = window.scrollY || 0;
  rechActeur.q = ''; rechActeur.res = null; rechActeur.occupe = false;
  if(typeof poserGarde === 'function') poserGarde('acteurs');
  render();
  window.scrollTo(0, 0);
  const i = document.getElementById('qact');
  if(i) i.focus();
}
/* Remettre l'état à plat, SANS toucher à l'historique ni à l'écran. C'est ce
   dont `render` (app-03) a besoin pour sa garde anti-fuite : la recherche
   appartient à Mes goûts, quitter l'écran doit la désarmer — mais un
   `history.back()` déclenché en plein rendu est très exactement le mécanisme
   qui détruisait la session de duel (point 6).
   Elle vit ICI et pas dans app-03 pour que `rechActeur` reste écrite par un
   seul fichier : le contrôle n° 5 du lanceur le demande, et il a raison — un
   état que deux fichiers écrivent n'appartient plus à personne. */
function oublierRechActeur(){
  avorterActeur();
  rechActeur.ouvert = false; rechActeur.q = '';
  rechActeur.res = null; rechActeur.occupe = false;
}

function fermerRechActeur(sansRendu){
  avorterActeur();                     // ce qui est en vol n'intéresse plus personne
  rechActeur.ouvert = false;
  rechActeur.q = ''; rechActeur.res = null; rechActeur.occupe = false;
  if(typeof retirerGarde === 'function') retirerGarde('acteurs');
  if(sansRendu) return;
  render();
  window.scrollTo(0, rechActeur.yAvant || 0);
}

/* L'écran, et rien d'autre. Pas de `header()` : le champ EST l'en-tête, comme
   sur la recherche du profil. */
function ecranRechActeur(){
  const g = db.gouts;
  return '<div class="pf12plein">'+
    '<div class="pf12champ">'+
      '<div class="pf12z">'+I.search+
        '<input type="search" id="qact" enterkeyhint="search" autocomplete="off" '+
          'autocorrect="off" autocapitalize="off" spellcheck="false" '+
          'placeholder="Chercher un acteur ou une actrice" value="'+esc(rechActeur.q)+'" '+
          'oninput="saisieActeur(this.value)" '+
          'onkeydown="if(event.key===\'Enter\')this.blur()">'+
      '</div>'+
      /* « Terminé » dès qu'un acteur est suivi : on ne sort pas d'un écran où
         l'on vient d'ajouter quelque chose par un bouton qui dit « Annuler ».
         Rien n'est annulé — les choix sont enregistrés au fil des appuis. */
      '<button class="pf12an" onclick="fermerRechActeur()">'+
        (g.acteurs.length ? 'Terminé' : 'Annuler')+'</button>'+
    '</div>'+
    /* ② du point 8 amendé : les acteurs suivis, sous le champ, dans leur propre
       nœud — c'est lui que `peindreActeurs` repeint à chaque ajout. Sans
       identifiant, la liste ne bougeait jamais et l'ajout était invisible. */
    '<div class="wrap" style="padding-bottom:0" id="actsuivis">'+
      listeActeursSuivisHtml()+'</div>'+
    '<div class="wrap" style="padding-top:8px"><div id="resacteurs">'+corpsRechActeur()+'</div></div>'+
  '</div>';
}

/* Le délai de frappe, qui manquait. Sans lui, « Keanu Reeves » partait douze
   fois à TMDB — douze requêtes pour un seul résultat utile, et onze réponses
   qui arrivaient dans le désordre (seul le jeton `seq` évitait qu'elles
   s'affichent). Le même 320 ms que la recherche du profil et que la barre de
   Recherche : trois champs, un seul réflexe. */
function avorterActeur(){
  clearTimeout(acteurTimer);
  rechActeur.seq++;
  if(acteurAbort){ try{ acteurAbort.abort(); }catch(e){} acteurAbort = null; }
}
function saisieActeur(v){
  rechActeur.q = v;
  clearTimeout(acteurTimer);
  const q = String(v == null ? '' : v).trim();
  if(q.length < 2){
    avorterActeur();
    rechActeur.res = null; rechActeur.occupe = false;
    peindreActeurs();
    return;
  }
  avorterActeur();
  rechActeur.occupe = true;
  peindreActeurs();
  acteurTimer = setTimeout(()=> chercherActeur(q), ACTEUR_ATTENTE);
}

async function chercherActeur(q){
  rechActeur.q = q;
  const seq = ++rechActeur.seq;
  if(q.trim().length < 2){ rechActeur.res = null; rechActeur.occupe = false; return peindreActeurs(); }
  rechActeur.occupe = true; peindreActeurs();
  try{
    if(typeof AbortController === 'function') acteurAbort = new AbortController();
    const d = await tmdb('/search/person', { query:q.trim(), include_adult:'false' },
                         acteurAbort ? { signal: acteurAbort.signal } : undefined);
    if(seq !== rechActeur.seq) return;
    rechActeur.res = (d.results||[])
      .filter(p => p && p.id && p.name)
      .slice(0, 8)
      .map(p => ({ id:p.id, nom:p.name, photo:p.profile_path||null }));
  }catch(e){
    if(seq !== rechActeur.seq) return;
    rechActeur.res = [];
  }
  rechActeur.occupe = false;
  peindreActeurs();
}

/* Seule la liste se redessine : redessiner l'écran emporterait le champ. */
/* CORRECTION DE RELECTURE (11/08/2026) — LE REPEINT COUVRE LES DEUX ZONES, ET
   IL SE GARDE COMME `peindreProfil`.
   Il ne réécrivait que `#resacteurs`, or la liste des suivis est émise HORS de
   ce nœud : elle ne bougeait donc jamais, d'où l'absence de retour visible à
   l'ajout. Et il n'avait ni garde de vue ni repli sur `render()`, contrairement
   au motif qu'il est censé réutiliser — deux divergences relevées en relecture,
   sur un clone qui se disait réutilisation. */
function peindreActeurs(){
  if(typeof view !== 'undefined' && view !== 'gouts') return;
  const res = document.getElementById('resacteurs');
  const sui = document.getElementById('actsuivis');
  if(!res || !sui) return (typeof render === 'function') ? render() : undefined;
  res.innerHTML = corpsRechActeur();
  sui.innerHTML = listeActeursSuivisHtml();
}

/* La liste des acteurs suivis, sous le champ. Sortie dans sa propre fonction
   parce qu'elle est désormais repeinte seule. */
function listeActeursSuivisHtml(){
  const l = (db.gouts && db.gouts.acteurs) || [];
  if(!l.length) return '';
  return '<div class="listact choisis">'+l.map(a=>
    '<div class="lact"><div class="ph2">'+esc(a.nom[0])+'</div><span>'+esc(a.nom)+'</span>'+
    '<button class="lretirer" onclick="retirerActeur('+a.id+')" aria-label="Retirer">'+
    I.close+'</button></div>').join('')+'</div>';
}
function corpsRechActeur(){
  if(rechActeur.occupe)
    return '<div class="tiny muted" style="padding:8px 0">Recherche…</div>';
  if(!rechActeur.res) return '';
  if(!rechActeur.res.length)
    return '<div class="tiny muted" style="padding:8px 0">Personne de ce nom.</div>';
  /* ① du point 8 amendé : un acteur DÉJÀ SUIVI porte un ✓ et n'est plus
     proposé à l'ajout. C'est le retour immédiat du geste, et c'est aussi la
     réponse à « est-ce que je l'ai déjà ? » quand on cherche deux fois le même
     nom. Un `<div>` et non un `<button>` : il n'y a plus rien à toucher. */
  const suivi = id => ((db.gouts && db.gouts.acteurs) || [])
    .some(a => String(a.id) === String(id));
  const vignette = p => (srcImage(p.photo,'w185')
    ? '<img src="'+srcImage(p.photo,'w185')+'" alt="">'
    : '<div class="ph2">'+esc(p.nom[0])+'</div>');
  return '<div class="listact">'+rechActeur.res.map(p=>
    suivi(p.id)
      ? '<div class="lact dedans">'+vignette(p)+
          '<span>'+esc(p.nom)+'</span><i class="lok" aria-label="Déjà suivi">✓</i></div>'
      : '<button class="lact" onclick="ajouterActeur('+p.id+',\''+escJs(p.nom)+'\')">'+
          vignette(p)+'<span>'+esc(p.nom)+'</span><i>'+I.plus+'</i>'+
        '</button>').join('')+'</div>';
}

function viewGouts(){
  /* LOT A — le duel VIT ICI. Il occupe l'écran entier plutôt que d'ouvrir une
     vue à lui : c'est un jeu de quarante secondes lancé depuis cette page, et
     on y revient à la fin. Le retour (flèche, geste, bouton matériel) le ferme
     sans quitter Mes goûts — voir `goBack`. */
  if(duel.actif) return ecranDuel();
  /* RETOUR-02 POINT 8 — la recherche d'acteurs prend tout l'écran : rien
     d'autre n'est peint, donc ni « Terminé » ni la barre du bas ne peuvent
     recouvrir un résultat. Même court-circuit que `viewProfile` (point 12). */
  if(rechActeur.ouvert) return ecranRechActeur();
  const g = db.gouts;
  /* D3 — cet écran ne fait plus partie de l'inscription : plus personne
     n'appelle `go('gouts',{from:'compte'})`. La variante « dernière étape de
     la création » — en-tête sans flèche, bouton « C'est parti », lien « Passer
     cette étape » — est retirée avec elle. */
  const genres = tousLesGenres();
  /* Les genres viennent de TMDB. On ne redemande que ce qui n'est pas encore
     en mémoire, et on ne redessine que si la liste a réellement changé :
     redessiner à chaque fois relançait le rendu en boucle le jour où TMDB
     répondait une liste vide. */
  if(!genres.length && !goutsGenresDemandes){
    goutsGenresDemandes = true;
    setTimeout(()=>{
      Promise.all([chargerGenres('tv'), chargerGenres('movie')])
        .then(()=>{ if(view === 'gouts' && tousLesGenres().length) render(); })
        .catch(()=>{});
    }, 0);
  }

  let html = header('Mes goûts', {back:"goBack()"});

  html += '<div class="wrap" style="padding-bottom:6px"><div class="small muted">'+
    'Ces réglages passent avant ce que l\'app devine. Laisse tout vide et elle reprend la main.'+
    '</div></div>';

  /* LOT A — le duel en tête d'écran : c'est la seule chose de cette page qui
     rapporte quelque chose en trente secondes. Les deux listes de genres, elles,
     se corrigent une fois par an. */
  html += carteDuelGouts();

  /* POINT 1 (02/08) — LE CLASSEMENT COMPLET, juste sous l'invitation au duel.
     C'est la seule place où cette liste sert à quelque chose : on vient ici
     pour voir ce que l'app croit savoir, le classement EST cette réponse, et
     les non-départagés disent ce qui l'empêche d'être complet. */
  html += blocClassementGouts();

  /* Le raisonnement complet, écrit noir sur blanc. La version courte de ce même
     bloc est sous le carrousel de la vitrine (§E6, `blocProfilCourt`) ; ici on
     montre en plus le détail des genres déduits famille par famille, puisque
     c'est l'écran où on les corrige. */
  const p = explicationProfil();
  const lignes = [];
  const v = p.volume;
  if(v.series || v.films)
    lignes.push('<div><b>Je pars de</b> '+
      [v.series ? v.series+' série'+(v.series>1?'s':'')+' commencée'+(v.series>1?'s':'') : '',
       v.films  ? v.films+' film'+(v.films>1?'s':'')+' vu'+(v.films>1?'s':'')            : ''
      ].filter(Boolean).join(' et ')+'</div>');
  /* Le détail par famille : c'est ici qu'on le corrige, donc c'est ici qu'il
     doit être le plus explicite. */
  /* POINT 16 — les noms de genres passent par `libelleGenre` À L'AFFICHAGE.
     C'est ce panneau qui écrivait « Action & Adventure » et « Soap » au milieu
     d'une phrase française. Le nom stocké, lui, ne bouge pas d'un caractère. */
  const libG = n => (typeof libelleGenre === 'function') ? libelleGenre(n) : n;
  p.parFamille.forEach(f=>
    lignes.push('<div><b>Tes '+esc(f.nom)+'</b> '+esc(f.genres.map(libG).join(', '))+'</div>'));
  /* POINT 11 — les sous-genres d'animé déclarés ne sont pas des genres TMDB :
     ils ne peuvent pas entrer dans la ligne « Tes animés » ci-dessus, qui dit
     ce que la bibliothèque a appris. Ils ont donc leur propre ligne, et elle dit
     bien qu'ils viennent d'une déclaration. */
  const sousAnime = genresDeclares('anime');
  if(sousAnime.length)
    lignes.push('<div><b>Chez les animés, tu m\'as dit</b> '+
      esc(sousAnime.map(v => libGoutGenre('anime', v)).join(', '))+'</div>');
  if(p.acteurs.length)
    lignes.push('<div><b>Acteurs surveillés</b> '+esc(p.acteurs.join(', '))+'</div>');
  if(p.exclus.length)
    lignes.push('<div><b>Genres écartés</b> '+esc(p.exclus.map(libG).join(', '))+'</div>');
  /* LOT A — CE QUI A ÉTÉ DIT, distingué de ce qui a été déduit. C'est
     exactement le reproche d'Adrien — « je ne sais pas ce que l'app croit
     savoir » — et la réponse a changé de nature : une partie du profil n'est
     plus une déduction, c'est une déclaration. Elle doit se lire comme telle. */
  if(p.aimes)
    lignes.push('<div><b>Tu as aimé</b> '+p.aimes+' titre'+(p.aimes>1?'s':'')+
      (p.pasAimes ? ', et écarté '+p.pasAimes : '')+'</div>');
  if(p.podium.length)
    lignes.push('<div><b>Tes préférés</b> '+esc(p.podium.join(' · '))+'</div>');

  html += '<div class="wrap" style="padding-top:0"><div class="profcarte">'+
    '<div class="proftitre">'+I.boussole+' Ce que je crois savoir de toi</div>'+
    (lignes.length
      ? '<div class="proflignes">'+lignes.join('')+'</div>'+
        '<div class="tiny muted" style="margin-top:8px">'+esc(p.origine)+'</div>'
      : '<div class="tiny muted">Rien encore. Coche quelques épisodes, ou choisis '+
        'des genres ci-dessous — les deux marchent.</div>')+
  '</div></div>';

  /* E7 — DIRE LE FILTRAGE GÉOGRAPHIQUE, ET POUVOIR LE LEVER. Écarter le
     coréen, le japonais non-animé, l'indien, était un choix défendable — mais
     muet. Quelqu'un qui regarde des K-dramas n'en recevait jamais une seule
     suggestion et n'avait aucun moyen de comprendre pourquoi. */
  const tout = !!g.toutesOrigines;
  const pucOrig = (v, txt)=>
    '<button class="chip '+(tout === v ? 'on' : '')+'" aria-pressed="'+(tout === v)+'" '+
      'onclick="setToutesOrigines('+(v?'true':'false')+')">'+txt+'</button>';
  html += '<div class="sectitle">Origine des suggestions</div>'+
    '<div class="wrap" style="padding-top:0">'+
      '<div class="small muted" style="margin-bottom:8px">Les suggestions '+
        'privilégient les productions anglophones et européennes. La recherche '+
        'par titre, elle, n\'est jamais filtrée.</div>'+
      '<div class="chips ochips">'+pucOrig(false,'Anglophone et Europe')+
                            pucOrig(true,'Toutes les origines')+'</div>'+
    '</div>';

  /* ===== POINT 11 — J'AIME, UNE FAMILLE À LA FOIS =====

     Une seule liste est visible, mais les deux autres ne doivent pas avoir
     l'air de ne pas exister : chaque puce porte le nombre de genres déclarés
     dans SA famille. C'est ce qui rend le sélecteur honnête — on voit d'un coup
     d'œil qu'on a coché trois genres côté films et rien côté séries, alors
     qu'un empilement de trois blocs aurait demandé de faire défiler l'écran
     pour l'apprendre. */
  const dec = genresDeclares(goutFam);
  html += '<div class="sectitle">J\'aime</div>'+
    '<div class="wrap" style="padding-top:0">'+
      '<div class="small muted" style="margin-bottom:8px">Chaque famille a sa '+
        'propre liste&nbsp;: ce que tu coches pour les films ne change rien à '+
        'tes séries. Côté animés, le genre ne dit rien — c\'est le sous-genre '+
        'qui compte.</div>'+
      '<div class="chips cl1fams">'+DUEL_FAMILLES.map(f=>{
        const n = genresDeclares(f.cle).length;
        return '<button class="chip '+(f.cle === goutFam ? 'on' : '')+'" '+
          'aria-pressed="'+(f.cle === goutFam)+'" onclick="choisirGoutFam(\''+
          escJs(f.cle)+'\')">'+esc(f.nom.charAt(0).toUpperCase()+f.nom.slice(1))+
          (n ? '<span class="gt11n">'+n+'</span>' : '')+'</button>';
      }).join('')+'</div>'+
    '</div>';

  const proposes = genresProposes(goutFam);
  if(!proposes.length)
    html += '<div class="wrap" style="padding-top:0"><div class="small muted">'+
      'La liste des genres n\'a pas encore été chargée.</div></div>';
  else
    html += '<div class="chips wrapchips">'+proposes.map(v=>
      '<button class="chip '+(dec.indexOf(v) >= 0 ? 'on' : '')+'" '+
        'aria-pressed="'+(dec.indexOf(v) >= 0)+'" '+
        'onclick="bascGoutFamGenre(\''+escJs(goutFam)+'\',\''+escJs(v)+'\')">'+
        esc(libGoutGenre(goutFam, v))+'</button>').join('')+
      '</div>';

  /* Les six genres de films que la taxonomie des séries ne connaît pas. On le
     dit ICI, sur la liste des films, et seulement à qui est concerné : depuis
     le point 11 ce n'est plus une perte silencieuse — le goût vaut pour les
     films, il n'est simplement jamais monté dans la liste des séries. */
  if(goutFam === 'film' && typeof INSC_GENRES_FILM_SEUL !== 'undefined'){
    const seuls = INSC_GENRES_FILM_SEUL.filter(n => dec.indexOf(n) >= 0);
    if(seuls.length)
      html += '<div class="wrap" style="padding-top:8px"><div class="small muted">'+
        '<b>'+esc(seuls.join(', '))+'</b> '+(seuls.length > 1 ? 'n\'existent' : 'n\'existe')+
        ' pas chez les séries&nbsp;: je m\'en sers pour tes films, et je ne te '+
        'les propose pas dans les deux autres listes.</div></div>';
  }

  /* L'exclusion reste UNE liste pour les trois familles : « jamais d'horreur »
     ne se dit pas par famille, et `tamiser` la fait déjà valoir sur les deux
     taxonomies à la fois. */
  html += '<div class="sectitle">Je ne veux pas voir</div>'+
    '<div class="chips wrapchips">'+genres.map(n=>
      '<button class="chip '+(estGenreExclu(n)?'hors':'')+'" '+
        'aria-pressed="'+estGenreExclu(n)+'" '+
        'onclick="bascGoutExclu(\''+escJs(n)+'\')">'+
        esc((typeof libelleGenre === 'function') ? libelleGenre(n) : n)+'</button>').join('')+
    '</div>';

  /* LOT A — la reprise des 👎. Placée juste après les genres écartés, parce que
     c'est la même question posée à deux échelles : ce que je ne veux plus voir. */
  html += blocEcartes();

  /* « Je suis obligé de sélectionner des acteurs ? » — non, et il fallait
     l'écrire : la recherche d'acteurs était le dernier élément actif de la
     page, ce qui la faisait passer pour une étape à franchir. */
  html += '<div class="sectitle">Acteurs que je suis <span class="facult">facultatif</span></div>'+
    '<div class="wrap" style="padding-top:0">';
  if(g.acteurs.length){
    html += '<div class="listact choisis">'+g.acteurs.map(a=>
      '<div class="lact"><div class="ph2">'+esc(a.nom[0])+'</div><span>'+esc(a.nom)+'</span>'+
      '<button class="lretirer" onclick="retirerActeur('+a.id+')" aria-label="Retirer">'+I.close+'</button></div>'
    ).join('')+'</div>';
  }
  /* RETOUR-02 POINT 8 — LE CHAMP DEVIENT UNE PORTE. Il n'y a plus de saisie ici :
     taper en place remettait les résultats sous « Terminé » et sous la barre du
     bas, ce que le point corrige. Un appui ouvre l'écran plein, où il y a de la
     place. Même geste et même habillage que la barre de recherche du profil. */
  html += '<button class="pf12b" onclick="ouvrirRechActeur()">'+I.search+
      '<span>Chercher un acteur ou une actrice</span></button>'+
  '</div>';

  /* La barre de validation est collée en bas, pas reléguée en fin de page.
     Adrien : « je ne peux pas valider ma sélection » — il fallait faire défiler
     deux listes de vingt genres et la recherche d'acteurs pour l'atteindre.
     Les choix sont enregistrés au fil des appuis ; le bouton ne sert qu'à
     refermer l'écran, et le dit. */
  html += '<div style="height:26px"></div>';
  html += '<div class="gbarre">'+
    '<button class="btn block" onclick="fermerGouts()">Terminé</button>'+
    '<div class="tiny muted center" style="margin-top:7px">Tes choix sont déjà enregistrés.</div>'+
  '</div>';
  return html;
}

/* E7 — le basculement doit se voir TOUT DE SUITE. Sans `oublierSuggestions`,
   la vitrine aurait resservi son calcul précédent pendant 24 h (`SUGG_TTL`) et
   l'interrupteur aurait eu l'air cassé. */
function setToutesOrigines(v){
  const g = db.gouts; if(!g) return;
  if(!!g.toutesOrigines === !!v) return;
  g.toutesOrigines = !!v;
  oublierSuggestions();
  toucheGouts('divers');
  render();
}

/* Sortie depuis les réglages ou la vitrine : rien à enregistrer, tout l'a déjà
   été. On repart simplement d'où l'on vient, et les suggestions se referont. */
function fermerGouts(){
  toast('Goûts enregistrés');
  goBack();
}
/* D3 — `apresGouts`, `finirGouts` et `passerGouts` enchaînaient les écrans de
   l'inscription. L'inscription s'arrête maintenant à l'avatar : il ne reste
   que la sortie normale, `fermerGouts`, qui rend la main à l'écran d'où l'on
   vient. */
