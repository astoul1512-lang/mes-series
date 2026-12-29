"use strict";
/* ===========================================================================
   AJOUTER PLUSIEURS CHAPITRES — SPEC-13, LOT D1 (29/12/2026)

   Un seul choix de fichiers, un récapitulatif, un accord, puis tout part seul.
   Rien de neuf dans la découpe, la compression ni l'envoi : c'est app-17 et app-18
   qui font le travail, chapitre par chapitre. Ici, on tient la FILE.

   CE QUI NE PART PAS SEUL. Un chapitre avec une coupe à regarder ou une alerte
   attend dans « À vérifier », sans arrêter les autres. Un doute se montre.

   DEUX SORTES D'ÉCHEC, et c'est ce qui décide de tout :
     · la faute de la connexion, de la session, de la place : le LOT se met en
       pause, le chapitre garde sa place, et l'app réessaie seule quand ça a un sens ;
     · la faute du chapitre (fichier illisible, page refusée) : LUI passe en erreur,
       et les autres continuent.

   APRÈS UNE FERMETURE, le navigateur a rendu les fichiers : il faut les rechoisir.
   Rien n'est perdu, c'est le serveur qui sait ce qui est en ligne. On ne garde donc
   sur l'appareil qu'un BILAN, jamais une file à réconcilier.

   UN SEUL LOT À LA FOIS. Entre onglets : le verrou du navigateur (`scSeul`). Entre
   appareils : la base n'a pas de verrou de lot, mais elle refuse deux fois le même
   chapitre, et un lot laisse une trace fraîche toutes les quelques secondes. Un
   chapitre récent que cet appareil n'a pas envoyé dit donc qu'un autre travaille.

   MÉMOIRE. Un chapitre qui part, un qui se prépare : jamais plus. Des fichiers en
   attente, on ne tient que la poignée, pas le contenu.
   =========================================================================== */

/* Un objet, pour que les tests raccourcissent les attentes sans toucher aux règles. */
const LO_REGLES = {
  attente:15000, attenteMax:120000,   // avant de réessayer seul, doublée à chaque fois
  essais:3,                           // échecs d'un chapitre avant de le mettre en erreur
  lent:600000, tours:6,               // panne générale : un essai toutes les dix minutes ; et par chapitre, pas plus
  sondes:4,                           // coupures sur le même chapitre avant de vérifier que c'est bien le réseau
  bouquet:25,                         // la liste n'est redemandée que tous les 25 chapitres
  listes:2000, parChapitre:9,         // la limite du jour, et le pire cas d'un chapitre (scPousser)
  frais:180000, fraisEnvoi:900000,    // « à l'instant, ailleurs » : chapitre prêt, envoi ouvert
  battement:30000
};
const LO_BILANS = 'ms.scans.lots';

/* `phase` : choix · marche · fini. `pause` : null, ou { cause, texte, a } — `a` est
   l'heure du prochain essai, absente quand c'est à la personne de décider. */
let loLot = null, loMajAttend = false, loMinuteur = 0;

function loNeuf(){ return { phase:'choix', uid:db.auth.uid, serie:null, fichiers:[], items:[], ecartes:[], pause:null, actif:false }; }
function loVivant(l){ return loLot === l; }
/* Le lot travaille en ce moment : ni un envoi à l'unité, ni un second lot. */
function loTourne(){ return !!loLot && loLot.actif; }
/* Le lot a commencé et n'est pas fini, même en pause : fermer l'onglet le coupe. */
function loEnCours(){ return !!loLot && loLot.phase === 'marche'; }
function loEnvoie(id){ return !!loLot && !!loLot.envoi && loLot.envoi.id === id; }
function loRegarde(){ return !!loLot && !!loLot.regarde; }
/* Le Mac doit rester éveillé tant que quelque chose repartira seul : pendant une attente
   de quinze secondes aussi, sinon il s'endort dessus. */
function loVeilleUtile(){ return !!loLot && (loLot.actif || !!(loLot.pause && loLot.pause.a)); }
function loOublier(){
  loArreterMinuteur(); loLacherVeille();
  if(loLot && loLot.ouvrier) loLot.ouvrier.fermer();
  loLot = null;
  try{ localStorage.removeItem(LO_BILANS); }catch(e){}
}

/* ============================ 1. Choisir ============================ */

function loCompte(l, etat){ return l.items.filter(x=> x.etat === etat).length; }
function loTries(l, etat){ return l.items.filter(x=> x.etat === etat); }

/* Le titre des fichiers est-il celui de la série choisie ? ÉGAL, accents et ponctuation
   à part. « Contenu dans » ne suffit pas : une suite porte le nom de l'original. Une
   question de trop coûte un geste, un manga entier mal rangé coûte une soirée. */
function loMemeTitre(titre, serie){ const a = scSerre(titre); return !!a && a === scSerre(serie); }
/* DE LA LISTE DE FICHIERS À LA FILE, sans en ouvrir un seul. Pur : `connus` est la
   liste du serveur. Le premier fichier d'un numéro gagne, les suivants sont écartés
   et DITS. */
function loRanger(fichiers, serie, connus){
  const r = { items:[], ecartes:[], etrangers:[] }, vus = {};
  const rang = {}; scTrier(fichiers.map(f=> f.name)).forEach((n, i)=>{ if(!(n in rang)) rang[n] = i; });
  fichiers.slice().sort((a, b)=> rang[a.name] - rang[b.name]).forEach(f=>{
    const n = scNumero(f.name);
    if(!/\.pdf$/i.test(f.name)) return r.ecartes.push([f.name, 'ce n\'est pas un PDF']);
    if(n === null || !SC_NUMERO.test(String(n))) return r.ecartes.push([f.name, 'aucun numéro de chapitre dans son nom']);
    if(vus[n]) return r.ecartes.push([f.name, 'le chapitre ' + scNum(n) + ' est déjà dans cette liste']);
    vus[n] = 1;
    const c = connus.find(x=> x.etat !== 'suppression' && x.type === serie.type && x.fiche === serie.id && x.numero === n);
    const it = { n:n, f:f, nom:f.name, o:f.size, etat:c && c.etat === 'pret' ? 'deja' : 'attente', raison:'', essais:0, coupe:!!c && c.etat === 'envoi' };
    if(!loMemeTitre(scTitre(f.name), serie.nom)) r.etrangers.push(it);
    r.items.push(it);
  });
  return r;
}
/* Mesuré le 29/12 sur 1 308 chapitres : une fois compressé, un PDF pèse la moitié. */
function loPoids(items){ return items.reduce((s, x)=> s + x.o, 0) * 0.5; }

