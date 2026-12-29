"use strict";
/* ===========================================================================
   MES MANGAS — SPEC-13, LOT C1 (28/12/2026)

   Trouver un chapitre et savoir où l'on en est : le bouton de Mon profil, l'écran
   « Mes mangas », la liste d'une série, le bloc des fiches. Le lecteur est dans
   app-20, l'envoi et le serveur dans app-18.

   POUR LES AUTRES COMPTES, RIEN : ni bouton, ni bloc, ni place vide. Chaque
   fonction qui dessine commence par `scansOuverts()`. Ce n'est que du confort :
   c'est le serveur qui refuse.

   RIEN N'ATTEND LE RÉSEAU POUR SE DESSINER. Tout part de la dernière liste connue
   (`scEtatConnu`) ; la réponse fraîche sert à la PROCHAINE entrée sur une fiche ou
   sur le profil, pour ne rien décaler sous le doigt.
   =========================================================================== */

/* ============================ 1. Où j'en suis ============================

   Chaque planche lue est notée tout de suite sur l'appareil, puis envoyée par
   paquets. Sans réseau, le paquet attend, avec l'HEURE RÉELLE de la lecture :
   c'est elle qui départage deux appareils, pas l'heure d'arrivée. */
const MG_LECTURES = 'ms.scans.lectures', MG_TRI = 'ms.scans.tri';
let mgFile = null, mgTimer = 0, mgVol = false;

function mgAttente(){
  const uid = db.auth && db.auth.uid;
  if(!mgFile || mgFile.uid !== uid){
    let x = null; try{ x = JSON.parse(localStorage.getItem(MG_LECTURES)); }catch(e){}
    mgFile = x && x.uid === uid && x.l ? x : { uid:uid, l:{} };
  }
  return mgFile.l;
}
function mgGarder(){ try{ localStorage.setItem(MG_LECTURES, JSON.stringify(mgFile)); }catch(e){} }
function mgOublier(){
  clearTimeout(mgTimer); mgFile = null;
  try{ localStorage.removeItem(MG_LECTURES); }catch(e){}
}

/* La lecture d'un chapitre : ce que la base sait, corrigé par ce qui n'est pas
   encore parti. La planche et « lu » se tranchent chacun à son heure. */
function mgLecture(c){
  const v = Object.assign({ planche:0, cle:null, maj:0, lu:false, lu_maj:0 }, c.lecture || {}), p = mgAttente()[c.id];
  if(p && p.maj > v.maj){ v.planche = p.planche; v.cle = p.cle; v.maj = p.maj; }
  if(p && p.lu_maj > v.lu_maj){ v.lu = p.lu; v.lu_maj = p.lu_maj; }
  return v;
}
/* Les heures écrites par CET appareil : la base les renvoie, et ce ne sont pas celles
   d'un autre. */
const mgMiennes = new Set();
function mgPoser(id, quoi){
  if(quoi.maj) mgMiennes.add(id + ':' + quoi.maj);
  const l = mgAttente();
  l[id] = Object.assign(l[id] || {}, quoi);
  mgGarder();
  clearTimeout(mgTimer); mgTimer = setTimeout(mgEnvoyer, 4000);
}
/* Un téléphone qui retarde ne doit pas perdre contre sa propre lecture d'hier. */
function mgHeure(avant){ return Math.max(Date.now(), (avant || 0) + 1); }
function mgNoter(c, planche, cle){ mgPoser(c.id, { planche:planche, cle:cle, maj:mgHeure(mgLecture(c).maj) }); }
/* Arrivé au bout. Un chapitre déjà lu le reste : on n'écrit rien. */
function mgFini(c){ const v = mgLecture(c); if(!v.lu) mgPoser(c.id, { lu:true, lu_maj:mgHeure(v.lu_maj) }); }
/* À la main. « Non lu » le remet aussi à la première planche : sinon
   « Reprendre » rouvrirait la dernière. */
