"use strict";
/* ===========================================================================
   LE LECTEUR — SPEC-13, LOTS C1 ET C2 (28/12/2026)

   SENS UNIQUE : de gauche à droite. La planche suivante est à DROITE, partout :
   le doigt, les bords, la barre. Aucun réglage.

   DEUX MODES. « Page » : une planche à la fois. « Défilement » : les planches collées
   les unes sous les autres, dans un vrai défilement du navigateur (§6).

   QUELQUES PLANCHES DANS LA PAGE, jamais plus : trois en mode Page, celles d'un écran
   autour de l'affiché en défilement. Décodée, une planche pèse environ 4,6 Mo ;
   soixante et une feraient recharger l'app par iOS.

   LE RETOUR EN ARRIÈRE part des 28 premiers points (`swipeBack`, app-02), et de là
   seulement. Partout ailleurs, glisser vers la droite rend la planche précédente.
   Zoomé, le doigt déplace la planche et rien d'autre.

   UN CHAPITRE S'OUVRE ENTIER OU PAS DU TOUT : le serveur compte et signe toutes les
   planches d'un coup. À la limite du jour, il refuse avant la première, donc
   jamais de planche vide au milieu.
   =========================================================================== */

/* ============================ 1. Les planches gardées ============================

   Épargnées par les mises à jour (`GARDES`, sw.js), effacées à la déconnexion et au
   refus du serveur. iOS peut les effacer sans prévenir : l'index dit ce qu'on CROIT
   avoir, le cache est toujours relu avant d'ouvrir. */
const LC_CACHE = 'scans-lecture', LC_INDEX = 'ms.scans.local', LC_MAX = 300e6;
const lcVignettes = {};
let lcLocal = null, lcGen = 0, lcMenageFait = false;
/* Les chapitres en train d'arriver. Quitter l'écran ne les arrête pas : y revenir doit
   retrouver le même, pas le redemander et le compter deux fois dans la journée. */
const lcVols = {};

function lcAdresse(id, cle){ return location.origin + '/__lecture/' + id + '/' + cle; }
async function lcOuvrirCache(){ try{ return await caches.open(LC_CACHE); }catch(e){ return null; } }
function lcIndex(){
  const uid = db.auth && db.auth.uid;
  if(!lcLocal || lcLocal.uid !== uid){
    let x = null; try{ x = JSON.parse(localStorage.getItem(LC_INDEX)); }catch(e){}
    lcLocal = x && x.uid === uid && x.l ? x : { uid:uid, l:{} };
  }
  return lcLocal.l;
}
function lcGarderIndex(){ try{ localStorage.setItem(LC_INDEX, JSON.stringify(lcLocal)); }catch(e){} }
function lcComplet(id){ const x = lcIndex()[id]; return !!(x && x.plein); }
function lcBilan(){
  const l = lcIndex(), k = Object.keys(l).filter(id=> l[id].plein);
  return { n:k.length, octets:k.reduce((s, id)=> s + l[id].octets, 0) };
}
function lcOublier(){
  lcGen++; lcFermer(); lcLocal = null; lcMenageFait = false;
  Object.keys(lcVols).forEach(k=>{ delete lcVols[k]; });
  Object.keys(lcVignettes).forEach(lcJeterVignette);
  try{ localStorage.removeItem(LC_INDEX); localStorage.removeItem(LC_MODES); localStorage.removeItem(LC_REGLAGES); }catch(e){}
  if(typeof caches !== 'undefined') caches.delete(LC_CACHE).catch(()=>{});
}
function lcJeterVignette(id){ if(lcVignettes[id]){ URL.revokeObjectURL(lcVignettes[id]); delete lcVignettes[id]; } }
async function lcJeterChapitre(id){
  const x = lcIndex()[id];
  if(!x) return;
  delete lcIndex()[id]; lcGarderIndex(); lcJeterVignette(id);
  const k = await lcOuvrirCache();
  if(k) for(const c of x.pl.map(p=> p[0]).concat('vignette')) await k.delete(lcAdresse(id, c)).catch(()=>{});
}
/* Les plus anciennement OUVERTS partent d'abord. Jamais celui qu'on est en train de
   lire : préparer le suivant ne doit pas lui retirer ses planches. */
function lcFairePlace(id, octets){
  const l = lcIndex(), lu = lc && lc.id !== id && l[lc.id] ? lc.id : '';
  const autres = Object.keys(l).filter(x=> x !== id && x !== lu).sort((a, b)=> l[a].vu - l[b].vu);
  let total = autres.reduce((s, x)=> s + l[x].octets, 0) + octets + (lu ? l[lu].octets : 0);
  while(total > LC_MAX && autres.length){ const x = autres.shift(); total -= l[x].octets; lcJeterChapitre(x); }
}
/* Un chapitre supprimé ailleurs part aussi d'ici. Une fois par ouverture de l'app,
   le cache est comparé à l'index : l'un peut disparaître sans l'autre. */
async function lcMenage(chapitres){
  const vivants = {}; chapitres.forEach(c=>{ if(c.etat === 'pret') vivants[c.id] = 1; });
  for(const id of Object.keys(lcIndex())) if(!vivants[id]) await lcJeterChapitre(id);
  if(lcMenageFait) return;
  lcMenageFait = true;
  try{
    if(!await caches.has(LC_CACHE)) return;
    const k = await caches.open(LC_CACHE), vus = {};
    for(const r of await k.keys()){
      const [id, cle] = r.url.split('/__lecture/')[1].split('/'), x = lcIndex()[id];
      if(!x || (cle !== 'vignette' && !x.pl.some(p=> p[0] === cle))) await k.delete(r);
      else if(cle !== 'vignette') vus[id] = (vus[id] || 0) + 1;
    }
    const l = lcIndex();
    Object.keys(l).forEach(id=>{ if(l[id].plein && (vus[id] || 0) < l[id].pl.length) l[id].plein = false; });
    lcGarderIndex();
  }catch(e){}
}

/* La vignette est fabriquée une fois, petite : la liste n'ouvre jamais une planche
   entière pour en montrer 52 points de large. */
async function lcFaireVignette(id, blob){
  const u = URL.createObjectURL(blob);
  try{
    const im = new Image(); im.src = u; await im.decode();
    const t = document.createElement('canvas'), w = im.naturalWidth, h = Math.min(im.naturalHeight, w * 1.4);
    t.width = 156; t.height = 218;
    t.getContext('2d').drawImage(im, 0, 0, w, h, 0, 0, 156, 218);
    return await new Promise(f=> t.toBlob(f, 'image/jpeg', 0.8));
  }catch(e){ return null; }finally{ URL.revokeObjectURL(u); }
}
async function lcChargerVignette(id){
  if(lcVignettes[id]) return;
  const g = lcGen, k = await lcOuvrirCache(), x = lcIndex()[id];
  if(!k || !x) return;
  let r = await k.match(lcAdresse(id, 'vignette'));
  if(!r){
    const p = await k.match(lcAdresse(id, x.pl[0][0])), b = p && await lcFaireVignette(id, await p.blob());
    if(!b || g !== lcGen) return;
    r = new Response(b);
    await k.put(lcAdresse(id, 'vignette'), r.clone()).catch(()=>{});
  }
  const b = await r.blob();
  if(g !== lcGen || lcVignettes[id] || !b.size) return;
  lcVignettes[id] = URL.createObjectURL(b);
  document.querySelectorAll('[data-mgavig="'+id+'"]').forEach(el=>{ el.innerHTML = '<img alt="" src="'+lcVignettes[id]+'">'; });
}

/* ============================ 2. Ouvrir ============================ */

/* `lc` est le chapitre à l'écran. Un téléchargement continue sur SON objet même
   quand on a quitté l'écran : ses planches sont déjà comptées dans la journée. */
let lc = null;
const LC_PATIENCE = 45000;