function viewLot(){
  if(!scansOuverts()) return viewSettings();
  if(!loLot || loLot.uid !== db.auth.uid) loLot = loNeuf();
  if(loLot.phase === 'choix') chargerChapitres().then(()=>{ if(loLot && loLot.phase === 'choix'){ loRecalculer(); loPeindre(); } });
  return header('Ajouter plusieurs chapitres', { back:'goBack()' })+
    '<input type="file" id="lotfic" accept="application/pdf,.pdf" multiple style="display:none" onchange="loFichiers(this)">'+
    '<div class="wrap" id="lotcorps">'+loCorps()+'</div>';
}
function loPeindre(){ const c = document.getElementById('lotcorps'); if(c && view === 'lot' && loLot) c.innerHTML = loCorps(); }
function loCorps(){ return loLot.phase === 'choix' ? loCorpsChoix() : loCorpsFile(); }

function loRecalculer(){
  if(!loLot || loLot.phase !== 'choix') return;
  const s = scEtatConnu();
  if(!loLot.serie || !loLot.fichiers.length || !s){ loLot.items = []; loLot.ecartes = []; loLot.etrangers = []; return; }
  Object.assign(loLot, loRanger(loLot.fichiers, loLot.serie, s.chapitres));
}
function loChoisirFichiers(){ const f = document.getElementById('lotfic'); if(f){ f.value = ''; f.click(); } }
function loFichiers(champ){
  const l = Array.from(champ.files || []);
  if(!l.length || !loLot || loLot.phase !== 'choix' || loLot.lance) return;
  loLot.fichiers = l; loLot.err = '';
  if(!loLot.serie){
    const p = scPropositions(scTitre(l[0].name))[0];
    if(p && p.note >= 3) loLot.serie = { type:p.type, id:p.id, nom:p.nom };
  }
  loRecalculer(); loPeindre();
}
function loSeries(cherche){
  const titre = loLot.fichiers.length ? scTitre(loLot.fichiers[0].name) : '', l = scPropositions(titre, cherche);
  if(!l.length) return '<p class="small muted">'+(cherche ? 'Rien de ce nom dans ta bibliothèque. Ajoute d\'abord la série, puis reviens.' : 'Cherche le titre ci-dessus.')+'</p>';
  return l.map(x=> '<button class="chpserie" onclick="loPrendreSerie(\''+escJs(x.type)+'\','+(+x.id)+')">'+posterEl(scFiche(x.type, x.id).poster, 'w92', 'chpaff', x.nom)+
    '<span><b>'+esc(x.nom)+'</b><em>'+(x.type === 'movie' ? 'Film' : 'Série')+'</em></span></button>').join('');
}
function loOuvrirSeries(){
  openSheet('<h3>De quelle série ?</h3><input type="search" id="lotcherche" class="scnchamp" autocomplete="off" placeholder="Chercher dans ta bibliothèque" '+
    'aria-label="Chercher dans ta bibliothèque" oninput="document.getElementById(\'lotseries\').innerHTML=loSeries(this.value)"><div id="lotseries">'+loSeries('')+'</div>');
}
function loPrendreSerie(type, id){
  if(!loLot || loLot.phase !== 'choix' || loLot.lance || !scFiche(type, id)) return;
  loLot.serie = { type:type, id:id, nom:scNomFiche(type, id) };
  closeSheet(); loRecalculer(); loPeindre();
}
function loEcarterEtrangers(){
  if(loLot.lance) return;
  const noms = loLot.etrangers.map(x=> x.nom);
  loLot.fichiers = loLot.fichiers.filter(f=> noms.indexOf(f.name) < 0);
  loRecalculer(); loPeindre();
}