function mgMarquer(id, lu){
  const c = scChapitre(id); if(!c) return;
  const v = mgLecture(c), t = mgHeure(Math.max(v.maj, v.lu_maj));
  mgPoser(id, lu ? { lu:true, lu_maj:t } : { lu:false, lu_maj:t, planche:0, cle:null, maj:t });
  closeSheet(); peindreChapitres(); mgEnvoyer();
}

async function mgEnvoyer(sortie){
  clearTimeout(mgTimer);
  if((mgVol && sortie !== true) || !scansOuverts() || navigator.onLine === false) return;
  const l = mgAttente(), uid = db.auth.uid, partis = {};
  /* `keepalive` n'accepte que 64 Ko : au départ, l'essentiel d'abord. */
  Object.keys(l).slice(0, sortie === true ? 200 : 900).forEach(id=>{ partis[id] = JSON.stringify(l[id]); });
  const ids = Object.keys(partis);
  if(!ids.length) return;
  mgVol = true;
  try{
    const r = await sbFetch('/rest/v1/rpc/scans_noter_lecture', { method:'POST', keepalive:sortie === true,
      body:JSON.stringify({ p_lectures:ids.map(id=> Object.assign({ id:id }, JSON.parse(partis[id]))) }) });
    if(!Array.isArray(r) || !scansOuverts() || db.auth.uid !== uid) return;
    /* Une page tournée pendant l'envoi reste à envoyer. */
    const reste = mgAttente();
    ids.forEach(id=>{ if(JSON.stringify(reste[id]) === partis[id]) delete reste[id]; });
    mgGarder(); scLecturesRecues(r); lcRetenues(r, partis);
    if(Object.keys(reste).length) mgTimer = setTimeout(mgEnvoyer, 4000);
  }catch(e){ if(scansRefuse(e)) scansFermer(); }   // sinon : au prochain réseau, à la prochaine page
  finally{ mgVol = false; }
}
addEventListener('online', ()=>{ mgEnvoyer(); lcRelancer(); });
addEventListener('pagehide', ()=> mgEnvoyer(true));
document.addEventListener('visibilitychange', ()=>{
  if(document.visibilityState === 'hidden') return mgEnvoyer(true);
  mgEnvoyer(); lcRevenu();
});
/* Lu en avion, puis app fermée : le paquet part à l'ouverture suivante. */
setTimeout(mgEnvoyer, 5000);

/* ============================ 2. Que lire ensuite ============================ */

function mgChapitres(type, fiche){
  const s = scEtatConnu();
  return s ? s.chapitres.filter(c=> c.type === type && c.fiche === +fiche && c.etat !== 'suppression').sort((a, b)=> a.numero - b.numero) : [];
}
function mgPrets(type, fiche){ return mgChapitres(type, fiche).filter(c=> c.etat === 'pret'); }
/* La dernière fois qu'on y a touché. Un « non lu » posé à la main n'est pas une
   lecture : il ne doit pas ramener « Reprendre » en arrière. */
function mgActivite(v){ return v.lu ? Math.max(v.maj, v.lu_maj) : v.maj === v.lu_maj ? 0 : v.maj; }

/* « Reprendre », en une règle : le dernier chapitre touché s'il n'est pas fini,
   sinon le premier non lu APRÈS lui. Relire le 3 quand on en est au 32 ramène
   donc au 32. */
function mgSuite(type, fiche){
  const l = mgPrets(type, fiche);
  let dernier = null, quand = 0;
  l.forEach(c=>{ const t = mgActivite(mgLecture(c)); if(t > quand){ quand = t; dernier = c; } });
  if(!dernier) return l.length ? { mot:'debut', c:l[0] } : null;
  if(!mgLecture(dernier).lu) return { mot:'cours', c:dernier };
  const c = l.find(x=> x.numero > dernier.numero && !mgLecture(x).lu);
  if(!c) return { mot:'ajour', apres:l[l.length-1] };
  return { mot:mgActivite(mgLecture(c)) ? 'cours' : 'suivant', c:c, apres:l[l.indexOf(c) - 1] };
}
/* Les numéros entiers absents entre deux chapitres. Un 10,5 n'est jamais réclamé. */
function mgManque(a, b){
  const de = Math.floor(a) + 1, a2 = Math.ceil(b) - 1;
  return a2 < de ? '' : a2 === de ? 'le chapitre ' + de : 'les chapitres ' + de + (a2 === de + 1 ? ' et ' : ' à ') + a2;
}