/* Le chapitre suivant PREND LA PLACE du précédent dans l'historique : le retour
   ramène là d'où l'on a ouvert le lecteur, pas au chapitre d'avant. */
async function lcOuvrir(id){
  if(view === 'lecteur') await scFermerFeuille();
  if(view === 'lecteur') return go('lecteur', { id:id, from:params.from }, 'none', { remplacer:true });
  go('lecteur', { id:id, from:view }, 'enter');
}
function viewLecteur(){
  if(!scansOuverts()) return viewSettings();
  setTimeout(lcInstaller, 0);
  const c = scChapitre(params.id);
  return '<div class="lctecran" id="lctecran" data-id="'+esc(params.id || '')+'">'+
    '<div class="lctscene" id="lctscene"><div class="lctbande" id="lctbande"></div></div>'+
    '<div class="lctvoile" id="lctvoile" style="opacity:'+lcVoile()+'"></div>'+
    '<div class="lcthaut" id="lcthaut"><button class="iconbtn" aria-label="Quitter la lecture" onclick="goBack()">'+I.back+'</button>'+
      '<div class="lctnom"><span>'+esc(c ? scNomFiche(c.type, c.fiche) : '')+'</span><b>'+(c ? 'Chapitre '+esc(scNum(c.numero)) : 'Chapitre')+'</b></div>'+
      '<button class="lcttourner" id="lcttourner" onclick="lcTourner()" hidden>Tourner</button>'+
      '<button class="iconbtn" id="lctregler" aria-label="Réglages de lecture" onclick="lcOuvrirReglages()">'+LC_CURSEURS+'</button></div>'+
    '<div class="lctailleurs" id="lctailleurs" hidden></div>'+
    '<div class="lctbas" id="lctbas"></div></div>';
}
/* L'app se redessine toute seule (une synchronisation finie). Le lecteur, lui, reste
   en place : le reconstruire perdrait le zoom et ferait clignoter la planche. */
function lcEnPlace(){
  const e = document.getElementById('lctecran');
  return !!(e && lc && lc.id === params.id && e.dataset.id === params.id && scansOuverts());
}
function lcInstaller(){
  const s = document.getElementById('lctscene');
  if(view !== 'lecteur' || !s) return;
  if(!s.dataset.arme){ s.dataset.arme = '1'; lcArmer(s); }
  if(!lc || lc.id !== params.id) return lcDemarrer(params.id);
  lcDessiner();
}
function lcFermer(){
  if(!lc) return;
  const l = lc; lc = null; l.ferme = true;
  clearTimeout(l.touche); lcArreter(l);
  Object.keys(l.img).forEach(k=> lcLacher(l, k));
  if(l.eveil) l.eveil.release().catch(()=>{});
  mgEnvoyer();
}
function lcDire(l, err){
  l.refus = err.refus;
  if(l !== lc){ l.phase = 'erreur'; return; }
  l.phase = err.refus === 'jour' ? 'limite' : 'erreur'; l.err = err.message; l.reseau = err.code === 'reseau';
  lcDessiner();
}
/* Une planche affichée peut être faite de plusieurs images (recollées au lot B). */
function lcPlanches(pl){
  const r = [];
  pl.forEach(p=>{
    const im = { c:p[0], w:p[1], h:p[2] };
    if(p[3] && r.length) r[r.length-1].im.push(im); else r.push({ cle:p[0], im:[im] });
  });
  r.forEach(p=>{ p.w = Math.max.apply(null, p.im.map(x=> x.w)); p.h = p.im.reduce((s, x)=> s + x.h * p.w / x.w, 0); });
  return r;
}
async function lcDemarrer(id){
  const suite = lc && lc.suite;
  lcFermer();
  const c = scChapitre(id), vol = lcVols[id] || (suite && suite.id === id && suite.volatile && suite.gen === lcGen ? suite : null);
  if(vol && c && vol.c.maj === c.maj){
    lc = vol; vol.ferme = false; vol.barres = true; vol.z = 1; vol.x = vol.y = 0; vol.tourne = false;
    vol.defil = lcModeDe(c); vol.f = null; vol.main = false;
    Object.assign(vol, { reste:false, limite:false, echec:false, doigts:0, prepa:null });
    if(vol.phase === 'pret') vol.i = lcDepart(vol, mgLecture(c));
    lcDessiner(); lcVeiller();
    return;
  }
  const l = lc = lcNeuf(id, c);
  lcDessiner(); lcVeiller();
  await lcLancer(l, id, c);
}
function lcNeuf(id, c){
  return { id:id, c:c, phase:'attente', pl:[], img:{}, urls:{}, i:0, z:1, x:0, y:0, barres:true, gen:lcGen,
    defil:lcModeDe(c), f:null, main:false, connu:c && c.lecture ? c.lecture.maj : 0 };
}
async function lcLancer(l, id, c){
  lcVols[id] = l;
  try{ await lcCharger(l, id, c); }finally{ if(lcVols[id] === l && !l.encours) delete lcVols[id]; }
}
async function lcCharger(l, id, c){
  if(!c || c.etat !== 'pret') return lcDire(l, scErreur('absent', 'Ce chapitre n\'est plus disponible.'));
  const vieux = lcIndex()[id], cache = await lcOuvrirCache();
  /* Corrigé depuis (planche retirée, ordre changé) : on redemande l'ordre, ce qui ne
     compte pas dans la limite. Sans réseau, l'ancien ordre vaut mieux que rien. */
  let pl = vieux && vieux.pl, manque = null, rep = null, coupe = null, maj = c.maj;
  try{
    if(vieux && vieux.maj !== c.maj)
      try{ rep = await scServeur({ action:'lire', id:id, cles:[] }); pl = null; }catch(e){ if(e.refus) throw e; maj = vieux.maj; }   // panne : à redemander la prochaine fois
    if(rep) pl = rep.planches.map(p=> [p.c, p.w, p.h, p.g ? 1 : 0]);
    if(pl){
      manque = [];
      const la = {};
      if(cache) await Promise.all(pl.map(async p=>{ if(await cache.match(lcAdresse(id, p[0]))) la[p[0]] = 1; }));
      pl.forEach(p=>{ if(!la[p[0]]) manque.push(p[0]); });
    }
    if(l.ferme) return;
    if(!manque || manque.length)
      try{
        rep = await scServeur({ action:'lire', id:id, cles:manque || undefined });
        rep.planches.forEach(p=>{ if(p.url) l.urls[p.c] = p.url; });
        if(!pl) pl = rep.planches.map(p=> [p.c, p.w, p.h, p.g ? 1 : 0]);
      }catch(e){
        /* Hors connexion, ou serveur en panne, avec une partie du chapitre : on lit cette partie. */
        if(e.refus || !pl || manque.length === pl.length) throw e;
        coupe = e;
      }
  }catch(e){ if(e.refus === 'introuvable') chargerChapitres(true); return lcDire(l, e); }
  if(l.gen !== lcGen || !pl.length) return;
  pl.forEach(p=>{ l.img[p[0]] = { e:!manque || manque.indexOf(p[0]) >= 0 ? coupe ? 'rate' : 'attente' : 'local' }; });
  lcFairePlace(id, c.octets);
  /* La première planche a changé : la vignette aussi. */
  if(vieux && vieux.pl[0][0] !== pl[0][0]){ lcJeterVignette(id); if(cache) cache.delete(lcAdresse(id, 'vignette')).catch(()=>{}); }
  lcIndex()[id] = { vu:Date.now(), maj:maj, octets:c.octets, pl:pl, plein:!!manque && !manque.length };
  lcGarderIndex();
  try{ if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(()=>{}); }catch(e){}
  l.pl = lcPlanches(pl);
  l.i = lcDepart(l, mgLecture(c)); l.phase = 'pret';
  if(l === lc) lcDessiner();
  if(Object.keys(l.urls).length) lcTelecharger(l, cache);
  if(!mesChapitres.quand || Date.now() - mesChapitres.quand > 15000) chargerChapitres(true); else lcAilleurs();
}
/* Lu : on le relit depuis le début. Sinon la planche exacte, retrouvée par son
   image : son rang a pu changer. */