function loLigne(nom, valeur, sorte){ return '<div class="lotligne'+(sorte ? ' lot'+sorte : '')+'"><span>'+esc(nom)+'</span><b>'+esc(valeur)+'</b></div>'; }
function loCorpsChoix(){
  const l = loLot, s = scEtatConnu(), m = mesChapitres;
  let h = '<button class="lotchoix" onclick="loOuvrirSeries()"><span>Série</span><b>'+(l.serie ? esc(l.serie.nom) : 'Choisir')+'</b></button>'+
    '<button class="lotchoix" onclick="loChoisirFichiers()"><span>Fichiers PDF</span><b>'+(l.fichiers.length ? scPluriel(l.fichiers.length, 'fichier', 'fichiers') : 'Choisir')+'</b></button>';
  if(l.err) h += '<div class="scnmot scnrefus" role="alert"><b>Pas encore lancé</b><span>'+esc(l.err)+'</span></div>';
  if(!s) return h + (m.err ? '<div class="scnmot scnrefus" role="alert"><span>'+esc(m.err)+'</span></div>' : '<p class="small muted" role="status">Chargement…</p>') + loBilans();
  if(!l.serie || !l.fichiers.length)
    return h + '<p class="small muted">Dans la fenêtre des fichiers, choisis le premier puis appuie sur Cmd + A pour tous les prendre. Le numéro est lu dans le nom. Rien ne part avant ton accord.</p>' + loBilans();
  const aller = loTries(l, 'attente'), deja = loCompte(l, 'deja'), poids = loPoids(aller), reste = Math.max(0, s.plafond - s.pris);
  h += '<div class="card lotrecap">'+loLigne('À ajouter', scPluriel(aller.length, 'chapitre', 'chapitres'))+
    (aller.length ? loLigne('Numéros', loPlages(aller.map(x=> x.n))) : '')+
    loLigne('Déjà en ligne', deja ? scPluriel(deja, 'chapitre laissé', 'chapitres laissés') : 'aucun')+
    (l.ecartes.length ? loLigne('Fichiers écartés', String(l.ecartes.length), 'doute') : '')+
    loLigne('Poids estimé', 'environ ' + scMo(poids))+loLigne('Place restante', scMo(reste), poids > reste ? 'doute' : '')+'</div>';
  if(l.etrangers.length) h += '<div class="scnmot" role="alert"><b>'+scPluriel(l.etrangers.length, 'fichier porte', 'fichiers portent')+' un autre titre que « '+esc(l.serie.nom)+' »</b>'+
    '<span>Par exemple : '+esc(l.etrangers[0].nom)+'</span>'+(l.etrangers.length < l.items.length ? '<button class="scnlien" onclick="loEcarterEtrangers()">Les écarter</button>' : '')+'</div>';
  if(poids > reste) h += '<div class="scnmot"><b>Tout ne tiendra sans doute pas</b><span>L\'envoi s\'arrêtera proprement quand la place sera prise.</span></div>';
  if(s.ecart > 0) h += '<div class="scnmot scnrefus"><b>Les ajouts sont bloqués</b><span>« Mes mangas » dit pourquoi et comment débloquer.</span></div>';
  h += loEcartes(l.ecartes)+'<button class="btn block" id="lotgo" onclick="loLancer()"'+(aller.length && !(s.ecart > 0) && !l.lance ? '' : ' disabled')+'>Lancer l\'ajout</button>'+
    '<p class="small muted center">Garde le Mac branché, capot ouvert, et cet onglet visible.</p>';
  return h + loBilans();
}
function loEcartes(l){
  return !l.length ? '' : '<details class="lotdetail"><summary>Fichiers écartés ('+l.length+')</summary>'+
    l.slice(0, 100).map(x=> '<p class="small muted">'+esc(x[0])+' : '+esc(x[1])+'</p>').join('')+'</details>';
}
/* [1,2,3,5] → « 1 à 3, 5 ». Un 10,5 reste seul. */
function loPlages(l){
  const t = l.slice().sort((a, b)=> a - b), r = [];
  for(let i = 0; i < t.length; i++){
    let j = i;
    while(j + 1 < t.length && t[j + 1] === t[j] + 1) j++;
    r.push(j > i + 1 ? scNum(t[i]) + ' à ' + scNum(t[j]) : t.slice(i, j + 1).map(scNum).join(', ')); i = j;
  }
  return r.join(', ');
}

/* ============================ 2. Lancer ============================ */

/* Un autre appareil travaille-t-il ? On regarde ce que le serveur a vu bouger à
   l'instant et que cet appareil n'a pas envoyé. */
function loFrais(chapitres){
  const miens = scMiens(), t = Date.now();
  return chapitres.filter(c=> miens.indexOf(c.id) < 0 && !loFlou(c) && c.maj &&
    (c.etat === 'envoi' ? t - c.maj < LO_REGLES.fraisEnvoi : c.etat === 'pret' && t - c.maj < LO_REGLES.frais));
}
/* Un chapitre de CE lot dont la réponse s'est perdue : le serveur l'a peut-être réservé
   sans qu'on connaisse son numéro d'envoi. Ce n'est pas un autre appareil. */
function loFlou(c){ const l = loLot; return !!l && !!l.serie && c.type === l.serie.type && c.fiche === l.serie.id && l.items.some(x=> x.flou && x.n === c.numero); }
const LO_AILLEURS = 'Un autre appareil vient d\'envoyer ou de corriger un chapitre. Un seul envoi à la fois : arrête l\'autre, ou attends quelques minutes.';

async function loLancer(){
  const l = loLot;
  if(!l || l.phase !== 'choix' || l.lance) return;
  if(scEnvoiActif()) return toast('Un envoi est déjà en cours');
  if(l.etrangers.length && !await confirmerDansFeuille('Est-ce bien « ' + l.serie.nom + ' » ?',
      scPluriel(l.etrangers.length, 'fichier porte', 'fichiers portent') + ' un autre titre, par exemple « ' + l.etrangers[0].nom + ' ». Ils seraient rangés dans « ' + l.serie.nom + ' ».',
      'Lancer quand même', 'Revenir')) return;
  if(loLot !== l || l.phase !== 'choix' || l.lance) return;
  l.lance = true; l.err = ''; loPeindre();
  const non = t=>{ l.lance = false; l.err = t; loPeindre(); };
  if(!scPixelsFideles()) return non(SC_BRUIT);
  await chargerChapitres(true);
  if(loLot !== l) return;
  const s = scEtatConnu();
  if(mesChapitres.err || !s) return non(mesChapitres.err || 'Le serveur ne répond pas.');
  loRecalculer();
  if(!loCompte(l, 'attente')) return non('Tous ces chapitres sont déjà en ligne.');
  if(loFrais(s.chapitres).length) return non(LO_AILLEURS);
  /* Le choix de la série se retient, comme pour un chapitre seul. */
  const c = scSeries(); c[scSerre(scTitre(loTries(l, 'attente')[0].nom))] = l.serie.type + ':' + l.serie.id;
  try{ localStorage.setItem(SC_SERIES, JSON.stringify(c)); }catch(e){}
  Object.assign(l, { phase:'marche', lance:false, debut:Date.now(), duree:0, lus:0, faits:0, envoyes:0, depuis:0, suite:[], illisibles:[], coupures:0, ouvrier:scOuvrier(), chaine:Promise.resolve(),
    connus:new Set(s.chapitres.map(x=> x.id)), fichiers:[] });
  /* Le bandeau d'une version déjà arrivée porte « Recharger » : il reviendra à la fin. */
  const b = document.getElementById('majbandeau');
  if(b){ b.remove(); loMajAttend = true; }
  loNoterBilan(l); render(); window.scrollTo(0, 0);
  loMarcher(l);
}

/* ============================ 3. La file ============================ */