let mgAttend = false;
async function mgReprendre(type, fiche){
  if(mgAttend) return;
  mgAttend = true;
  const ici = view, p = params;
  /* L'autre appareil a peut-être avancé : une seconde pour le savoir, pas plus. */
  if(navigator.onLine !== false) await Promise.race([chargerChapitres(true), new Promise(f=> setTimeout(f, 1000))]);
  mgAttend = false;
  if(view !== ici || params !== p || !scansOuverts()) return;
  mgOuvrirSuite(type, fiche, mgSuite(type, fiche));
}
function mgOuvrirSuite(type, fiche, s){
  if(!s) return;
  if(s.mot === 'ajour')
    return openSheet('<h3>Tu es à jour</h3><p class="small muted">Le chapitre '+esc(scNum(s.apres.numero))+' est le dernier que tu as ajouté.</p>'+
      '<button class="btn block" onclick="scAjouter(\''+escJs(type)+'\','+(+fiche)+')">Ajouter un chapitre</button>');
  const trou = s.mot === 'suivant' && s.apres ? mgManque(s.apres.numero, s.c.numero) : '';
  if(!trou) return lcOuvrir(s.c.id);
  const n = esc(scNum(s.c.numero));
  openSheet('<h3>Il te manque '+esc(trou)+'</h3><p class="small muted">Après le chapitre '+esc(scNum(s.apres.numero))+', le suivant enregistré est le '+n+'.</p>'+
    '<button class="opt" onclick="lcOuvrir(\''+escJs(s.c.id)+'\')">Lire le chapitre '+n+'</button>'+
    '<button class="opt" onclick="scAjouter(\''+escJs(type)+'\','+(+fiche)+')">Ajouter un chapitre</button>'+
    '<button class="opt" onclick="closeSheet()">Annuler</button>');
}

/* ============================ 3. Morceaux communs ============================ */

const MG_LIVRE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6.5C10 5 7 4.5 3 5v13.5c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5zM12 6.5V20"/></svg>';

function mgSous(c, v){ return v.lu ? 'Lu' : mgActivite(v) ? 'Planche ' + Math.min(v.planche + 1, c.nb) + ' sur ' + c.nb : 'Pas commencé'; }
function mgBarre(c, v){
  return !v.lu && mgActivite(v) ? '<i class="mgabarre"><i style="width:'+Math.round(100 * Math.min(v.planche + 1, c.nb) / c.nb)+'%"></i></i>' : '';
}
function mgResume(l){ const n = l.filter(c=> mgLecture(c).lu).length; return scPluriel(l.length, 'chapitre', 'chapitres') + ', ' + scPluriel(n, 'lu', 'lus'); }
/* La vignette ne vient que de l'appareil : la télécharger compterait dans la
   limite du jour. Sinon, une tuile numérotée, de la même taille. */
function mgVignette(c){
  const u = lcVignettes[c.id];
  if(!u && lcComplet(c.id)) setTimeout(()=> lcChargerVignette(c.id), 0);
  return '<span class="mgavig" data-mgavig="'+esc(c.id)+'">'+(u ? '<img alt="" src="'+esc(u)+'">' : esc(scNum(c.numero)))+'</span>';
}

/* ============================ 4. Mon profil ============================ */