function lcDepart(l, v){
  if(v.lu) return 0;
  const i = v.cle ? lcRang(l, v.cle) : -1;
  return i >= 0 ? i : Math.max(0, Math.min(v.planche, l.pl.length - 1));
}
function lcRang(l, cle){ return l.pl.findIndex(p=> p.im.some(x=> x.c === cle)); }

/* ============================ 3. Télécharger ============================ */

/* L'AFFICHÉE D'ABORD, ET SEULE : lancée avec trois autres, elle partagerait le
   réseau avec elles et arriverait en dernier. Puis la suite, puis ce qui précède. */
async function lcTelecharger(l, cache){
  if(l.encours) return;
  l.encours = true; lcVols[l.id] = l;
  const suivante = ()=>{
    const n = l.pl.length;
    for(let k = 0; k < n; k++){
      const p = l.pl[(l.i + k) % n], x = p && p.im.find(x=> l.img[x.c].e === 'attente' && l.urls[x.c]);
      if(x) return x.c;
    }
    return null;
  };
  const une = async cle=>{
    const im = l.img[cle]; im.e = 'charge';
    for(let essai = 0; essai < 2; essai++){
      const ctrl = new AbortController(), t = setTimeout(()=> ctrl.abort(), LC_PATIENCE);
      try{
        const r = await fetch(l.urls[cle], { signal:ctrl.signal });
        if(!r.ok) break;                       // adresse périmée : il en faut une autre
        const b = await r.blob();
        if(!b.size) break;
        if(l.gen !== lcGen) return;
        let garde = false;
        /* Évincé pendant qu'il arrivait : ses images ne seraient comptées nulle part. */
        if(cache && lcIndex()[l.id]) try{ await cache.put(lcAdresse(l.id, cle), new Response(b)); garde = true; }catch(e){}
        if(garde && l.gen === lcGen && !lcIndex()[l.id]){ garde = false; await cache.delete(lcAdresse(l.id, cle)).catch(()=>{}); }
        if(l.gen !== lcGen){ if(cache) caches.delete(LC_CACHE).catch(()=>{}); return; }
        /* Appareil plein : la planche reste en mémoire, le temps de la lecture. */
        im.e = 'local'; if(!garde){ im.blob = b; l.volatile = true; }
        lcArrivee(l, cle);
        return;
      }catch(e){ if(navigator.onLine === false) break; }
      finally{ clearTimeout(t); }
    }
    im.e = 'rate'; delete l.urls[cle]; lcArrivee(l, cle);
  };
  const premiere = suivante();
  if(premiere) await une(premiere);
  const ouvrier = async ()=>{ for(let c; l.gen === lcGen && (c = suivante());) await une(c); };
  await Promise.all([ouvrier(), ouvrier(), ouvrier(), ouvrier()]);
  l.encours = false; if(lcVols[l.id] === l) delete lcVols[l.id];
  if(l.gen !== lcGen) return;
  const x = lcIndex()[l.id];
  if(x && !l.volatile && Object.keys(l.img).every(k=> l.img[k].e === 'local')){ x.plein = true; lcGarderIndex(); lcChargerVignette(l.id); }
  if(l === lc) lcCompterRecu();
}
function lcArrivee(l, cle){ if(l === lc){ const i = lcRang(l, cle); if(l.defil || Math.abs(i - l.i) <= 1) lcPoser(); lcCompterRecu(); } }
/* Les planches ratées, avec des adresses neuves. Au retour du réseau, au réveil de
   l'écran, ou à la main. */
async function lcRelancer(){
  const l = lc;
  if(!l) return;
  if(l.phase === 'erreur' && l.reseau) return lcDemarrer(l.id);
  const cles = Object.keys(l.img).filter(k=> l.img[k].e === 'rate');
  if(l.phase !== 'pret' || !cles.length || l.relance) return;
  l.relance = true; cles.forEach(k=>{ l.img[k].e = 'attente'; }); lcPoser();
  try{
    (await scServeur({ action:'lire', id:l.id, cles:cles })).planches.forEach(p=>{ if(p.url) l.urls[p.c] = p.url; });
  }catch(e){ if(l === lc) toast(e.message); }
  cles.forEach(k=>{ if(!l.urls[k]) l.img[k].e = 'rate'; });
  l.relance = false;
  if(l !== lc) return;
  lcPoser(); lcTelecharger(l, await lcOuvrirCache());
}
function lcRevenu(){ if(!lc) return; lcVeiller(); lcRelancer(); chargerChapitres(true); }
/* iOS rend l'écran verrouillable dès qu'on quitte l'app : à redemander au retour. */
async function lcVeiller(){
  const l = lc;
  try{ const v = await navigator.wakeLock.request('screen'); if(l !== lc) v.release(); else l.eveil = v; }catch(e){}
}

/* L'image d'une planche, sortie du cache au moment où elle sert. */
async function lcSortir(l, cle){
  const im = l.img[cle];
  if(im.url || im.sort || im.e !== 'local') return;
  im.sort = true;
  let b = im.blob;
  if(!b){ const k = await lcOuvrirCache(), r = k && await k.match(lcAdresse(l.id, cle)); b = r && await r.blob(); }
  im.sort = false;
  if(l !== lc) return;
  if(b && b.size) im.url = URL.createObjectURL(b);
  else{ im.e = 'rate'; const x = lcIndex()[l.id]; if(x){ x.plein = false; lcGarderIndex(); } }   // iOS l'a effacée entre-temps
  lcPoser();
}
function lcLacher(l, cle){ const im = l.img[cle]; if(im.url){ URL.revokeObjectURL(im.url); im.url = ''; } }

/* ============================ 4. Dessiner ============================ */

function lcDessiner(){
  const b = document.getElementById('lctbande'), s = document.getElementById('lctscene');
  if(!b || !lc) return;
  const defil = lc.defil && lc.phase === 'pret';
  s.classList.toggle('lctdefil', defil); s.classList.toggle('lctloupe', defil && lc.z > 1);
  b.classList.remove('lctdoux'); b.style.transform = '';
  if(!defil){ b.style.height = ''; s.scrollTop = 0; }
  if(lc.phase !== 'pret') b.innerHTML = lcMessage(lc);
  else{ b.innerHTML = ''; if(defil) lcCaler(); else{ lcPoser(); lcPlacer(0); } }
  lcBarres();
}
function lcMessage(l){
  if(l.phase === 'attente') return '<div class="lctpage"><div class="lctmot" role="status"><i class="lctrond"></i><span>Ouverture…</span></div></div>';
  const d = new Date(), h = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).getHours();
  const ici = (scEtatConnu() || { chapitres:[] }).chapitres.filter(c=> c.id !== l.id && c.etat === 'pret' && lcComplet(c.id)).slice(0, 6);
  return '<div class="lctpage"><div class="lctmot" role="alert">'+
    (l.phase === 'limite' ? '<b>Limite du jour atteinte</b><span>Ce chapitre s\'ouvrira après '+h+' h, cette nuit.</span>' : '<b>Ce chapitre ne s\'ouvre pas</b><span>'+esc(l.err)+'</span>'+
      (l.reseau ? '<span>Il n\'est pas encore sur cet appareil.</span>' : '')+'<button class="btn" onclick="lcDemarrer(\''+escJs(l.id)+'\')">Réessayer</button>')+
    (ici.length ? '<span class="lctici">Déjà sur cet appareil :</span>'+ici.map(c=> '<button class="btn ghost" onclick="lcOuvrir(\''+escJs(c.id)+'\')">'+esc(scNomFiche(c.type, c.fiche))+' · '+esc(scNum(c.numero))+'</button>').join('') : '')+
    '</div></div>';
}
/* Garde les nœuds déjà posés : reconstruire la planche affichée la ferait
   clignoter. `data-etat` dit ce qui y est dessiné. */