/* Un chapitre déjà préparé passe d'abord : c'est ce qui tient la mémoire à deux. */
function loSuivant(l){ return l.items.find(x=> x.etat === 'attente' && x.prep) || l.items.find(x=> x.etat === 'attente'); }
const LO_PAUSE = 'Rien n\'est perdu. Tu peux reprendre quand tu veux.';
function loPauser(l, cause, texte, dans){
  /* Une pause demandée l'emporte sur une coupure : sinon l'envoi repartirait seul. */
  if(l.pauseDemandee && dans){ cause = 'moi'; texte = LO_PAUSE; dans = 0; }
  l.pause = { cause:cause, texte:texte, a:dans ? Date.now() + dans : 0 };
  l.pauseDemandee = false;
}
function loAttente(l){ return Math.min(LO_REGLES.attenteMax, LO_REGLES.attente * Math.pow(2, Math.max(0, l.coupures++))); }

async function loMarcher(l){
  if(l.actif || loLot !== l) return;
  l.actif = true; l.pause = null; l.phase = 'marche'; l.t0 = Date.now();
  loArreterMinuteur(); loPrendreVeille(); loPeindre();
  try{
    await scSeul(async libre=>{
      if(!libre) return loPauser(l, 'onglet', SC_OCCUPE);
      while(loLot === l && !l.pause && !l.pauseDemandee){
        const it = loSuivant(l);
        if(!it) break;
        if(!await loUn(l, it)) break;
      }
    });
  }catch(e){ console.error('[lot]', e); loPauser(l, 'imprevu', 'Un imprévu a arrêté l\'envoi.'); }
  if(loLot !== l) return;
  l.actif = false; l.cours = null; l.duree += Date.now() - l.t0;
  if(l.pauseDemandee && !l.pause) loPauser(l, 'moi', LO_PAUSE);
  if(!l.pause && !loSuivant(l)) await loFinir(l);
  else if(!l.pause) return loMarcher(l);
  if(loLot !== l) return;
  if(!loVeilleUtile()) loLacherVeille();
  loNoterBilan(l); scGarderEtat(); loPeindre(); loPeindreMini(); loArmer(l);
}

/* Un chapitre, du fichier à la confirmation. Rend faux quand la file doit s'arrêter. */
async function loUn(l, it){
  if(scListes() + 3 * scPages() + 3 + LO_REGLES.parChapitre > LO_REGLES.listes){
    /* Le contrôle de nuit relit tout Backblaze : sa part est gardée d'avance, qu'il
       soit déjà passé ou non. */
    const minuit = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1);
    loPauser(l, 'listes', 'Backblaze n\'offre qu\'un nombre limité de vérifications par jour. L\'envoi reprendra seul cette nuit, si l\'app reste ouverte.', minuit - Date.now() + 120000);
    return false;
  }
  if(!signedIn() || db.auth.uid !== l.uid){ loPauserSession(l); return false; }
  it.etat = 'cours'; l.cours = it; it.etape = 'preparer'; loPeindreCarte(); loPeindreMini();
  try{
    /* Toujours le même chapitre qui coupe : si le serveur répond par ailleurs, ce n'est
       pas le réseau. Un dernier essai, et les autres passent. */
    if(l.depuis >= LO_REGLES.bouquet || l.revoir || it.coupures >= LO_REGLES.sondes){ await loRegarder(l); if(loLot !== l) return false; it.sonde = it.coupures >= LO_REGLES.sondes; }
    const p = await loPreparer(l, it);
    if(loLot !== l) return false;
    l.illisibles = [];
    if(p.doute){ it.etat = 'verif'; it.raison = p.doute; it.prep = null; l.lus += it.o; loNoterBilan(l); loPeindre(); return true; }
    /* Le suivant se prépare pendant que celui-ci part. Un seul d'avance. */
    const s = loSuivant(l);
    if(s && !l.pauseDemandee) loPreparer(l, s).catch(()=>{});
    const e = l.envoi = { lot:l, it:it, type:l.serie.type, fiche:l.serie.id, numero:it.n, pretes:p.pretes, total:p.pretes.length, fait:0 };
    const octets = p.pretes.reduce((n, x)=> n + x.o, 0);
    await scReserverEtPousser(e);
    if(loLot !== l) return false;
    it.etat = 'fait'; it.prep = null; it.f = null; it.nb = e.total; it.flou = false;
    l.faits++; l.depuis++; l.envoyes += octets; l.lus += it.o; l.suite = []; l.coupures = 0;
    if(l.faits === 1) l.revoir = true;
    scInscrire(e, octets);
    loNoterBilan(l); loPeindreCarte(); loPeindreMini();
    return true;
  }catch(x){
    if(loLot !== l) return false;
    return loEchec(l, it, x);
  }finally{ if(loLot === l) l.envoi = null; }
}

/* La liste entière, une fois après le premier chapitre puis tous les vingt-cinq. Deux
   chapitres inconnus apparus entre-temps : un autre lot tourne ailleurs. Un seul peut
   être un ajout à l'unité depuis le téléphone. */
async function loRegarder(l){
  l.regarde = true;
  try{ await chargerChapitres(true); }finally{ l.regarde = false; }
  if(loLot !== l) return;
  if(mesChapitres.err) throw scErreur('reseau', mesChapitres.err);
  l.depuis = 0; l.revoir = false;
  const s = scEtatConnu(), miens = scMiens(), neufs = s.chapitres.filter(c=> !l.connus.has(c.id) && miens.indexOf(c.id) < 0 && !loFlou(c));
  s.chapitres.forEach(c=> l.connus.add(c.id));
  if(neufs.length > 1) throw scErreur('ailleurs', LO_AILLEURS);
}
/* Le serveur connaît déjà ce chapitre, en cours d'envoi. Est-ce le nôtre (réponse
   perdue, ou onglet fermé hier), ou celui d'un autre appareil en ce moment ? */
function loPasAilleurs(e, id){
  if(e.it.flou || e.lot.connus.has(id) || scMiens().indexOf(id) >= 0) return;
  throw scErreur('ailleurs', LO_AILLEURS);
}