function ligneMangas(){
  if(!scansOuverts()){ scansVerifier(); return ''; }
  scansVerifier(); mgRafraichir();
  const l = mgSeries(), s = l[0] && mgSuite(l[0].type, l[0].fiche);
  const sous = !scEtatConnu() ? 'Tes chapitres, à lire ici' : !l.length ? 'Ajoute ton premier chapitre' : scNomFiche(l[0].type, l[0].fiche) + ' · ' + (s.c ? 'chapitre ' + scNum(s.c.numero) : 'tu es à jour');
  return '<button class="mgacces" onclick="go(\'mangas\',{from:\'profile\'})">'+
    '<span class="mgapile">'+(l.length ? l.slice(0, 3).map(x=> mgAffiche(x, 'mgamini')).join('') : MG_LIVRE)+'</span>'+
    '<span class="pf12ct"><b>Mes mangas</b><span>'+esc(sous)+'</span></span><span class="pf12fl">'+I.caret+'</span></button>';
}
/* Une fois par minute au plus : ces écrans se redessinent souvent. */
function mgRafraichir(){ if(!mesChapitres.quand || Date.now() - mesChapitres.quand > 60000) chargerChapitres(); }
function mgAffiche(x, cls){ const f = scFiche(x.type, x.fiche); return posterEl(f && f.poster, 'w154', cls, scNomFiche(x.type, x.fiche)); }
/* Une série par ligne, la dernière touchée d'abord. */
function mgSeries(){
  const s = scEtatConnu(), g = {};
  (s ? s.chapitres : []).forEach(c=>{
    const k = c.type + ':' + c.fiche, x = g[k] = g[k] || { cle:k, type:c.type, fiche:c.fiche, quand:0, l:[], pret:0 };
    if(c.etat === 'pret') x.pret++;
    x.l.push(c); x.quand = Math.max(x.quand, mgActivite(mgLecture(c)));
  });
  return Object.keys(g).map(k=> g[k]).filter(x=> x.pret)
    .concat(Object.keys(g).map(k=> g[k]).filter(x=> !x.pret))
    .sort((a, b)=> !a.pret - !b.pret || b.quand - a.quand || scNomFiche(a.type, a.fiche).localeCompare(scNomFiche(b.type, b.fiche), 'fr'));
}

/* ============================ 5. L'écran « Mes mangas » ============================ */

/* L'ordre est figé à l'entrée : une réponse du serveur ne déplace pas une ligne
   au moment où l'on appuie dessus. */
let mgOrdre = [];
function viewMangas(){
  if(!scansOuverts()) return viewSettings();
  mgOrdre = mgSeries().map(x=> x.cle);
  chargerChapitres();
  return header('Mes mangas', { back:'goBack()' })+champMemePdf()+'<div class="wrap" id="chpcorps">'+corpsMangas()+'</div>';
}
function peindreChapitres(){
  const c = document.getElementById('chpcorps');
  if(!c || !scansOuverts()) return;
  if(view === 'mangas') c.innerHTML = corpsMangas();
  else if(view === 'chapitres') c.innerHTML = corpsChapitres();
}
function mgTete(){
  const m = mesChapitres, s = scEtatConnu();
  let h = cadreEnvoi() + loCadreMini();
  if(m.err && !s) h += '<div class="banner mgaerr" role="alert">'+esc(m.err)+' <button class="scnlien" onclick="chargerChapitres(true)">Réessayer</button></div>';
  if(!s) h += m.err ? '' : '<p class="small muted" role="status">Chargement…</p>';
  return h;
}
/* SOUS la liste, jamais au-dessus : arrivé après coup, un bandeau pousserait les lignes
   d'une hauteur entière, et on ouvrirait le chapitre d'à côté. */