function lcPoser(){
  const l = lc, b = document.getElementById('lctbande');
  if(!l || !b || l.phase !== 'pret') return;
  const n = l.pl.length, veut = {};
  const [a, z, a2, z2] = l.vue = lcPortee(l);
  for(let i = Math.max(0, a); i <= Math.min(n, z); i++) veut[i] = lcEtatPage(l, i);
  Array.from(b.children).forEach(el=>{ if(!(el.dataset.i in veut)) el.remove(); });
  Object.keys(veut).forEach(i=>{
    let el = b.querySelector('[data-i="'+i+'"]');
    if(!el){ el = document.createElement('div'); el.className = 'lctpage'; el.dataset.i = i; if(!l.defil) el.style.left = (100 * i)+'%'; b.appendChild(el); }
    if(l.defil){ el.style.top = l.T[i]+'px'; el.style.height = (l.T[+i+1] - l.T[i])+'px'; }
    if(el.dataset.etat !== veut[i]){ el.dataset.etat = veut[i]; el.innerHTML = lcPage(l, +i); }
  });
  /* Les images hors de portée rendent leur mémoire. */
  l.pl.forEach((p, i)=>{ if(i < a2 || i > z2) p.im.forEach(x=> lcLacher(l, x.c)); });
  /* Sans toucher à la bande : une planche qui arrive ne coupe pas le geste en cours. */
  lcTransfo();
  lcPeindreCompte(l);
}
/* Les planches à montrer, puis celles dont on garde l'image. */
function lcPortee(l){
  if(!l.defil) return [l.i - 1, l.i + 1, l.i - 2, l.i + 2];
  const y = document.getElementById('lctscene').scrollTop, a = lcSous(l, y - l.H), z = lcSous(l, y + 2 * l.H);
  return [a, z, a - 1, z + 1];
}
function lcEtatPage(l, i){
  if(i >= l.pl.length) return 'fin' + JSON.stringify([l.c.numero, (mgApres(l.c, 1) || {}).id, !!l.limite, lcReglages().chaine]);
  const p = l.pl[i], im = p.im.map(x=> l.img[x.c]);
  if(im.some(x=> x.e === 'rate')) return 'rate';
  p.im.forEach(x=> lcSortir(l, x.c));
  return im.every(x=> x.url) ? 'ok ' + (l.defil ? '' : lcTaille(l, i).join()) + im[0].url : 'attente';
}
function lcPage(l, i){
  if(i >= l.pl.length) return lcFin(l);
  const p = l.pl[i], im = p.im.map(x=> l.img[x.c]);
  if(im.some(x=> x.e === 'rate')) return '<div class="lctmot"><b>Planche '+(i+1)+' non chargée</b><span>Vérifie ta connexion, puis réessaie.</span><button class="btn" onclick="lcRelancer()">Réessayer</button></div>';
  if(!im.every(x=> x.url)) return '<div class="lctmot" role="status"><i class="lctrond"></i><span>Planche '+(i+1)+'</span></div>';
  const [w, h] = l.defil ? ['100%', '100%'] : lcTaille(l, i).map(x=> x+'px');
  return '<div class="lctimg" style="width:'+w+';height:'+h+'">'+p.im.map((x, k)=>
    '<img alt="'+(k ? '' : 'Planche '+(i+1))+'" draggable="false" decoding="async" src="'+esc(im[k].url)+'" style="height:'+(100 * x.h * p.w / x.w / p.h)+'%">').join('')+'</div>';
}
function lcTaille(l, i){
  const s = document.getElementById('lctscene'), W = s.clientWidth, H = s.clientHeight, p = l.pl[i], t = l.tourne && i === l.i;
  const k = t ? Math.min(H / p.w, W / p.h) : Math.min(W / p.w, H / p.h);
  return [Math.round(p.w * k), Math.round(p.h * k)];
}
function mgApres(c, sens){
  const l = mgPrets(c.type, c.fiche), i = l.findIndex(x=> x.id === c.id);
  return i < 0 ? null : l[i + sens] || null;
}
function lcFin(l){
  const s = mgApres(l.c, 1), n = s && esc(scNum(s.numero)), trou = s && mgManque(l.c.numero, s.numero), fJs = '(\''+escJs(l.c.type)+'\','+(+l.c.fiche)+')';
  return '<div class="lctmot lctfin"><i class="lctcoche">'+I.check+'</i><b>Chapitre '+esc(scNum(l.c.numero))+' terminé</b>'+
    (!s ? '<span>Tu es à jour : c\'est le dernier chapitre ajouté.</span><button class="btn" onclick="scAjouter'+fJs+'">Ajouter un chapitre</button>'
      : trou ? '<div class="scnmot"><b>Il te manque '+esc(trou)+'</b><span>Le suivant enregistré est le '+n+'.</span></div><button class="btn" onclick="lcOuvrir(\''+escJs(s.id)+'\')">Lire quand même le chapitre '+n+'</button>'
      : lcSuiteAuto(l, n)+'<button class="btn" onclick="lcOuvrir(\''+escJs(s.id)+'\')">Chapitre suivant</button>')+
    '<button class="btn ghost" onclick="mgVersChapitres'+fJs+'">Mes chapitres</button></div>';
}
function lcBarres(){
  const l = lc, e = document.getElementById('lctecran');
  if(!l || !e) return;
  const pret = l.phase === 'pret', n = l.pl.length, fin = pret && l.i >= n, i = Math.min(l.i, n - 1);
  e.classList.toggle('lctnu', pret && !l.barres && !fin);
  const t = document.getElementById('lcttourner'), p = l.pl[l.i];
  t.hidden = l.defil || !(p && p.w > p.h); t.textContent = l.tourne ? 'Remettre droit' : 'Tourner';
  const b = document.getElementById('lctbas');
  document.getElementById('lctregler').style.visibility = pret ? '' : 'hidden';
  lcMarquerMode(l);                          // la feuille des réglages peut être ouverte sur l'écran de fin
  if(!pret || fin){ b.innerHTML = ''; return; }
  if(!b.firstChild){
    const pas = (sens, nom, trace)=> '<button class="iconbtn" aria-label="'+nom+'" onclick="lcVoisin('+sens+')"'+(mgApres(l.c, sens) ? '' : ' disabled')+'>'+
      '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="'+trace+'"/></svg></button>';
    b.innerHTML = '<div class="lctrang">'+pas(-1, 'Chapitre précédent', 'M18 6v12l-9-6zM6 6v12')+
      '<input type="range" id="lctcurseur" aria-label="Planche" min="1" step="1" oninput="lcTenir(+this.value)" onchange="lcLacherCurseur(+this.value)">'+
      pas(1, 'Chapitre suivant', 'M6 6v12l9-6zM18 6v12')+'</div><div class="lctpied"><span><b id="lctou"></b><i id="lctrecu"></i></span>'+lcBoutonsMode()+'</div>';
  }
  lcMarquerMode(l);
  const c = document.getElementById('lctcurseur');
  c.max = n; if(!l.tient){ c.value = i + 1; lcCompter(i + 1); }
  lcCompterRecu();
}
/* Une planche qui arrive ne touche qu'à ce compteur : reposer le curseur l'arracherait
   au doigt qui le tient. */