/* Découper et compresser. Une préparation à la fois (`chaine`) : l'outil de compression
   ne sait faire qu'une planche. Le résultat reste sur le chapitre : un envoi coupé ne
   refait pas ce travail. */
function loPreparer(l, it){
  if(it.prep) return it.prep;
  const p = it.prep = l.chaine.then(()=>{ if(loLot !== l) throw scErreur('abandon', ''); return loFabriquer(l, it); });
  l.chaine = p.catch(()=>{});
  p.catch(()=>{ if(it.prep === p) it.prep = null; });
  return p;
}
async function loFabriquer(l, it){
  let o;
  try{ o = new Uint8Array(await it.f.arrayBuffer()); }
  catch(e){ throw scErreur('fichier', 'Le fichier n\'est plus lisible : il a été déplacé, renommé ou modifié. Rechoisis-le.'); }
  let sources, planches;
  if(it.plan){
    sources = (await scLirePages(o)).pages; planches = it.plan;
  }else{
    const r = await scAnalyser(o, { sansImages:true, vivant:()=> loLot === l });
    if(!r) throw scErreur('abandon', '');
    if(r.refus.length) throw scErreur('incomplet', r.refus.slice(0, 3).map(x=> x.texte).join(' '));
    if(!r.planches.length) throw scErreur('vide', 'Aucune planche dans ce PDF.');
    if(r.planches.length > 500) throw scErreur('long', '500 planches au plus par chapitre : coupe le PDF en deux.');
    const d = scDoutes(r).length;
    if(d || r.alertes.length) return { doute:(d ? [scPluriel(d, 'coupe à regarder', 'coupes à regarder')] : []).concat(r.alertes.slice(0, 2).map(a=> a.texte)).join(' · ') };
    sources = r.pages; planches = r.planches;
  }
  const pretes = [];
  try{
    for(const p of planches){
      if(loLot !== l) throw scErreur('abandon', '');
      const src = sources[p.page - 1];
      if(!src || src.refus || p.y1 > src.h) throw scErreur('change', 'Le fichier a changé depuis ta vérification.');
      pretes.push(await scPatience(scCompresser(l.ouvrier, src, p.y0, p.y1), SC_PATIENCE, 'Une planche est restée bloquée plus d\'une minute.'));
      if(l.cours === it){ it.fait = pretes.length; it.total = planches.length; loPeindreCarte(); }
    }
  }catch(e){ l.ouvrier.fermer(); throw e; }
  return { pretes:pretes };
}

function loPauserSession(l){ loPauser(l, 'session', 'Ta connexion a expiré. Reconnecte-toi : l\'envoi reprendra seul, là où il en était.', 5000); }
/* À qui la faute ? Rend vrai quand la file continue. */
function loEchec(l, it, x){
  const refus = x.refus, st = x.statut;
  it.etat = 'attente'; it.raison = '';
  /* Pas de réponse, ou une panne APRÈS la réservation : le chapitre est peut-être ouvert. */
  if(l.envoi && (x.code === 'reseau' || st >= 500)) it.flou = true;
  if(x.code === 'reseau'){
    if(l.envoi) it.coupures = (it.coupures || 0) + 1;
    if(it.sonde){ loRater(l, it, 'La connexion coupe à chaque essai sur ce chapitre, alors qu\'elle marche pour le reste.'); return true; }
    loPauser(l, 'reseau', x.message + ' L\'envoi reprendra seul.', loAttente(l)); return false;
  }
  if(st === 401){ loPauserSession(l); return false; }
  if(refus === 'plein' || refus === 'bloque'){ loPauser(l, refus, x.message); l.revoir = true; return false; }
  if(x.code === 'ailleurs'){ loPauser(l, 'ailleurs', LO_AILLEURS + ' Celui-ci reprendra seul ensuite.', LO_REGLES.frais); return false; }
  if(refus === 'doublon' && x.corps.etat === 'pret'){
    /* Déjà en ligne : par nous, si c'est la confirmation qui s'était perdue. */
    it.etat = it.flou ? 'fait' : 'deja'; it.prep = null; l.lus += it.o; l.revoir = true;
    if(it.flou) l.faits++;
    return true;
  }
  if(['envoi', 'delai', 'encodeur'].indexOf(x.code) >= 0 || st >= 500 || st === 429){
    if(++it.essais < LO_REGLES.essais){ loPauser(l, 'panne', x.message + ' L\'app va réessayer.', loAttente(l)); return false; }
    loRater(l, it, x.message); l.suite.push(it);
    /* Trois chapitres de suite : ce n'est plus la faute des chapitres. Ils retournent en
       file, derrière les autres, et l'app réessaie lentement. */
    if(l.suite.length >= 3){ loRemettre(l, 'suite'); loPauser(l, 'panne', 'Trois chapitres de suite n\'ont pas pu partir. L\'app réessaie toutes les dix minutes.', LO_REGLES.lent); return false; }
    return true;
  }
  if(!x.code) console.error('[lot]', x);
  loRater(l, it, x.code ? x.message : 'Un imprévu a arrêté ce chapitre.');
  /* Un disque débranché rend TOUS les fichiers illisibles : inutile de les condamner un à un. */
  if(x.code === 'fichier'){
    l.illisibles.push(it);
    if(l.illisibles.length >= 3){ loRemettre(l, 'illisibles'); loPauser(l, 'fichier', 'Trois fichiers de suite sont illisibles. Rebranche le disque puis reprends. S\'ils ont été déplacés, arrête et rechoisis-les.'); return false; }
  }
  return true;
}
function loRemettre(l, quoi){
  l[quoi].forEach(x=>{
    if((x.tours = (x.tours || 0) + 1) > LO_REGLES.tours) return;
    x.etat = 'attente'; x.raison = ''; x.essais = 0; l.lus -= x.o;
    l.items.splice(l.items.indexOf(x), 1); l.items.push(x);
  });
  l[quoi] = []; loPeindre();
}
function loRater(l, it, texte){ it.etat = 'erreur'; it.raison = texte; it.prep = null; l.lus += it.o; loNoterBilan(l); loPeindre(); }