function mgPied(){
  const m = mesChapitres, s = scEtatConnu();
  let h = '';
  if(m.err) h += '<div class="banner mgaerr" role="alert">'+esc(m.err)+' <button class="scnlien" onclick="chargerChapitres(true)">Réessayer</button></div>';
  if(s.ecart > 0) h += '<div class="scnmot chpbloc" role="alert"><b>Les ajouts sont bloqués</b><span>Backblaze contient '+scMo(s.ecart)+' de plus que ce que l\'app a enregistré'+
      (s.fichiers ? ' : '+scPluriel(s.fichiers, 'fichier inconnu', 'fichiers inconnus') : '')+'. Tant que l\'écart dure, le plafond gratuit n\'est plus garanti. Tes chapitres restent lisibles.</span>'+
      '<div class="chpduo"><button class="btn ghost" onclick="scReverifier()">Revérifier</button>'+
      (s.fichiers ? '<button class="btn" onclick="scPurger('+(+s.fichiers)+')">Supprimer les fichiers en trop</button>' : '')+'</div></div>';
  return h;
}
function corpsMangas(){
  const s = scEtatConnu(), l = mgSeries(), rang = x=>{ const i = mgOrdre.indexOf(x.cle); return i < 0 ? 1e6 : i; };
  let h = mgTete();
  if(!s) return h;
  l.sort((a, b)=> rang(a) - rang(b));
  if(!l.length) h += '<p class="small muted center mgavide">Aucun chapitre pour l\'instant. Ajoute un PDF : il est découpé en planches, et toi seul peux le lire.</p>';
  h += l.map(carteManga).join('');
  const pc = Math.min(100, 100 * s.pris / s.plafond), ici = lcBilan();
  return h + mgPied() + '<button class="btn ghost block mgaajout" onclick="scAjouter()"'+(s.ecart > 0 ? ' disabled' : '')+'>Ajouter un chapitre</button>'+
    '<button class="btn ghost block lotouvre" onclick="go(\'lot\',{from:\'mangas\'})">Ajouter plusieurs chapitres</button>'+
    '<div class="chpplace"><div><b>'+scMo(s.pris)+'</b><span>sur '+scMo(s.plafond)+'</span></div><div class="chpbarre'+(pc > 90 ? ' chpplein' : '')+'"><i style="width:'+pc.toFixed(1)+'%"></i></div>'+
    '<p class="small muted">Aujourd\'hui : '+scPluriel(s.jour ? s.jour.planches : 0, 'planche lue', 'planches lues')+' sur '+Number(s.maxPlanches).toLocaleString('fr-FR')+'</p>'+
    '<p class="small muted">Sur cet appareil : '+scPluriel(ici.n, 'chapitre', 'chapitres')+', '+scMo(ici.octets)+'</p></div>';
}
function carteManga(x){
  const s = mgSuite(x.type, x.fiche), v = s && s.c && mgLecture(s.c), nom = scNomFiche(x.type, x.fiche), argJs = '(\''+escJs(x.type)+'\','+(+x.fiche)+')';
  const lus = x.l.filter(c=> mgLecture(c).lu).length, coupes = x.l.filter(c=> c.etat === 'envoi').length;
  const ou = !s ? '' : s.mot === 'ajour' ? 'Tu es à jour' : 'Ch. '+scNum(s.c.numero)+' · '+(s.mot === 'cours' ? 'planche '+Math.min(v.planche + 1, s.c.nb)+'/'+s.c.nb : 'pas commencé');
  return '<div class="card mgacarte"><button class="mgaouvre" onclick="mgAllerChapitres'+argJs+'">'+mgAffiche(x, 'mgaaff')+
    '<span class="mgatxt"><b>'+esc(nom)+'</b><span>'+scPluriel(x.pret, 'chapitre', 'chapitres')+' · '+scPluriel(lus, 'lu', 'lus')+'</span>'+
      (ou ? '<span>'+esc(ou)+'</span>' : '')+(coupes ? '<span class="mgacoupe">'+scPluriel(coupes, 'envoi à reprendre', 'envois à reprendre')+'</span>' : '')+
      (s && s.c ? mgBarre(s.c, v) : '')+'</span></button>'+
    (!s ? '' : s.mot === 'ajour' ? '<button class="btn mgalire mgacalme" onclick="scAjouter'+argJs+'">Ajouter</button>'
      : '<button class="btn mgalire'+(s.mot === 'cours' ? '' : ' mgacalme')+'" onclick="mgReprendre'+argJs+'">'+(s.mot === 'cours' ? 'Reprendre' : 'Lire')+'</button>')+'</div>';
}