function lcTenir(n){ if(lc) lc.tient = true; lcCompter(n); }
function lcLacherCurseur(n){ if(!lc) return; lc.tient = false; lcAller(n - 1); lcBarres(); }
function lcCompterRecu(){
  const l = lc, el = document.getElementById('lctrecu');
  if(!l || !el) return;
  const recu = Object.keys(l.img).filter(k=> l.img[k].e === 'local').length, total = Object.keys(l.img).length;
  el.textContent = recu < total ? 'Reçu : ' + recu + ' sur ' + total : l.volatile ? '' : 'Sur cet appareil';
}
function lcCompter(n){ document.getElementById('lctou').textContent = n + ' sur ' + lc.pl.length; }
function lcVoisin(sens){
  const s = lc && mgApres(lc.c, sens);
  if(!s) return;
  const trou = sens > 0 && mgManque(lc.c.numero, s.numero);
  if(trou) return mgOuvrirSuite(lc.c.type, lc.c.fiche, { mot:'suivant', c:s, apres:lc.c });
  lcOuvrir(s.id);
}

/* ============================ 5. Tourner les pages ============================ */

const LC_BORD = 28;      // le même que `swipeBack` : en deçà, le doigt quitte la lecture
function lcZoome(){ return !!lc && lc.z > 1; }
function lcPlacer(dx, doux){
  const b = document.getElementById('lctbande'), l = lc;
  if(!b || !l || l.defil) return;
  b.classList.toggle('lctdoux', !!doux);
  b.style.transform = 'translate3d(calc('+(-100 * l.i)+'% + '+dx+'px),0,0)';
  lcTransfo();
}
function lcTransfo(){
  const l = lc;
  if(l.defil) return;
  const im = document.querySelector('#lctbande [data-i="'+l.i+'"] .lctimg');
  if(im) im.style.transform = l.z > 1 || l.tourne ? 'translate('+l.x+'px,'+l.y+'px) scale('+l.z+')'+(l.tourne ? ' rotate(90deg)' : '') : '';
}
/* N'agrandit jamais vers le vide : la planche ne quitte pas les bords. */
function lcZoomer(z, x, y){
  const l = lc, s = document.getElementById('lctscene');
  if(!l.pl[l.i]) return;
  let [w, h] = lcTaille(l, l.i); if(l.tourne) [w, h] = [h, w];
  l.z = Math.max(1, Math.min(4, z));
  const mx = Math.max(0, (w * l.z - s.clientWidth) / 2), my = Math.max(0, (h * l.z - s.clientHeight) / 2);
  l.x = Math.max(-mx, Math.min(mx, x)); l.y = Math.max(-my, Math.min(my, y));
  lcPlacer(0);
}
function lcAller(i, doux){
  const l = lc;
  if(!l || l.phase !== 'pret') return;
  i = Math.max(0, Math.min(l.pl.length, i));
  if(i === l.i && !l.defil) return lcPlacer(0, doux);
  l.i = i; l.z = 1; l.x = l.y = 0; l.tourne = false;
  if(l.defil){ l.f = null; lcCaler(); } else lcPoser();
  lcPlacer(0, doux && !matchMedia('(prefers-reduced-motion: reduce)').matches); lcBarres();
  if(i < l.pl.length) lcArreter(l); else lcAuBout(l);
  if(doux) lcVersLaFin(l);
  if(i < l.pl.length) mgNoter(l.c, i, l.pl[i].cle);
  /* « Lu » se gagne en ARRIVANT au bout. Poser le curseur sur la dernière planche, y
     reprendre sa lecture ou changer de mode n'est pas l'avoir lue. */
  if(i >= l.pl.length || (doux && !l.defil && i === l.pl.length - 1)) mgFini(l.c);
}
function lcTourner(){ const l = lc; if(!l) return; l.tourne = !l.tourne; l.z = 1; l.x = l.y = 0; lcPoser(); lcBarres(); }

/* Des évènements de pointeur : le doigt et la souris passent par le même chemin.
   `touch-action:none` sur la scène empêche iOS de prendre le geste pour lui. */
function lcArmer(s){
  const doigts = new Map();
  let g = null, tape = 0, tx = 0, ty = 0;
  const milieu = ()=>{ const [a, b] = Array.from(doigts.values()), r = s.getBoundingClientRect();
    return { d:Math.hypot(a.x - b.x, a.y - b.y) || 1, x:(a.x + b.x) / 2 - r.left - r.width / 2, y:(a.y + b.y) / 2 - r.top - r.height / 2 }; };
  const oublierTape = ()=>{ if(lc) clearTimeout(lc.touche); tape = 0; };
  s.addEventListener('gesturestart', e=> e.preventDefault());
  /* En défilement, un doigt appartient au navigateur ; deux, à l'app. */
  const deux = e=>{ if(lc && lc.defil && e.touches.length > 1 && e.cancelable) e.preventDefault(); };
  s.addEventListener('touchstart', deux, { passive:false });
  s.addEventListener('touchmove', deux, { passive:false });
  s.addEventListener('wheel', ()=>{ if(lc) lc.main = true; }, { passive:true });
  s.addEventListener('scroll', lcDefiler, { passive:true });
  s.addEventListener('pointerdown', e=>{
    if(!lc || lc.phase !== 'pret' || (e.pointerType === 'mouse' && e.button)) return;
    lc.main = true;
    doigts.set(e.pointerId, { x:e.clientX, y:e.clientY }); lc.doigts = doigts.size;
    if(doigts.size === 1) g = { x:e.clientX, y:e.clientY, t:Date.now(), x0:lc.x, y0:lc.y, sorte:'', dx:0, bouton:!!e.target.closest('button'),
      cy:lcCentre(lc), lance:lc.defil && Date.now() - (lc.quand || 0) < 120,      // poser le doigt pour arrêter l'élan n'est pas un appui
      bord:e.pointerType !== 'mouse' && e.clientX <= LC_BORD && lc.z === 1 };
    else if(doigts.size === 2 && lc.i < lc.pl.length && !(g && g.bord && g.sorte)){
      const m = milieu(); oublierTape();
      g = { sorte:'pince', m:m, z:lc.z, x0:lc.x, y0:lc.y, cy:lcCentre(lc) }; lcPlacer(0);
    }
  });
  s.addEventListener('pointermove', e=>{
    const p = doigts.get(e.pointerId);
    if(!p || !g || !lc) return;
    p.x = e.clientX; p.y = e.clientY;
    if(g.sorte === 'pince'){
      if(doigts.size < 2) return;
      const m = milieu(), z = Math.max(1, Math.min(4, g.z * m.d / g.m.d)), k = z / g.z;
      if(lc.defil) return lcLoupe(z, m.x - (g.m.x - g.x0) * k, g.cy + g.m.y / g.z - m.y / z);
      return lcZoomer(z, m.x - (g.m.x - g.x0) * k, m.y - (g.m.y - g.y0) * k);
    }
    if(doigts.size > 1 || g.sorte === 'mort') return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if(!g.sorte){
      if(Math.hypot(dx, dy) < 9) return;
      oublierTape();
      /* Tournée, la planche se lit téléphone couché : « à droite » est en bas. */
      const u = lc.tourne ? dy : dx, v = lc.tourne ? dx : dy;
      g.sorte = lc.z > 1 ? 'bouge' : lc.defil || g.bord || Math.abs(u) < Math.abs(v) ? 'mort' : 'page';
      if(g.sorte === 'mort') return;
      try{ s.setPointerCapture(e.pointerId); }catch(x){}
    }
    if(g.sorte === 'bouge' && lc.defil) return lcLoupe(lc.z, g.x0 + dx, g.cy - dy / lc.z);
    if(g.sorte === 'bouge') return lcZoomer(lc.z, g.x0 + dx, g.y0 + dy);
    g.dx = lc.tourne ? dy : dx;
    if(!lc.tourne) lcPlacer((lc.i === 0 && dx > 0) || (lc.i === lc.pl.length && dx < 0) ? dx / 3 : dx);
  });
  const lever = e=>{
    const la = doigts.delete(e.pointerId);
    if(lc) lc.doigts = doigts.size;
    if(!la || !g || !lc) return;
    const f = g;
    if(f.sorte === 'pince'){
      if(doigts.size) return;
      g = null;
      if(lc.z < 1.08){ if(lc.defil) lcLoupe(1, 0, lcCentre(lc)); else lcZoomer(1, 0, 0); }
      return;
    }
    if(doigts.size) return;
    g = null;
    if(e.type === 'pointercancel'){ oublierTape(); return lcPlacer(0, true); }
    if(f.sorte === 'page'){
      const large = lc.tourne ? s.clientHeight : s.clientWidth, vite = Math.abs(f.dx) > 24 && Math.abs(f.dx) / (Date.now() - f.t) > 0.35;
      return lcAller(lc.i + (vite || Math.abs(f.dx) > large * 0.18 ? (f.dx < 0 ? 1 : -1) : 0), true);
    }
    if(f.sorte || f.bouton || f.lance || Date.now() - f.t > 500) return;
    const r = s.getBoundingClientRect(), part = lc.tourne ? (f.y - r.top) / r.height : (f.x - r.left) / r.width;
    if(lc.z === 1 && !lc.defil && part > 0.7) return lcAller(lc.i + 1, true);
    if(lc.z === 1 && !lc.defil && part < 0.3) return lcAller(lc.i - 1, true);
    if(lc.i >= lc.pl.length) return;
    /* Au centre, un appui attend un quart de seconde : c'est peut-être le premier de
       deux. Sur les côtés, rien n'attend, et deux appuis tournent deux pages. */
    if(tape && Date.now() - tape < 300 && Math.hypot(f.x - tx, f.y - ty) < 40){
      oublierTape();
      const x = f.x - r.left - r.width / 2, y = f.y - r.top - r.height / 2;
      if(lc.defil) return lc.z > 1 ? lcLoupe(1, 0, lcCentre(lc)) : lcLoupe(2.2, -x * 1.2, lcCentre(lc) + y - y / 2.2);
      if(lc.z > 1) return lcZoomer(1, 0, 0);
      return lcZoomer(2.2, -x * 1.2, -y * 1.2);
    }
    tape = Date.now(); tx = f.x; ty = f.y;
    const l = lc; clearTimeout(l.touche);
    l.touche = setTimeout(()=>{ tape = 0; if(l !== lc) return; l.barres = !l.barres; lcBarres(); }, 260);
  };
  s.addEventListener('pointerup', lever);
  s.addEventListener('pointercancel', lever);
}
addEventListener('resize', ()=>{
  if(view !== 'lecteur' || !lc || lc.phase !== 'pret') return;
  lc.z = 1; lc.x = lc.y = 0;
  if(lc.defil) lcCaler(); else lcPoser();
});
document.addEventListener('keydown', e=>{
  if(view !== 'lecteur' || !lc || e.target.closest('input')) return;
  if(e.key === 'ArrowRight') lcAller(lc.i + 1, true);
  if(e.key === 'ArrowLeft') lcAller(lc.i - 1, true);
});