async function loFinir(l){
  l.phase = 'fini'; l.fin = Date.now();
  if(l.ouvrier) l.ouvrier.fermer();
  loNoterBilan(l);
  /* La place et la liste, telles que le serveur les connaît. */
  await chargerChapitres(true);
  if(loLot === l && loMajAttend){ loMajAttend = false; montrerBandeauMaj(); }
}

/* ============================ 4. Pause, reprise, relance ============================ */

/* L'app allait repartir seule : non, on reste arrêté. */
function loRester(){
  const l = loLot;
  if(!l || l.actif || !l.pause) return;
  loArreterMinuteur(); loPauser(l, 'moi', LO_PAUSE); loLacherVeille(); loPeindre(); loPeindreMini();
}
/* La file ne peut pas repartir tout de suite : elle attend, et l'écran le dit. */
function loPatienter(l, session){
  l.phase = 'marche'; l.pauseDemandee = false;
  if(session) loPauserSession(l); else loPauser(l, 'attend', 'Un autre envoi est en cours. Celui-ci partira juste après.', 5000);
  loNoterBilan(l); loPeindre(); loPeindreMini(); loArmer(l);
}
function loDemanderPause(){ if(loLot && loLot.actif){ loLot.pauseDemandee = true; loPeindre(); } }
async function loReprendre(){
  const l = loLot;
  if(!l || l.phase === 'choix') return;
  if(l.actif){ l.pauseDemandee = false; return loPeindre(); }
  if(scEnvoiActif()) return loPatienter(l);
  if(!signedIn() || db.auth.uid !== l.uid) return loPatienter(l, true);
  if(l.pause && l.pause.cause === 'ailleurs'){
    await chargerChapitres(true);
    if(loLot !== l || l.actif) return;
    const s = scEtatConnu();
    if(mesChapitres.err || loFrais(s.chapitres).length){ toast('L\'autre envoi n\'est pas encore arrêté'); l.pause.a = Date.now() + LO_REGLES.frais; return loArmer(l); }
    s.chapitres.forEach(c=> l.connus.add(c.id));
  }
  return loMarcher(l);
}
function loArreterMinuteur(){ clearTimeout(loMinuteur); loMinuteur = 0; }
/* Un battement court plutôt qu'un long minuteur : au réveil du Mac, l'heure a sauté,
   et c'est elle qu'on regarde. */
function loArmer(l){
  loArreterMinuteur();
  if(loLot !== l || !l.pause || !l.pause.a) return;
  loMinuteur = setTimeout(()=>{
    if(loLot !== l || l.actif || !l.pause) return;
    if(Date.now() < l.pause.a) return loArmer(l);
    if(!signedIn() || db.auth.uid !== l.uid || scEnvoiActif()){ l.pause.a = Date.now() + 5000; return loArmer(l); }
    loReprendre();
  }, Math.max(50, Math.min(l.pause.a - Date.now(), LO_REGLES.battement)));
}
addEventListener('online', ()=>{ const p = loLot && loLot.pause; if(p && p.a && ['reseau', 'panne'].indexOf(p.cause) >= 0){ p.a = Date.now(); loArmer(loLot); } });

function loRelancer(n){
  const l = loLot;
  if(!l) return;
  loTries(l, 'erreur').filter(x=> n === undefined || x.n === n).forEach(x=>{ x.etat = 'attente'; x.raison = ''; x.essais = x.coupures = x.tours = 0; x.sonde = false; x.prep = null; l.lus -= x.o; });
  l.suite = []; l.illisibles = []; loPeindre();
  if(!l.actif) loReprendre();
}
/* Abandonner la file. Ce qui est en ligne y reste. */
async function loAbandonner(){
  const l = loLot;
  if(l.phase === 'marche' && !await confirmerDansFeuille('Arrêter cet ajout ?', 'Les chapitres déjà envoyés restent en ligne. Pour continuer plus tard, rechoisis les mêmes fichiers.', 'Arrêter', 'Continuer')) return;
  if(loLot !== l) return;
  if(l.debut) loNoterBilan(l);
  loArreterMinuteur(); loLacherVeille(); if(l.ouvrier) l.ouvrier.fermer();
  loLot = loNeuf();
  if(loMajAttend){ loMajAttend = false; montrerBandeauMaj(); }
  chargerChapitres(true); loPeindre(); window.scrollTo(0, 0);
}

/* L'écran éteint endort le Mac. Le navigateur lâche cette garde dès que l'onglet se
   cache : on la redemande au retour. */
let loGarde = null;
async function loPrendreVeille(){
  if(loGarde || !navigator.wakeLock) return;
  try{ const g = await navigator.wakeLock.request('screen'); if(loVeilleUtile() && !loGarde){ loGarde = g; g.addEventListener('release', ()=>{ if(loGarde === g) loGarde = null; }); } else g.release(); }catch(e){}
}
function loLacherVeille(){ if(loGarde){ loGarde.release().catch(()=>{}); loGarde = null; } }
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'visible' && loVeilleUtile()) loPrendreVeille(); });
/* FERMER PAR ERREUR. Le navigateur pose la question avec ses propres mots. En pause
   aussi : la file vit dans cet onglet. */
addEventListener('beforeunload', e=>{ if(loEnCours()){ e.preventDefault(); e.returnValue = ''; } });
function loRetenirMaj(){ if(loEnCours()) loMajAttend = true; return loEnCours(); }

/* ============================ 5. Vérifier un chapitre ============================ */

async function loVerifier(n){
  const l = loLot, it = l && l.items.find(x=> x.n === n && x.etat === 'verif');
  if(!it || !await scLaisser()) return;
  go('decoupe', { from:'lot' });
  scLireFichier(it.f, { l:l, it:it, n:it.n });
}
/* La découpe validée à la main revient dans la file. Les pages seront relues : garder
   celles de tous les chapitres vérifiés remplirait la mémoire. */