/* ============================ 6. Les chapitres d'une série ============================ */

function mgAllerChapitres(type, fiche){ go('chapitres', { type:type, fiche:+fiche, from:view }); }
/* Depuis un écran qui n'a plus lieu d'être (ajout fini, chapitre fini) : on revient
   à la liste si l'on en vient, sinon elle prend sa place. */
function mgVersChapitres(type, fiche){
  const p = paramsCibleRetour() || {};
  if(cibleRetour() === 'chapitres' && p.type === type && +p.fiche === +fiche) return goBack();
  go('chapitres', { type:type, fiche:+fiche, from:params.from && params.from !== 'chapitres' ? params.from : 'mangas' }, 'back', { remplacer:true });
}
function mgRecents(){ try{ return localStorage.getItem(MG_TRI) !== 'debut'; }catch(e){ return true; } }
function mgTrier(){ try{ localStorage.setItem(MG_TRI, mgRecents() ? 'debut' : 'recents'); }catch(e){} peindreChapitres(); }

function viewChapitres(){
  if(!scansOuverts()) return viewSettings();
  chargerChapitres();
  return header(params.fiche ? scNomFiche(params.type, params.fiche) : 'Chapitres', { back:'goBack()',
      right:'<button class="iconbtn" aria-label="Ajouter un chapitre" onclick="scAjouter(\''+escJs(params.type || '')+'\','+(+params.fiche || 0)+')">'+I.plus+'</button>' })+
    champMemePdf()+'<div class="wrap" id="chpcorps">'+corpsChapitres()+'</div>';
}
function corpsChapitres(){
  const s = scEtatConnu(), l = s ? s.chapitres.filter(c=> c.type === params.type && c.fiche === +params.fiche).sort((a, b)=> a.numero - b.numero) : [];
  let h = mgTete();
  if(!s) return h;
  if(!l.length) return h + mgPied() + '<p class="small muted center mgavide">Aucun chapitre pour l\'instant.</p>'+
    '<button class="btn block" onclick="scAjouter(\''+escJs(params.type || '')+'\','+(+params.fiche || 0)+')">Ajouter un chapitre</button>';
  h += '<div class="mgatri"><span>'+mgResume(l.filter(c=> c.etat === 'pret'))+'</span><button class="scnlien" onclick="mgTrier()">'+(mgRecents() ? 'Plus récents d\'abord' : 'Depuis le début')+'</button></div>';
  const bouts = [];
  let avant = null;
  l.forEach(c=>{
    if(c.etat !== 'suppression'){
      const t = avant ? mgManque(avant.numero, c.numero) : '';
      if(t) bouts.push('<p class="mgatrou">Il te manque '+esc(t)+'</p>');
      avant = c;
    }
    bouts.push(ligneChapitre(c));
  });
  return h + (mgRecents() ? bouts.reverse() : bouts).join('') + mgPied();
}
function ligneChapitre(c){
  const ici = envoiScan && envoiScan.id === c.id && scEnvoiActif(), v = mgLecture(c), n = esc(scNum(c.numero)), pret = c.etat === 'pret';
  const sous = c.etat === 'suppression' ? 'Suppression en attente' : ici ? 'Envoi en cours' : pret ? mgSous(c, v) : 'Envoi coupé, à reprendre';
  return '<div class="card chpligne'+(pret ? v.lu ? ' mgalu' : '' : ' chpcoupe')+'">'+
    '<button class="mgaouvre"'+(pret ? ' onclick="lcOuvrir(\''+escJs(c.id)+'\')"' : c.etat === 'suppression' || ici ? ' disabled' : ' onclick="scReprendre(\''+escJs(c.id)+'\')"')+'>'+
      mgVignette(c)+'<span class="mgatxt"><b>Chapitre '+n+'</b><span>'+sous+'</span>'+(pret ? mgBarre(c, v) : '')+'</span>'+
      (pret && v.lu ? '<span class="mgacoche" aria-label="Lu">'+I.check+'</span>' : '')+'</button>'+
    (c.etat === 'suppression' || ici ? '' : '<button class="iconbtn mgaplus" aria-label="Options du chapitre '+n+'" onclick="scMenuChapitre(\''+escJs(c.id)+'\')">'+I.dots+'</button>')+'</div>';
}
function scMenuChapitre(id){
  const c = scChapitre(id);
  if(!c) return;
  const x = escJs(id), lu = mgLecture(c).lu;
  openSheet('<h3>'+esc(scNomFiche(c.type, c.fiche))+' · chapitre '+esc(scNum(c.numero))+'</h3>'+
    '<p class="small muted">'+scPluriel(c.nb, 'planche', 'planches')+' · '+scMo(c.octets)+(lcComplet(id) ? ' · sur cet appareil' : '')+'</p>'+
    (c.etat === 'envoi' ? '<button class="opt" onclick="scReprendre(\''+x+'\')">Reprendre l\'envoi</button>'
      : '<button class="opt" onclick="mgMarquer(\''+x+'\','+!lu+')">Marquer comme '+(lu ? 'non lu' : 'lu')+'</button>'+
        '<button class="opt" onclick="scVoirStocke(\''+x+'\')">Voir et corriger les planches</button>')+
    '<button class="opt danger" onclick="scSupprimerChapitre(\''+x+'\')">Supprimer ce chapitre</button>');
}