/* ============================ 6. Le défilement ============================

   C'est le NAVIGATEUR qui fait défiler : l'élan d'iOS ne s'imite pas. La hauteur de
   chaque planche est connue avant qu'elle arrive (le serveur la donne), sa place est
   donc réservée : rien ne saute quand elle se dessine.

   `l.T[i]` : le haut de la planche i ; après la dernière, l'écran de fin, haut d'un
   écran. `l.main` : c'est l'utilisateur qui a bougé. Se replacer après une rotation ou
   un changement de mode fait défiler aussi, et ne doit rien noter. */
const LC_MODES = 'ms.scans.modes';
function lcModes(){ try{ return JSON.parse(localStorage.getItem(LC_MODES)) || {}; }catch(e){ return {}; } }
function lcModeDe(c){ return !!(c && lcModes()[c.type + ':' + c.fiche]); }
/* Retenu par manga, sur cet appareil. « Page » par défaut. */
function lcMode(defil){
  const l = lc;
  if(!l || l.phase !== 'pret' || l.defil === defil) return;
  const m = lcModes(), k = l.c.type + ':' + l.c.fiche;
  if(defil) m[k] = 1; else delete m[k];
  try{ localStorage.setItem(LC_MODES, JSON.stringify(m)); }catch(e){}
  l.defil = defil; l.f = null; l.z = 1; l.x = l.y = 0; l.tourne = false;
  lcDessiner();
}
function lcMesurer(l){
  const s = document.getElementById('lctscene');
  l.W = s.clientWidth; l.H = s.clientHeight;
  /* La première planche commence sous la barre du haut, pas derrière. */
  let y = document.getElementById('lcthaut').offsetHeight;
  l.T = [Math.round(y)];
  l.pl.forEach(p=>{ y += l.W * p.h / p.w; l.T.push(Math.round(y)); });
  l.T.push(l.T[l.pl.length] + l.H);
  document.getElementById('lctbande').style.height = l.T[l.pl.length + 1]+'px';
}
function lcSous(l, y){ let i = 0; while(i < l.pl.length && l.T[i + 1] <= y) i++; return i; }
/* Le point qu'on lit : le milieu de l'écran. Tout en haut du chapitre, il part du bord
   et descend deux fois plus vite, sinon deux doubles pages d'affilée ouvriraient le
   chapitre sur la deuxième. */
function lcRepere(l, y){ return y + Math.min(l.H / 2, Math.max(0, y)); }
function lcCentre(l){ return !l.defil || !l.T ? 0 : l.z > 1 ? l.cy : document.getElementById('lctscene').scrollTop + l.H / 2; }
/* Remettre l'écran sur la planche `l.i` : à son haut, ou là où l'on en était dedans
   (`l.f`) quand l'écran vient de changer de taille. */
function lcCaler(){
  const l = lc, s = document.getElementById('lctscene');
  if(!l || !s) return;
  l.main = false; s.classList.remove('lctloupe');
  document.getElementById('lctbande').style.transform = '';
  lcMesurer(l);
  const a = l.T[l.i], h = l.T[l.i + 1] - a;
  let y = Math.max(0, a - l.T[0]);
  if(l.f !== null || lcSous(l, lcRepere(l, y)) !== l.i){
    const t = a + h * (l.f === null ? 0.5 : l.f);
    y = t < l.H ? t / 2 : t - l.H / 2;
  }
  if(!l.i && l.f !== null && l.f <= 0.001) y = 0;      // tout en haut, on y reste
  s.scrollTop = y; l.avant = l.pose = s.scrollTop; l.calage = Date.now();
  lcSuivre(l); lcPoser();
}
/* Où l'on en est dans la planche, pour y revenir après une rotation. */
function lcSuivre(l){
  const t = l.z > 1 ? l.cy : lcRepere(l, document.getElementById('lctscene').scrollTop);
  if(l.main){
    /* Agrandi, on n'est jamais « à l'écran de fin » : le zoom ne s'y refermerait plus. */
    const i = Math.min(lcSous(l, t), l.pl.length - (l.z > 1 ? 1 : 0));
    if(i !== l.i){ l.i = i; lcBarres(); if(i < l.pl.length) mgNoter(l.c, i, l.pl[i].cle); lcVersLaFin(l); }
  }
  l.f = Math.max(0.001, Math.min(0.999, (t - l.T[l.i]) / (l.T[l.i + 1] - l.T[l.i])));
}
function lcDefiler(){
  const l = lc, s = document.getElementById('lctscene');
  if(!l || !s || !l.defil || l.phase !== 'pret' || !l.T) return;
  /* L'écran a tourné et on ne le sait pas encore : ces positions sont celles d'avant. */
  if(s.clientWidth !== l.W || s.clientHeight !== l.H){ l.z = 1; l.x = 0; return lcCaler(); }
  /* Un défilement sans doigt posé ici : l'élan d'avant le curseur, un reste de rotation,
     VoiceOver. Juste après un calage on s'y tient ; plus tard, c'est bien une lecture. */
  if(!l.main && Math.abs(s.scrollTop - l.pose) > 2){
    if(Date.now() - l.calage < 500){ s.scrollTop = l.pose; return; }
    l.main = true;
  }
  /* Borné : le rebond d'iOS passe au-delà des bords, et en revenir n'est pas avancer. */
  const y = l.z > 1 ? l.cy : Math.max(0, Math.min(l.T[l.pl.length], s.scrollTop)), descend = y > l.avant + 0.5;
  l.avant = y; l.quand = Date.now();
  lcSuivre(l);
  /* « Lu » : le bas de la dernière planche est passé à l'écran, en descendant. */
  if(l.main && descend && (l.z > 1 ? y + l.H / 2 / l.z : y + l.H) >= l.T[l.pl.length] - 1) mgFini(l.c);
  if(lcPortee(l).join() !== l.vue.join()) lcPoser();
  /* L'écran de fin est là en ENTIER : avant, on lit encore le bas de la dernière planche. */
  if(lcFini(l)) lcAuBout(l); else lcArreter(l);
}
/* La loupe. `cy` : la hauteur du chapitre qui est au centre de l'écran. Agrandi, le
   doigt fait avancer `cy` : on lit donc toute la suite sans dézoomer. */