function loValide(s){
  const l = s.lot.l, it = s.lot.it;
  if(loLot !== l || it.etat !== 'verif') return toast('Cet ajout est terminé. Rechoisis le fichier.');
  if(s.numero !== it.n && (l.items.some(x=> x !== it && x.n === s.numero) || mgChapitres(l.serie.type, l.serie.id).some(c=> c.numero === s.numero)))
    return toast('Le chapitre ' + scNum(s.numero) + ' existe déjà');
  it.n = s.numero; it.plan = s.etat.planches.map(p=> ({ page:p.page, y0:p.y0, y1:p.y1 }));
  it.etat = 'attente'; it.raison = ''; it.prep = null; l.lus -= it.o;
  scFermerDecoupe();
  goBack();
  toast('Chapitre ' + scNum(it.n) + ' ajouté à la file');
  if(!l.actif && !l.pause) loReprendre();
}

/* ============================ 6. Les écrans ============================ */

function loReste(l){
  const faits = l.lus, temps = l.duree + (l.actif ? Date.now() - l.t0 : 0), reste = l.items.filter(x=> x.etat === 'attente' || x.etat === 'cours').reduce((s, x)=> s + x.o, 0);
  if(l.faits < 3 || !faits || !reste) return '';
  const min = Math.ceil(temps * reste / faits / 60000);
  return min < 60 ? 'environ ' + min + ' min' : 'environ ' + Math.floor(min / 60) + ' h ' + String(min % 60).padStart(2, '0');
}
function loCarte(){
  const l = loLot, it = l.cours, e = l.envoi, total = l.items.length - loCompte(l, 'deja'), faits = loCompte(l, 'fait');
  const traites = total - loCompte(l, 'attente') - loCompte(l, 'cours'), reste = loReste(l);
  const mot = l.phase === 'fini' ? 'Terminé' : l.pause ? 'En pause' : l.pauseDemandee ? 'Pause après ce chapitre…'
    : !it ? 'Préparation…' : 'Chapitre ' + scNum(it.n) + ' : ' + (e && e.etape === 'envoyer' ? 'envoi, ' + e.fait + ' sur ' + e.total
      : e && e.etape === 'confirmer' ? 'vérification' : e ? 'réservation' : it.total ? 'compression, ' + it.fait + ' sur ' + it.total : 'lecture');
  return '<b>'+esc(l.serie.nom)+'</b><span role="status">'+esc(mot)+'</span>'+
    '<div class="lotgros"><b>'+faits+'</b><span>sur '+scPluriel(total, 'chapitre en ligne', 'chapitres en ligne')+'</span></div>'+
    '<div class="chpbarre"><i style="width:'+(total ? Math.round(100 * traites / total) : 100)+'%"></i></div>'+
    '<div class="lotcomptes">'+[['En attente', loCompte(l, 'attente') + loCompte(l, 'cours')], ['À vérifier', loCompte(l, 'verif')], ['En erreur', loCompte(l, 'erreur')]]
      .map(x=> '<div><b>'+x[1]+'</b><span>'+x[0]+'</span></div>').join('')+'</div>'+
    '<p class="small muted">'+(l.phase === 'fini' ? 'Durée : ' + loDuree(l.duree) : reste ? 'Temps restant : ' + reste : 'Temps restant : calcul après trois chapitres')+' · '+scMo(l.envoyes)+' envoyés</p>';
}
function loDuree(ms){ const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); }
function loPeindreCarte(){ const c = document.getElementById('lotcarte'); if(c && view === 'lot' && loLot && loLot.phase !== 'choix') c.innerHTML = loCarte(); }

function loCorpsFile(){
  const l = loLot, fini = l.phase === 'fini', verif = loTries(l, 'verif'), rates = loTries(l, 'erreur');
  let h = '<div class="chpcarte lotcarte" id="lotcarte">'+loCarte()+'</div>';
  if(l.pause) h += '<div class="scnmot'+(l.pause.a || l.pause.cause === 'moi' ? '' : ' scnrefus')+'" role="alert"><b>'+
    ({ moi:'En pause', reseau:'Connexion coupée', session:'Reconnecte-toi', plein:'Plus assez de place', bloque:'Ajouts bloqués', listes:'Limite du jour atteinte', fichier:'Fichiers illisibles', attend:'En attente',
      ailleurs:'Un autre appareil envoie', onglet:'Déjà ouvert ailleurs' }[l.pause.cause] || 'Envoi arrêté')+'</b><span>'+esc(l.pause.texte)+'</span></div>';
  if(!fini) h += '<div class="chpduo"><button class="btn ghost" onclick="loAbandonner()">Arrêter</button>'+
    (l.pause ? '<button class="btn" onclick="loReprendre()">Reprendre</button>' : l.pauseDemandee ? '<button class="btn" onclick="loReprendre()">Continuer</button>'
      : '<button class="btn" onclick="loDemanderPause()">Pause</button>')+'</div>'+
    (l.pause && l.pause.a ? '<button class="scnlien lotrester" onclick="loRester()">Rester en pause</button>' : '');
  if(verif.length) h += '<div class="scntitre lottitre">À vérifier</div>'+verif.map(x=> loFiche(x, 'loVerifier', 'Vérifier')).join('');
  if(rates.length) h += '<div class="scntitre lottitre">En erreur</div>'+rates.map(x=> loFiche(x, 'loRelancer', 'Relancer')).join('')+
    (rates.length > 1 ? '<button class="btn ghost block" onclick="loRelancer()">Tout relancer</button>' : '');
  if(fini){
    const b = loBilansGardes()[0];
    h += '<div class="scntitre lottitre">Bilan</div>'+(b ? loBilan(b, true) : '')+'<div class="chpduo"><button class="btn ghost" onclick="loAbandonner()">Nouvel ajout</button>'+
      '<button class="btn" onclick="mgVersChapitres(\''+escJs(l.serie.type)+'\','+(+l.serie.id)+')">Mes chapitres</button></div>';
  }else h += '<p class="small muted center">Garde le Mac branché, capot ouvert, et cet onglet visible. Tu peux te servir du reste de l\'app.</p>';
  return h;
}
function loFiche(x, geste, mot){
  return '<div class="card lotfiche"><span class="mgatxt"><b>Chapitre '+esc(scNum(x.n))+'</b><span class="lotraison">'+esc(x.raison)+'</span></span>'+
    '<button class="btn mgalire mgacalme" onclick="'+geste+'('+(+x.n)+')">'+mot+'</button></div>';
}
/* La même information, en une ligne, sur « Mes mangas » et la liste des chapitres. */
function loCadreMini(){ return '<div id="lotmini">'+loMini()+'</div>'; }
function loMini(){
  const l = loLot;
  if(!l || !(l.phase === 'marche' || (l.phase === 'fini' && !l.vuFini))) return '';
  const total = l.items.length - loCompte(l, 'deja');
  return '<button class="chpcarte lotmini" onclick="go(\'lot\',{from:view})"><b>'+esc(l.serie.nom)+'</b><span>'+
    (l.phase === 'fini' ? 'Ajout terminé' : l.pause ? 'Ajout en pause' : 'Ajout en cours')+' · '+loCompte(l, 'fait')+' sur '+total+'</span></button>';
}
function loPeindreMini(){ const c = document.getElementById('lotmini'); if(c) c.innerHTML = loMini(); }