/* ============================ 7. Le bloc « Manga » d'une fiche ============================

   Sur tous les animés, et sur toute série ou tout film qui a déjà un chapitre. */
function blocManga(type, fiche){
  if(!scansOuverts()) return '';
  mgRafraichir();
  /* Jamais reçu de liste : dire « aucun chapitre » serait peut-être faux. */
  if(!scEtatConnu()) return '';
  const l = mgChapitres(type, fiche), argJs = '(\''+escJs(type)+'\','+(+fiche)+')';
  if(!l.length) return type === 'tv' && estAnimeProfil(db.shows[fiche]) ? '<div class="sectitle">Manga</div><div class="card mgafiche"><b>Lis-le ici aussi</b>'+
    '<p class="small muted">Ajoute tes chapitres en PDF. Ils sont visibles par toi seul.</p>'+
    '<button class="btn block" onclick="scAjouter'+argJs+'">Ajouter un chapitre</button></div>' : '';
  const s = mgSuite(type, fiche), c = s && (s.c || s.apres), v = c && mgLecture(c), prets = l.filter(x=> x.etat === 'pret');
  return '<div class="sectitle rowt">Manga<span class="mgaresume">'+mgResume(prets)+'</span></div><div class="card mgafiche">'+
    (c ? '<div class="mgahaut">'+mgVignette(c)+'<div class="mgatxt"><b>'+(s.mot === 'ajour' ? 'Tu es à jour' : 'Chapitre '+esc(scNum(c.numero)))+'</b>'+
        '<span>'+(s.mot === 'ajour' ? 'Le chapitre '+esc(scNum(c.numero))+' est le dernier ajouté' : mgSous(c, v))+'</span>'+(s.mot === 'ajour' ? '' : mgBarre(c, v))+'</div></div>'
      : '<p class="small muted">Un envoi est à reprendre.</p>')+
    '<div class="chpduo">'+(!s ? '' : s.mot === 'ajour' ? '<button class="btn" onclick="scAjouter'+argJs+'">Ajouter un chapitre</button>'
      : '<button class="btn" onclick="mgReprendre'+argJs+'">'+MG_LIVRE+(s.mot === 'cours' ? 'Reprendre' : 'Lire')+'</button>')+
      '<button class="btn ghost" onclick="mgAllerChapitres'+argJs+'">Chapitres</button></div></div>';
}