function lcLoupe(z, x, cy){
  const l = lc, s = document.getElementById('lctscene'), b = document.getElementById('lctbande');
  z = Math.max(1, Math.min(4, z));
  const change = z !== l.z;
  if(l.z === 1 && z > 1) l.cmax = lcCentre(l);
  const demi = l.H / 2 / z, fin = l.T[l.pl.length], mx = l.W * (z - 1) / 2;
  l.x = Math.max(-mx, Math.min(mx, x));
  l.cy = Math.max(demi, Math.min(Math.max(fin - demi, l.cmax || 0), cy));
  l.z = z;
  s.classList.toggle('lctloupe', z > 1);
  s.scrollTop = Math.max(0, Math.min(fin, l.cy - l.H / 2));
  /* Agrandir déplace le centre ; ce n'est pas avancer dans la planche. */
  if(change) l.avant = z > 1 ? l.cy : s.scrollTop;
  if(z === 1){ b.style.transform = ''; l.x = 0; }
  else{
    b.style.transformOrigin = '50% '+(s.scrollTop + l.H / 2)+'px';
    b.style.transform = 'translate('+l.x+'px,'+((s.scrollTop + l.H / 2 - l.cy) * z)+'px) scale('+z+')';
  }
  lcDefiler();
}

/* ============================ 7. Le chapitre suivant ============================

   PRÉPARÉ D'AVANCE : un seul, à partir des cinq dernières planches, et seulement si
   l'enchaînement est allumé. Le serveur compte un chapitre dès qu'on le demande, AVANT
   de répondre : une réponse perdue est donc payée. On ne redemande pas à chaque page ;
   une seule reprise, à l'écran de fin.

   ENCHAÎNÉ : 3,5 s sur l'écran de fin. Jamais par-dessus un chapitre manquant, ni si
   le suivant n'est pas prêt (limite du jour, réseau coupé), ni après avoir quitté
   l'app. L'ouvrir n'écrit rien : il n'est « commencé » qu'à la première page tournée.

   LA LISTE CHANGE PENDANT QU'ON LIT (relecture du 28/12) : un chapitre supprimé ou
   ajouté ailleurs, et « le suivant est prêt » parlait d'un autre. La préparation dit
   donc POUR QUI elle vaut, et chaque battement du compte le revérifie. */
const LC_AVANT = 5, LC_COMPTE = 3500, LC_JOUR = { planches:2300, octets:900e6 };   // les limites de `scans`

/* Celui qu'on a le droit d'enchaîner : le suivant, sans trou. */
function lcSuivant(l){ const s = mgApres(l.c, 1); return s && !mgManque(l.c.numero, s.numero) ? s : null; }
function lcVersLaFin(l){ if(l.i >= l.pl.length - LC_AVANT && !l.encours) lcPreparer(l); }
/* Rend l'identifiant du chapitre qui peut s'ouvrir tout de suite, ou rien. */
function lcPreparer(l){
  const s = lcSuivant(l);
  if(!s || !lcReglages().chaine) return Promise.resolve('');
  if(l.prepa && l.prepaPour === s.id) return l.prepa;
  if(l.limite){ l.limite = false; if(l === lc) lcPoser(); }
  l.prepaPour = s.id;
  const p = l.prepa = lcFairePrepa(l, s.id).catch(()=> '').then(id=>{ if(!id && !l.limite && l.prepa === p) l.prepa = null; return id; });
  return p;
}
async function lcFairePrepa(l, id){
  if(lcComplet(id) || (l.suite && l.suite.id === id)) return id;
  if(navigator.onLine === false) return '';
  let v = lcVols[id];
  if(!v){
    const faites = l.demandes || (l.demandes = {});
    if((faites[id] || 0) >= (lcFini(l) ? 2 : 1)) return '';
    /* Ce qui a déjà été lu aujourd'hui, sur tous les appareils. Sans réponse, on
       s'abstient : mieux vaut un chapitre non préparé qu'une limite usée. */
    await chargerChapitres(true);
    const reste = await lcManquantes(id), s = l === lc && lcSuivant(l);
    if(mesChapitres.err || l.gen !== lcGen || !s || s.id !== id || !lcReglages().chaine) return '';
    const j = scEtatConnu().jour || { planches:0, octets:0 }, x = lcIndex()[l.id], n = reste === null ? s.nb : reste;
    if(j.planches + n > LC_JOUR.planches || j.octets + s.octets * n / s.nb > LC_JOUR.octets){ lcLimiter(l); return ''; }
    if((x ? x.octets : 0) + s.octets > LC_MAX) return '';
    v = lcVols[id];
    if(!v){ faites[id] = (faites[id] || 0) + 1; v = lcNeuf(id, s); await lcLancer(v, id, s); }
  }
  /* Ouvert à la main entre-temps : il arrive déjà. */
  while(v.phase === 'attente' && lcVols[id] === v) await new Promise(f=> setTimeout(f, 100));
  if(v.refus === 'jour') lcLimiter(l);
  if(v.phase !== 'pret') return '';
  /* Appareil plein, ses planches ne vivent qu'ici : `lcDemarrer` les reprendra au lieu
     de les payer deux fois. */
  l.suite = v;
  return id;
}
/* Combien de planches d'un chapitre ne sont pas sur l'appareil ; null si aucune n'y est
   connue. Le serveur ne compte que celles-là. */
async function lcManquantes(id){
  const x = lcIndex()[id], k = x && await lcOuvrirCache();
  if(!k) return null;
  const la = await Promise.all(x.pl.map(p=> k.match(lcAdresse(id, p[0]))));
  return la.filter(r=> !r).length;
}
function lcLimiter(l){ l.limite = true; if(l === lc && l.phase === 'pret') lcPoser(); }

function lcFini(l){ return l.i >= l.pl.length && (!l.defil || (l === lc && document.getElementById('lctscene').scrollTop >= l.T[l.pl.length] - 2)); }
/* Le battement part AVANT la préparation, pour voir l'app se figer pendant elle aussi.
   Le compte, lui, ne s'affiche et ne descend qu'une fois le chapitre prêt (`id`). */