/* ============================ 7. Le bilan ============================ */

function loBilansGardes(){ try{ return JSON.parse(localStorage.getItem(LO_BILANS)) || []; }catch(e){ return []; } }
/* Écrit à CHAQUE chapitre : un onglet fermé, un Mac éteint laissent un bilan juste.
   Les dix derniers. */
function loNoterBilan(l){
  if(!l.debut || !scansOuverts()) return;
  const b = { debut:l.debut, maj:Date.now(), fini:l.phase === 'fini', type:l.serie.type, fiche:l.serie.id, titre:l.serie.nom,
    faits:loTries(l, 'fait').map(x=> x.n), deja:loCompte(l, 'deja'), attente:loCompte(l, 'attente') + loCompte(l, 'cours'),
    verif:loTries(l, 'verif').map(x=> [x.n, x.raison]), erreur:loTries(l, 'erreur').map(x=> [x.n, x.raison]), ecartes:l.ecartes.slice(0, 50),
    octets:l.envoyes, duree:l.duree + (l.actif ? Date.now() - l.t0 : 0) };
  try{ localStorage.setItem(LO_BILANS, JSON.stringify([b].concat(loBilansGardes().filter(x=> x.debut !== l.debut)).slice(0, 10))); }catch(e){}
}
/* Les numéros entiers absents, du premier au dernier. Calculé à l'AFFICHAGE, sur la
   liste du serveur : un chapitre ajouté depuis n'est plus réclamé. */
function loManquants(type, fiche, aussi){
  const l = mgPrets(type, fiche).map(c=> c.numero), la = new Set(l.concat(aussi)), tous = Array.from(la).map(Math.floor), r = [];
  if(!tous.length) return r;
  for(let n = Math.max(1, Math.min.apply(null, tous)); n <= Math.max.apply(null, tous); n++) if(!la.has(n)) r.push(n);
  return r;
}
/* `court` : sous la file, qui donne déjà les raisons une par une. */
function loBilan(b, court){
  const s = scEtatConnu(), prets = new Set(mgPrets(b.type, b.fiche).map(c=> c.numero));
  /* Vérifié ou relancé depuis, dans un autre ajout : il n'est plus à faire. */
  const verif = b.verif.filter(x=> !prets.has(x[0])), erreur = b.erreur.filter(x=> !prets.has(x[0]));
  const trous = s ? loManquants(b.type, b.fiche, verif.concat(erreur).map(x=> x[0])) : null;
  const liste = (t, l)=> !l.length ? '' : '<p class="small muted lotliste"><b>'+t+'</b>'+l.map(x=> 'Chapitre '+esc(scNum(x[0]))+' : '+esc(x[1])).join('<br>')+'</p>';
  return '<div class="card lotrecap">'+loLigne('Envoyés par cet ajout', scPluriel(b.faits.length, 'chapitre', 'chapitres'))+
    loLigne('En ligne pour cette série', s ? scPluriel(prets.size, 'chapitre', 'chapitres') : '?')+
    loLigne('À vérifier', verif.length ? loPlages(verif.map(x=> x[0])) : 'aucun', verif.length ? 'doute' : '')+
    loLigne('En erreur', erreur.length ? loPlages(erreur.map(x=> x[0])) : 'aucun', erreur.length ? 'doute' : '')+
    loLigne('Numéros manquants', !trous ? '?' : trous.length ? loPlages(trous) : 'aucun', trous && trous.length ? 'doute' : '')+
    loLigne('Place utilisée', s ? scMo(s.pris) + ' sur ' + scMo(s.plafond) : '?')+
    loLigne('Cet ajout', scMo(b.octets) + ', ' + loDuree(b.duree))+
    (court ? '' : liste('À vérifier', verif)+liste('En erreur', erreur))+loEcartes(b.ecartes)+'</div>';
}
function loBilans(){
  const l = loBilansGardes();
  if(!l.length) return '';
  return '<div class="scntitre lottitre">Derniers ajouts</div>'+l.map(b=>
    '<button class="card lotfiche" onclick="loVoirBilan('+(+b.debut)+')"><span class="mgatxt"><b>'+esc(b.titre)+'</b><span>'+
      esc(new Date(b.debut).toLocaleDateString('fr-FR', { day:'numeric', month:'long' }))+' · '+scPluriel(b.faits.length, 'chapitre envoyé', 'chapitres envoyés')+
      (b.fini ? '' : ' · interrompu')+'</span></span>'+I.caret+'</button>').join('');
}
function loVoirBilan(debut){
  const b = loBilansGardes().find(x=> x.debut === debut);
  if(b) openSheet('<h3>'+esc(b.titre)+'</h3>'+(b.fini ? '' : '<p class="small muted">Interrompu : il restait '+scPluriel(b.attente, 'chapitre', 'chapitres')+'. Rechoisis les mêmes fichiers pour continuer.</p>')+loBilan(b));
}