function lcAuBout(l){
  if(l.compte || l.reste || l.echec || document.visibilityState === 'hidden' || !lcReglages().chaine || !lcSuivant(l)) return;
  const k = l.compte = { id:'', reste:LC_COMPTE, vu:Date.now(), t:setInterval(()=> lcCompterFin(l), 100) };
  lcPreparer(l).then(id=>{
    if(l.compte !== k) return;
    if(!id){ lcArreter(l); l.echec = true; return; }      // rien de prêt : on ne redemande pas à chaque mouvement
    k.id = id; if(l === lc) lcPoser();
  });
}
function lcCompterFin(l){
  const k = l.compte, n = Date.now(), pas = n - k.vu;
  k.vu = n;
  /* L'app a été figée (écran verrouillé, autre app) : iOS ne prévient pas toujours. */
  if(l !== lc || view !== 'lecteur' || pas > 1000 || document.getElementById('sheet').classList.contains('show')) return lcRester(l);
  if(!k.id) return;
  const s = lcSuivant(l);
  if(!s || s.id !== k.id){ lcArreter(l); return lcAuBout(l); }
  /* Un doigt posé, ou un retour en train de glisser : l'écran ne change pas dessous. */
  k.reste = Math.max(l.doigts || glisseRetour.enCours() ? 1 : 0, k.reste - pas);
  if(k.reste > 0) return lcPeindreCompte(l);
  lcArreter(l); lcOuvrir(k.id);
}
/* Revenir en arrière arrête le compte ; il repartira à la fin suivante. */
function lcArreter(l){ l.echec = false; if(!l.compte) return; clearInterval(l.compte.t); l.compte = null; if(l === lc) lcPoser(); }
/* « Rester ici », ou app quittée : il ne repart plus. */
function lcRester(l){ l.reste = true; lcArreter(l); }
/* La place du compte est toujours prise : les boutons ne bougent pas quand il démarre
   ou s'arrête. */
function lcSuiteAuto(l, n){
  if(l.limite) return '<span>Limite du jour atteinte : tu pourras ouvrir le chapitre '+n+' cette nuit, vers 1 h ou 2 h.</span>';
  if(!lcReglages().chaine) return '<span>Suivant : chapitre '+n+'</span>';
  return '<span id="lctcompte" data-n="'+n+'">Suivant : chapitre '+n+'</span><i class="lctjauge"></i>'+
    '<button class="btn ghost lctrester" disabled onclick="lcRester(lc)">Rester ici</button><i class="lctdit" role="status"></i>';
}
/* SUR PLACE : refaire l'écran retirerait un bouton sous le doigt, et ferait perdre sa
   place à VoiceOver. Il entend une phrase au départ, pas un chiffre par seconde. */
function lcPeindreCompte(l){
  const t = document.getElementById('lctcompte');
  if(!t) return;
  const f = t.parentNode, b = f.querySelector('.lctrester'), n = t.dataset.n, k = l.compte && l.compte.id ? l.compte : null;
  const mot = k ? 'Le chapitre ' + n + ' s\'ouvre dans ' + Math.ceil(k.reste / 1000) + ' s' : 'Suivant : chapitre ' + n;
  if(t.textContent !== mot) t.textContent = mot;
  if(b.disabled === !k) return;
  const la = document.activeElement === b;
  b.disabled = !k; f.querySelector('.lctjauge').classList.toggle('lctva', !!k);
  f.querySelector('.lctdit').textContent = k ? 'Le chapitre ' + n + ' va s\'ouvrir. « Rester ici » pour l\'arrêter.' : '';
  if(!k && la) f.querySelector('.btn:not(.lctrester)').focus();
}
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'hidden' && lc && lc.compte) lcRester(lc); });
addEventListener('pagehide', ()=>{ if(lc && lc.compte) lcRester(lc); });

/* ============================ 8. Les réglages ============================

   Pour tous les mangas, sur cet appareil. Le mode, lui, est retenu par manga (§6). */
const LC_REGLAGES = 'ms.scans.reglages', LC_SOMBRE = 40;
const LC_CURSEURS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/></svg>';
function lcReglages(){
  let x = null; try{ x = JSON.parse(localStorage.getItem(LC_REGLAGES)); }catch(e){}
  x = x || {};
  return { chaine:x.chaine !== false, lum:Math.max(LC_SOMBRE, Math.min(100, +x.lum || 100)) };
}
function lcRegler(q){ try{ localStorage.setItem(LC_REGLAGES, JSON.stringify(Object.assign(lcReglages(), q))); }catch(e){} }
/* Un voile noir par-dessus les planches, pas un filtre : le filtre serait recalculé sur
   toute la hauteur du chapitre à chaque image du défilement. */
function lcVoile(){ return 1 - lcReglages().lum / 100; }
function lcOuvrirReglages(){
  const l = lc;
  if(!l || l.phase !== 'pret') return;
  const r = lcReglages();
  openSheet('<h3>Réglages de lecture</h3><div class="lctregl">'+
    '<p>Mode pour '+esc(scNomFiche(l.c.type, l.c.fiche))+'</p>'+lcBoutonsMode()+
    '<p id="lctlumnom">Luminosité du lecteur</p><input type="range" aria-labelledby="lctlumnom" min="'+LC_SOMBRE+'" max="100" value="'+r.lum+'" oninput="lcEclairer(+this.value)">'+
    '<button class="reg" id="lctchaine" onclick="lcBasculerChaine()" aria-pressed="'+r.chaine+'"><span class="rtxt"><b>Enchaîner les chapitres</b><em>Le suivant s\'ouvre 3,5 s après la fin</em></span><span class="inter'+(r.chaine ? ' on' : '')+'"><i></i></span></button></div>', 'lecture');
  lcMarquerMode(l);
}
/* Rallumé sur l'écran de fin : le compte part une fois la feuille fermée. */
FERMETURES['lecture'] = ()=>{ if(lc && lc.phase === 'pret' && lcFini(lc)) lcAuBout(lc); };
function lcEclairer(v){ lcRegler({ lum:v }); const e = document.getElementById('lctvoile'); if(e) e.style.opacity = lcVoile(); }
function lcBasculerChaine(){
  const on = !lcReglages().chaine, b = document.getElementById('lctchaine');
  lcRegler({ chaine:on });
  if(on && lc) lc.reste = lc.echec = false;
  b.setAttribute('aria-pressed', on); b.querySelector('.inter').classList.toggle('on', on);
  if(lc && lc.phase === 'pret') lcPoser();
}
function lcBoutonsMode(){
  return '<div class="lctmodes" role="group" aria-label="Mode de lecture"><button onclick="lcMode(false)">Page</button><button onclick="lcMode(true)">Défilement</button></div>';
}
function lcMarquerMode(l){ document.querySelectorAll('.lctmodes').forEach(g=> Array.from(g.children).forEach((x, k)=> x.setAttribute('aria-pressed', String(!!k === l.defil)))); }

/* ============================ 9. Lu sur un autre appareil ============================

   On propose, on ne saute jamais : la planche ne bouge pas sous le doigt. */
function lcAilleurs(){
  const l = lc, el = document.getElementById('lctailleurs'), c = l && scChapitre(l.id), v = c && c.lecture;
  if(!el || !l || l.phase !== 'pret') return;
  if(c) l.c = c;
  if(!v || v.lu || v.maj <= l.connu || mgMiennes.has(l.id + ':' + v.maj)) return;
  l.connu = v.maj;
  const i = v.cle ? lcRang(l, v.cle) : v.planche;
  if(i < 0 || i === l.i || i >= l.pl.length) return;
  el.hidden = false;
  el.innerHTML = '<button onclick="lcSauter('+i+')">Aller à la planche '+(i+1)+'<span>Lue sur un autre appareil</span></button>'+
    '<button class="iconbtn" aria-label="Rester ici" onclick="lcSauter(-1)">'+SC_CROIX+'</button>';
}
function lcSauter(i){ document.getElementById('lctailleurs').hidden = true; if(i >= 0) lcAller(i); }
/* Ce que la base a gardé de nos envois. Si ce n'est pas la nôtre, c'est qu'un autre
   appareil a lu plus récemment. */
function lcRetenues(lignes, partis){
  const x = lc && lignes.find(x=> x.id === lc.id);
  if(!x) return;
  const p = JSON.parse(partis[x.id]);
  if(!p.maj || (x.planche === p.planche && (x.cle || null) === (p.cle || null))) lc.connu = Math.max(lc.connu, x.maj);
  lcAilleurs();
}
