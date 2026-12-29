"use strict";
/* ===========================================================================
   MES CHAPITRES — SPEC-13, LOT B : LE STOCKAGE (28/12/2026)

   Les planches validées (app-17) sont compressées sur l'appareil, puis envoyées
   à Backblaze. L'app ne connaît ni clé ni bucket : la fonction `scans` lui
   donne, par chapitre, des adresses valables un quart d'heure et qui
   n'acceptent que la taille annoncée.

   QUI VOIT CES ÉCRANS. Les comptes inscrits par Adrien, et personne d'autre :
   ni bouton, ni lien, ni message. Le masquage est du confort — c'est le serveur
   qui refuse, à chaque appel.

   L'ORDRE D'UN AJOUT : tout compresser, PUIS réserver, puis envoyer. Les adresses
   demandent la taille exacte, et un quart d'heure suffit alors largement.

   UN ENVOI COUPÉ SE REPREND. Les images compressées restent dans un cache à part
   (`SC_CACHE`, épargné par `sw.js`) jusqu'à la confirmation du serveur. Si
   l'appareil l'a vidé, le même PDF refabrique les mêmes images : l'encodeur est
   figé, et la même planche rend les mêmes octets SUR LE MÊME APPAREIL. Chrome et
   Safari ne lisent pas un JPEG au bit près de la même façon (mesuré le 28/12).
   =========================================================================== */

const SC_CACHE = 'scans-planches';
const SC_PERMIS = 'ms.scans.v1', SC_SERIES = 'ms.scans.series';
const SC_PATIENCE = 60000;
/* La limite du format WebP. Au-delà, on ne peut garder que le JPEG d'origine. */
const SC_COTE_MAX = 16383;
/* Au-delà de 16,7 millions de points, Safari sur iPhone rend une toile VIDE sans
   le dire : on enregistrerait une planche noire, très légère, donc préférée à
   l'original (relecture du 28/12). */
const SC_SURFACE_MAX = 16777216;

/* ============================ 1. Qui a accès ============================ */

/* L'identifiant est comparé, pas un simple oui : changer de compte sur le même
   appareil referme la porte dans la seconde, sans attendre le réseau. */
let scansDemande = '';
function scansOuverts(){
  try{ return signedIn() && !!db.auth.uid && localStorage.getItem(SC_PERMIS) === db.auth.uid; }catch(e){ return false; }
}
/* LOT C1 (28/12/2026) — la question est posée une fois par compte et par appareil,
   puis tous les trente jours. « Non » se retient aussi : sans ça, chaque ouverture
   de « Mon profil » coûterait une requête à tous les autres comptes. Le bouton
   apparaît à la PROCHAINE entrée sur l'écran, jamais sous le doigt. */
const SC_VU = 'ms.scans.vu', SC_ETAT = 'ms.scans.etat', SC_REVOIR = 30 * 86400000;
let scansEssai = 0;
function scansNoterVu(uid){ try{ localStorage.setItem(SC_VU, JSON.stringify([uid, Date.now()])); }catch(e){} }
async function scansVerifier(){
  if(!signedIn() || !db.auth.uid || scansDemande === db.auth.uid || navigator.onLine === false) return;
  const uid = db.auth.uid;
  let vu = null; try{ vu = JSON.parse(localStorage.getItem(SC_VU)); }catch(e){}
  if(vu && vu[0] === uid && Math.abs(Date.now() - vu[1]) < SC_REVOIR) return;
  /* Une panne de réseau se retente, mais pas à chaque redessin de l'écran. */
  if(Date.now() - scansEssai < 60000) return;
  scansDemande = uid; scansEssai = Date.now();
  try{
    const r = await sbFetch('/rest/v1/rpc/scans_autorise', { method:'POST', body:'{}' });
    if(!signedIn() || db.auth.uid !== uid) return;
    if(r === true){ localStorage.setItem(SC_PERMIS, uid); scansNoterVu(uid); }
    else scansFermer();
  }catch(e){ if(!e.status && scansDemande === uid) scansDemande = ''; }
}
/* LE SERVEUR A DIT NON : tout part dans la seconde, bouton et planches. Un non
   EXPLICITE seulement. Une coupure, un délai, une session expirée ou une panne
   ne sont pas un refus : effacer 300 Mo sur un tunnel serait absurde. */
function scansRefuse(e){
  const c = e && e.status === 403 && e.corps;
  return !!c && (c.erreur || c.message) === 'compte non autorisé';
}
function scansFermer(){
  const ouvert = scansOuverts(), uid = db.auth && db.auth.uid;
  if(ouvert) scansOublierTout();
  if(uid){ scansNoterVu(uid); scansDemande = uid; }
  if(!ouvert) return;
  if(['mangas', 'chapitres', 'decoupe', 'lecteur', 'lot'].indexOf(view) >= 0) go('profile', {}, 'back', { remplacer:true });
  else render();
}
/* Au changement de compte, à la déconnexion, à la suppression : rien ne reste. */
function scansOublierTout(){
  scanJeton++; scLiberer();
  scan = { phase:'choix' }; envoiScan = null; mesChapitres = { phase:'vide' }; scansDemande = ''; scansEssai = 0;
  try{ [SC_PERMIS, SC_SERIES, SC_VU, SC_ETAT, SC_MIENS].forEach(k=> localStorage.removeItem(k)); }catch(e){}
  if(typeof caches !== 'undefined') caches.delete(SC_CACHE).catch(()=>{});
  if(typeof mgOublier === 'function') mgOublier();
  if(typeof loOublier === 'function') loOublier();
  if(typeof lcOublier === 'function') lcOublier();
}

/* ============================ 2. Le serveur ============================ */

function scMo(o){
  if(!o) return '0 Mo';
  return o >= 1e9 ? (o / 1e9).toFixed(1).replace('.', ',') + ' Go'
    : (o >= 1e7 ? Math.round(o / 1e6) : Math.max(0.1, o / 1e6).toFixed(1).replace('.', ',')) + ' Mo';
}
function scPhraseRefus(d, statut){
  switch(d.refus){
    case 'doublon': return d.etat === 'pret' ? 'Ce chapitre est déjà enregistré.'
      : 'Un envoi de ce chapitre est déjà commencé, avec une autre découpe. Supprime-le dans « Mes mangas » pour recommencer.';
    case 'plein': return 'Il n\'y a plus assez de place : ce chapitre pèse ' + scMo(d.demande) + ', il reste ' +
      scMo(Math.max(0, d.plafond - d.pris)) + '. Supprime un chapitre dans « Mes mangas ».';
    case 'bloque': return 'Les ajouts sont bloqués par le contrôle quotidien. « Mes mangas » dit pourquoi et comment débloquer.';
    case 'patience': return 'La vérification vient d\'être faite. Réessaie dans une minute.';
    case 'jour': return 'La limite de lecture du jour est atteinte. Elle repart à zéro cette nuit, vers 1 h ou 2 h.';
    case 'change': return 'Il y a maintenant ' + scPluriel(d.fichiers || 0, 'fichier', 'fichiers') + ' en trop. Rien n\'a été effacé.';
    case 'introuvable': return 'Ce chapitre n\'est plus disponible.';
    case 'ordre': return 'Ce chapitre a changé ailleurs. Rouvre-le avant de le corriger.';
  }
  if(d.erreur === 'backblaze') return 'Backblaze ne répond pas correctement (' + (d.code || d.statut) + '). Réessaie dans quelques minutes.';
  if(d.erreur === 'delai') return 'Backblaze met trop de temps à répondre. Réessaie dans quelques minutes.';
  if(statut === 401) return 'Ta connexion a expiré. Reconnecte-toi, puis reprends.';
  if(statut === 403) return 'Ce compte n\'a pas accès aux chapitres.';
  return 'Le serveur a répondu par une erreur (' + (statut || '?') + '). Réessaie dans quelques minutes.';
}
/* Toute erreur qui sort d'ici se lit telle quelle à l'écran. */
async function scServeur(q){
  scNoterListes(q);
  try{ return await sbFetch('/functions/v1/scans', { method:'POST', body:JSON.stringify(q) }); }
  catch(e){
    if(scansRefuse(e)) scansFermer();
    if(e.status){
      const d = e.corps && typeof e.corps === 'object' ? e.corps : {}, f = scErreur('serveur', scPhraseRefus(d, e.status));
      f.refus = d.refus; f.corps = d; f.statut = e.status; throw f;
    }
    throw scErreur('reseau', e.delai ? 'Le serveur met trop de temps à répondre.' : 'La connexion est coupée.');
  }
}

/* CE QUE BACKBLAZE COMPTE (lot D1, 29/12/2026). 2 500 listes gratuites par jour, et
   chaque vérification en est une. Compté ICI, au seul passage obligé, donc reprises et
   relances comprises, et AVANT l'appel : une réponse perdue a coûté quand même. Gardé
   sur l'appareil : un rechargement ne remet rien à zéro. Le jour est celui de
   Backblaze (UTC). Les valeurs sont des maximums, lus dans `coffre.ts`. */
const SC_LISTES = 'ms.scans.listes', SC_MIENS = 'ms.scans.miens';
function scJour(){ return new Date().toISOString().slice(0, 10); }
function scPages(){ const s = scEtatConnu(); return Math.max(1, Math.ceil((s ? s.chapitres : []).reduce((n, c)=> n + c.nb, 0) / 1000)); }
function scListes(){
  try{ const x = JSON.parse(localStorage.getItem(SC_LISTES)); if(x && x[0] === scJour()) return +x[1] || 0; }catch(e){}
  return 0;
}
function scNoterListes(q){
  const s = scEtatConnu(), partis = s ? s.chapitres.filter(c=> c.etat === 'suppression').length : 0;
  const n = { confirmer:1, reprendre:1, supprimer:2, corriger:40, etat:2 * Math.min(20, partis), controler:3 * scPages() + 2 * partis, purger:6 * scPages() }[q.action] || 0;
  if(n) try{ localStorage.setItem(SC_LISTES, JSON.stringify([scJour(), scListes() + n])); }catch(e){}
}
/* Les chapitres ouverts depuis CET appareil. Un envoi récent qui n'est pas dans cette
   liste vient d'ailleurs. */
function scMiens(){ try{ return JSON.parse(localStorage.getItem(SC_MIENS)) || []; }catch(e){ return []; } }
function scNoterMien(id){
  const l = scMiens();
  if(l.indexOf(id) < 0) try{ localStorage.setItem(SC_MIENS, JSON.stringify(l.concat([id]).slice(-200))); }catch(e){}
}

/* ============================ 3. Compresser ============================ */

/* LE DÉLAI NE COMPTE QUE LE TEMPS OÙ L'APP TOURNE. Un écran verrouillé fige les
   minuteurs : au réveil, une horloge ordinaire crierait à la panne après deux
   minutes de poche. Chaque battement ne compte donc jamais plus de deux
   secondes, quel que soit le temps réellement écoulé. */
function scPatience(promesse, ms, texte){
  return new Promise((oui, non)=>{
    let use = 0, t = Date.now();
    const bat = setInterval(()=>{
      const n = Date.now(); use += Math.min(n - t, 2000); t = n;
      if(use >= ms){ clearInterval(bat); non(scErreur('delai', texte)); }
    }, 500);
    promesse.then(v=>{ clearInterval(bat); oui(v); }, e=>{ clearInterval(bat); non(e); });
  });
}

/* LE NAVIGATEUR REND-IL LES PIXELS TELS QUELS ? En navigation privée, Safari
   ajoute du bruit à toute image relue par une page : mesuré le 28/12, des images
   37 % plus lourdes et légèrement abîmées. On teste LE BRUIT, sur une image dont
   on connaît chaque point, et jamais « est-ce une fenêtre privée ? ». */
function scPixelsFideles(){
  const n = 400, c = scToile(n, n), x = c.getContext('2d', { willReadFrequently:true });
  const im = x.createImageData(n, n), d = im.data;
  for(let i = 0; i < d.length; i += 4){ d[i] = d[i+1] = d[i+2] = (i / 4 * 7919 >> 3) & 255; d[i+3] = 255; }
  x.putImageData(im, 0, 0);
  const lu = x.getImageData(0, 0, n, n).data;
  let juste = true;
  for(let i = 0; juste && i < d.length; i++) juste = lu[i] === d[i];
  scJeter(c);
  return juste;
}
const SC_BRUIT = 'Ce navigateur modifie les images que l\'app relit\u00a0: les planches seraient plus lourdes et abîmées. '+
  'Repasse en navigation normale, puis choisis à nouveau le PDF.';

function scOuvrier(){
  let w = null, attente = null;
  const finir = (f, v)=>{ const a = attente; attente = null; if(a) a[f](v); };
  return {
    faire(px, larg, haut){
      if(!w){
        w = new Worker('encodeur/ouvrier.js', { type:'module' });
        w.onmessage = ({ data })=> data.o ? finir(0, data.o) : finir(1, scErreur('encodeur', 'La compression a échoué (' + data.err + ').'));
        w.onerror = ()=> finir(1, scErreur('encodeur', 'L\'outil de compression n\'a pas pu être chargé. Vérifie ta connexion.'));
      }
      return new Promise((oui, non)=>{ attente = [oui, non]; w.postMessage({ px:px, w:larg, h:haut }, [px]); });
    },
    /* Celui qui attendait une planche doit l'apprendre : sinon il garde le verrou d'envoi. */
    fermer(){ if(w) w.terminate(); w = null; finir(1, scErreur('abandon', '')); }
  };
}
/* Une planche, de la page d'origine à l'image à envoyer. L'original n'est gardé
   que si la planche est la page ENTIÈRE et que la compression n'allège rien. */
async function scCompresser(ouvrier, page, a, b){
  const h = b - a, entiere = a === 0 && b === page.h;
  const origine = ()=> ({ blob:scBlobPage(page), t:'j' });
  let r;
  if(h > SC_COTE_MAX || page.w > SC_COTE_MAX || page.w * h > SC_SURFACE_MAX){
    if(!entiere) throw scErreur('trop-longue', 'Une planche est trop grande pour être compressée. Annule un recollage.');
    r = origine();
  }else{
    const img = await scImage(scBlobPage(page));
    let px;
    try{
      const c = scToile(page.w, h), x = c.getContext('2d', { willReadFrequently:true });
      x.drawImage(img.im, 0, a, page.w, h, 0, 0, page.w, h);
      px = x.getImageData(0, 0, page.w, h).data.buffer;
      scJeter(c);
    }finally{ img.fermer(); }
    const o = await ouvrier.faire(px, page.w, h);
    r = entiere && page.octets.length <= o.length ? origine() : { blob:new Blob([o], { type:'image/webp' }), t:'w' };
  }
  return { blob:r.blob, t:r.t, o:r.blob.size, w:page.w, h:h, p:page.n, a:a, b:b };
}

/* --- Les images gardées sur l'appareil jusqu'à la confirmation --- */
function scAdresseLocale(id, c){ return './__scans/' + id + '/' + c; }
async function scGarder(id, c, blob){
  try{ await (await caches.open(SC_CACHE)).put(scAdresseLocale(id, c), new Response(blob)); }catch(e){}
}
async function scRelire(id, c){
  try{ const r = await (await caches.open(SC_CACHE)).match(scAdresseLocale(id, c)); return r ? await r.blob() : null; }catch(e){ return null; }
}
async function scOublier(id){
  try{
    const k = await caches.open(SC_CACHE);
    for(const r of await k.keys()) if(r.url.indexOf('/__scans/' + id + '/') > 0) await k.delete(r);
  }catch(e){}
}

/* Un chapitre abandonné, ou supprimé depuis un autre appareil : ses images ne
   serviront plus. */
async function scMenageLocal(chapitres){
  const vivants = chapitres.filter(c=> c.etat === 'envoi').map(c=> c.id);
  try{
    if(!await caches.has(SC_CACHE)) return;
    const k = await caches.open(SC_CACHE);
    for(const r of await k.keys()){
      const id = r.url.split('/__scans/')[1].split('/')[0];
      if(vivants.indexOf(id) < 0 && !(envoiScan && envoiScan.id === id) && !loEnvoie(id)) await k.delete(r);
    }
  }catch(e){}
}

/* ============================ 4. L'envoi ============================ */

/* UN SEUL envoi à la fois. Il vit ici et non dans un écran : on peut quitter,
   revenir, il continue. `etape` : verifier · preparer · reserver · envoyer ·
   confirmer · pdf (il faut rechoisir le fichier) · erreur · fini. */
let envoiScan = null;
function scEnvoiActif(){ return !!envoiScan && ['verifier', 'preparer', 'reserver', 'envoyer', 'confirmer'].indexOf(envoiScan.etape) >= 0; }
/* Un envoi vit tant que l'app s'en occupe encore. Celui d'un lot (app-21) n'est pas
   `envoiScan` : il a sa carte à lui, et le même code l'envoie. */
function scVivant(e){ return e.lot ? loVivant(e.lot) : e === envoiScan; }
function scEtape(e, etape, fait){
  if(!scVivant(e)) throw scErreur('abandon', '');
  e.etape = etape; if(fait !== undefined) e.fait = fait;
  if(e.lot) return loPeindreCarte();
  peindreEnvoi();
}
/* Écran éteint = app figée. Quand le téléphone sait le garder allumé, on demande. */
async function scVeiller(f){
  let v = null;
  try{ v = await navigator.wakeLock.request('screen'); }catch(e){}
  try{ return await f(); } finally { if(v) v.release().catch(()=>{}); }
}
/* UN SEUL ENVOI PAR NAVIGATEUR, tous onglets confondus (lot D1). Le verrou meurt avec
   l'onglet : rien à nettoyer après une fermeture. */
function scSeul(f){
  if(!navigator.locks) return f(true);
  return navigator.locks.request('ms-scans-envoi', { ifAvailable:true }, v=> f(!!v));
}
const SC_OCCUPE = 'Un envoi est déjà en cours dans un autre onglet.';
async function scMener(e, f){
  try{ await scSeul(libre=>{ if(!libre) throw scErreur('occupe', SC_OCCUPE); return scVeiller(f); }); }
  catch(x){
    if(e !== envoiScan) return;
    if(!x.code) console.error('[scan]', x);
    e.arret = e.etape; e.err = x.code ? x.message : 'Un imprévu a arrêté l\'envoi.'; e.refus = x.refus;
    e.etape = 'erreur'; peindreEnvoi();
    /* Réservé puis coupé : le chapitre existe, la liste doit le montrer. */
    if(e.id) chargerChapitres(true);
  }
}

/* Un ajout, du début. `e.sources` garde les pages : corriger la découpe d'un
   autre fichier pendant ce temps ne change rien à celui-ci. */
function scEnvoyer(e){
  return scMener(e, async ()=>{
    scEtape(e, 'verifier', 0);
    if(!scPixelsFideles()) throw scErreur('bruit', SC_BRUIT);
    /* Demandé AVANT de compresser : apprendre après une minute d'attente que le
       chapitre existe déjà serait une minute volée. Le serveur retranchera de
       toute façon au moment de réserver. */
    const s = await scServeur({ action:'etat' });
    const la = s.chapitres.find(c=> c.etat !== 'suppression' && c.type === e.type && c.fiche === e.fiche && c.numero === e.numero);
    if(la && la.etat !== 'envoi') throw scRefuser({ refus:'doublon', etat:la.etat });
    if(!la && s.ecart > 0) throw scRefuser({ refus:'bloque' });
    const ouvrier = scOuvrier();
    try{
      while(e.pretes.length < e.planches.length){
        scEtape(e, 'preparer', e.pretes.length);
        const p = e.planches[e.pretes.length];
        e.pretes.push(await scPatience(scCompresser(ouvrier, e.sources[p.page-1], p.y0, p.y1), SC_PATIENCE,
          'La planche ' + (e.pretes.length + 1) + ' est restée bloquée plus d\'une minute.'));
      }
    }finally{ ouvrier.fermer(); }
    await scReserverEtPousser(e);
  });
}
async function scReserverEtPousser(e){
  scEtape(e, 'reserver', 0);
  let r;
  try{
    r = await scServeur({ action:'ouvrir', type:e.type, fiche:e.fiche, numero:e.numero,
      planches:e.pretes.map(x=> ({ w:x.w, h:x.h, o:x.o, t:x.t, p:x.p, a:x.a, b:x.b })) });
    r.planches = r.envois;
  }catch(x){
    /* Le chapitre est déjà ouvert : la réponse d'avant s'est peut-être perdue en
       route. Si les images sont les mêmes, on continue au lieu de refuser. */
    if(x.refus !== 'doublon' || x.corps.etat !== 'envoi') throw x;
    if(e.lot) loPasAilleurs(e, x.corps.id);
    r = await scServeur({ action:'reprendre', id:x.corps.id });
    if(r.pret) throw scRefuser({ refus:'doublon', etat:'pret' });
    const memes = r.planches && r.planches.length === e.pretes.length && r.planches.every((p, i)=>
      p.o === e.pretes[i].o && p.p === e.pretes[i].p && p.a === e.pretes[i].a && p.b === e.pretes[i].b);
    if(!memes) throw x;
  }
  e.id = r.id; scNoterMien(e.id);
  e.blobs = {};
  for(let i = 0; i < e.pretes.length; i++){
    e.blobs[r.planches[i].c] = e.pretes[i].blob;
    await scGarder(e.id, r.planches[i].c, e.pretes[i].blob);
  }
  await scPousser(e, r.envois);
}
function scRefuser(d){ const f = scErreur('refus', scPhraseRefus(d)); f.refus = d.refus; f.corps = d; return f; }

/* Envoyer, puis demander au serveur ce qui est VRAIMENT arrivé. Quatre tours au
   plus ; un tour où rien ne passe arrête tout de suite. */
async function scPousser(e, envois){
  for(let tour = 0; tour < 4; tour++){
    const base = e.total - envois.length; let ok = 0;
    scEtape(e, 'envoyer', base);
    const file = envois.slice();
    await Promise.all([0, 1, 2].map(async ()=>{
      for(let x = file.shift(); x; x = file.shift()){
        if(!scVivant(e)) return;
        if(await scPoser(x, e.blobs[x.c])){ ok++; scEtape(e, 'envoyer', base + ok); }
      }
    }));
    scEtape(e, 'confirmer');
    if(envois.length && !ok) throw scErreur('envoi', 'Les planches ne passent pas : la connexion est coupée, ou Backblaze ne répond pas.');
    const r = await scServeur({ action:'confirmer', id:e.id });
    if(r.pret){
      await scOublier(e.id);
      e.blobs = e.pretes = e.sources = null;
      scEtape(e, 'fini', e.total);
      /* Un lot inscrit le chapitre lui-même : redemander la liste entière à chaque fois
         coûterait mille fois mille lignes (app-21). */
      if(!e.lot) chargerChapitres(true);
      return;
    }
    envois = (await scServeur({ action:'reprendre', id:e.id })).envois || [];
  }
  throw scErreur('envoi', 'Il manque encore des planches après quatre essais.');
}
async function scPoser(x, blob){
  const ctrl = new AbortController();
  try{
    const r = await scPatience(fetch(x.url, { method:'PUT', headers:{ 'Content-Type':x.type }, body:blob, signal:ctrl.signal }), SC_PATIENCE, '');
    return r.ok;
  }catch(e){ ctrl.abort(); return false; }
}

/* Reprendre un chapitre laissé en route. */
function scReprendre(id){
  if(scEnvoiActif() || loTourne()) return toast('Un envoi est déjà en cours');
  const c = scChapitre(id);
  if(!c) return;
  closeSheet();
  scRendreDecoupe();
  const e = envoiScan = { id:id, type:c.type, fiche:c.fiche, titre:scNomFiche(c.type, c.fiche), numero:c.numero, total:c.nb, fait:0, etape:'verifier', blobs:{} };
  if(view === 'mangas' || view === 'chapitres'){ peindreChapitres(); window.scrollTo(0, 0); }
  return scContinuer(e);
}
function scContinuer(e){
  return scMener(e, async ()=>{
    scEtape(e, 'verifier');
    const r = await scServeur({ action:'reprendre', id:e.id });
    if(r.pret){ await scOublier(e.id); scEtape(e, 'fini', e.total); chargerChapitres(true); return; }
    e.attendues = r.planches;
    for(const x of r.envois) if(!e.blobs[x.c]){ const b = await scRelire(e.id, x.c); if(b) e.blobs[x.c] = b; }
    e.fait = e.total - r.envois.length;
    if(r.envois.some(x=> !e.blobs[x.c])) return scEtape(e, 'pdf');
    await scPousser(e, r.envois);
  });
}
/* L'appareil a vidé son cache : le même PDF refait les mêmes images. À l'octet
   près, sinon ce n'est pas le même fichier — et on ne mélange pas. */
function scRefaire(e, fichier){
  return scMener(e, async ()=>{
    scEtape(e, 'verifier');
    if(!scPixelsFideles()) throw scErreur('bruit', SC_BRUIT);
    const pages = (await scLirePages(new Uint8Array(await fichier.arrayBuffer()))).pages;
    const manque = e.attendues.filter(p=> !e.blobs[p.c]), ouvrier = scOuvrier();
    try{
      for(let i = 0; i < manque.length; i++){
        scEtape(e, 'preparer', e.total - manque.length + i);
        const p = manque[i], page = pages[p.p-1];
        const x = page && !page.refus && page.w === p.w && p.b <= page.h
          ? await scPatience(scCompresser(ouvrier, page, p.a, p.b), SC_PATIENCE, 'Une planche est restée bloquée plus d\'une minute.') : null;
        if(!x || x.o !== p.o || x.t !== p.t)
          throw scErreur('autre-pdf', 'Ce PDF ne donne pas les mêmes planches. Il faut celui du premier envoi, sur le même appareil. Sinon, supprime ce chapitre et recommence.');
        e.blobs[p.c] = x.blob; await scGarder(e.id, p.c, x.blob);
      }
    }finally{ ouvrier.fermer(); }
    /* Les adresses d'avant ont pu expirer pendant la compression. */
    const r = await scServeur({ action:'reprendre', id:e.id });
    await scPousser(e, r.envois || []);
  });
}

function scRelancer(){
  const e = envoiScan;
  if(!e || scEnvoiActif()) return;
  if(loTourne()) return toast('Un envoi est déjà en cours');
  if(!e.id && scan === e.retour){ scan = { phase:'envoi' }; if(view === 'decoupe') render(); }
  return e.id ? scContinuer(e) : scEnvoyer(e);
}
/* L'écran d'ajout montrait un envoi. S'il n'y a rien chez Backblaze, la découpe
   corrigée à la main redevient ce qu'elle était ; sinon, on repart d'un choix. */
function scRendreDecoupe(){
  const e = envoiScan;
  if(scan.phase === 'envoi') scan = e && e.etape === 'erreur' && !e.id && e.retour ? e.retour : { phase:'choix' };
}
/* Fermer la carte. Un envoi coupé reste dans la liste, « à reprendre ». */
function scRangerEnvoi(){
  const e = envoiScan;
  if(!e || scEnvoiActif()) return;
  scRendreDecoupe();
  envoiScan = null;
  if(view === 'decoupe') render(); else peindreChapitres();
  chargerChapitres(true);
}
/* Sur les DEUX écrans où la carte peut le demander. */
function champMemePdf(){ return '<input type="file" id="chpfic" accept="application/pdf,.pdf" style="display:none" onchange="scMemePdfChoisi(this)">'; }
function scChoisirMemePdf(){ const f = document.getElementById('chpfic'); if(f){ f.value = ''; f.click(); } }
function scMemePdfChoisi(champ){ const f = champ.files && champ.files[0]; if(f && envoiScan && envoiScan.etape === 'pdf') scRefaire(envoiScan, f); }

/* --- La carte, la même sur les deux écrans --- */
function carteEnvoi(){
  const e = envoiScan;
  if(!e) return '';
  const n = Math.min(e.fait + 1, e.total), sur = ' sur ' + e.total;
  const mot = { verifier:'Vérification…', preparer:'Compression : planche ' + n + sur, reserver:'Réservation de la place…',
    envoyer:'Envoi : ' + e.fait + sur, confirmer:'Vérification de ce qui est arrivé…', fini:scPluriel(e.total, 'planche enregistrée', 'planches enregistrées'),
    pdf:'Il manque ' + scPluriel(e.total - e.fait, 'planche', 'planches'), erreur:'Envoi arrêté' }[e.etape];
  /* Une seule barre pour deux moitiés : compresser, puis envoyer. Repartir de
     zéro au milieu ressemblerait à un échec. */
  const part = e.fait / e.total, pc = Math.round(100 * (e.etape === 'fini' ? 1 : e.etape === 'preparer' || e.etape === 'verifier' ? part / 2
    : e.etape === 'reserver' ? 0.5 : e.etape === 'erreur' && !e.id ? part / 2 : 0.5 + part / 2));
  let h = '<div class="chpcarte"><b>'+esc(e.titre)+' · chapitre '+esc(scNum(e.numero))+'</b>'+
    '<span role="status">'+esc(mot)+'</span><div class="chpbarre"><i style="width:'+pc+'%"></i></div>';
  if(e.etape === 'erreur') h += '<p class="chperr" role="alert">'+esc(e.err)+'</p>'+
    '<div class="chpduo"><button class="btn ghost" onclick="scRangerEnvoi()">'+(e.id ? 'Plus tard' : 'Fermer')+'</button>'+
    (e.refus === 'doublon' ? '' : '<button class="btn" onclick="scRelancer()">Reprendre</button>')+'</div>';
  else if(e.etape === 'pdf') h += '<p class="small muted">Cet appareil n\'a plus les images déjà préparées. Rechoisis le même PDF : seules les planches manquantes repartiront.</p>'+
    '<div class="chpduo"><button class="btn ghost" onclick="scRangerEnvoi()">Plus tard</button><button class="btn" onclick="scChoisirMemePdf()">Choisir le PDF</button></div>';
  else if(e.etape === 'fini') h += '<div class="chpduo"><button class="btn ghost" onclick="scRangerEnvoi()">'+(view === 'decoupe' ? 'Ajouter un autre' : 'Fermer')+'</button>'+
    (view === 'decoupe' ? '<button class="btn" onclick="mgVersChapitres(\''+escJs(e.type)+'\','+(+e.fiche)+')">Mes chapitres</button>' : '')+'</div>';
  else h += '<p class="small muted">Garde l\'app ouverte et l\'écran allumé. Si l\'envoi est coupé, tu pourras le reprendre.</p>';
  return h + '</div>';
}
function cadreEnvoi(){ return '<div id="chpenvoi">'+carteEnvoi()+'</div>'; }
function peindreEnvoi(){
  const el = document.getElementById('chpenvoi');
  if(!el || ['decoupe', 'mangas', 'chapitres'].indexOf(view) < 0) return;
  /* La liste aussi change quand l'envoi s'arrête : « en cours » devient « coupé ». */
  if(view !== 'decoupe' && !scEnvoiActif()) return peindreChapitres();
  el.innerHTML = carteEnvoi();
}

/* ======================= 5. Le choix de la série ======================= */

function scNum(n){ return String(n).replace('.', ','); }
function scFiche(type, id){ return (type === 'movie' ? db.movies : db.shows)[id]; }
function scNomFiche(type, id){ const x = scFiche(type, id); return x ? x.name || x.title || 'Sans titre' : 'Titre retiré de ta bibliothèque'; }
function scSerre(s){ return normNomIA(s).replace(/ /g, ''); }
function scSeries(){ try{ return JSON.parse(localStorage.getItem(SC_SERIES)) || {}; }catch(e){ return {}; } }

/* Les titres de la bibliothèque, le plus ressemblant d'abord. Sans recherche, on
   ne montre que ce qui ressemble : une liste de 300 titres n'aide personne. */
function scPropositions(titre, cherche){
  const t = scSerre(titre), q = scSerre(cherche || ''), l = [], retenu = scSeries()[t];
  [['tv', db.shows], ['movie', db.movies]].forEach(([type, m])=> Object.keys(m).forEach(id=>{
    const nom = scNomFiche(type, id), s = scSerre(nom);
    const note = q ? (s === q ? 3 : s.indexOf(q) === 0 ? 2 : s.indexOf(q) > 0 ? 1 : 0)
      : retenu === type + ':' + id ? 4 : !t || !s ? 0 : s === t ? 3 : (s.length > 3 && t.length > 3 && (s.indexOf(t) >= 0 || t.indexOf(s) >= 0)) ? 1 : 0;
    if(note) l.push({ type:type, id:+id, nom:nom, note:note });
  }));
  return l.sort((a, b)=> b.note - a.note || (a.type < b.type) - (a.type > b.type) || a.nom.localeCompare(b.nom, 'fr')).slice(0, 6);
}
let choixSerie = null, ajoutPour = null;
function scChoisirSerie(){
  const l = scPropositions(scan.titre);
  /* Ajouté depuis une fiche : c'est elle, sauf si le nom du fichier dit autre chose
     sans ambiguïté — un PDF de One Piece ouvert depuis Ao Ashi reste One Piece. */
  let sur = l[0] && l[0].note >= 3 ? l[0] : null;
  if(!sur && ajoutPour && scFiche(ajoutPour.type, ajoutPour.id)){
    sur = Object.assign({ nom:scNomFiche(ajoutPour.type, ajoutPour.id) }, ajoutPour);
    l.splice(0, l.length, sur, ...l.filter(x=> x.type !== sur.type || x.id !== sur.id).slice(0, 5));
  }
  choixSerie = sur ? { type:sur.type, id:sur.id } : null;
  openSheet('<h3>De quelle série ?</h3><p class="small muted">Chapitre '+esc(scNum(scan.numero))+' · '+
      scPluriel(scan.etat.planches.length, 'planche', 'planches')+'</p>'+
    '<input type="search" id="chpcherche" class="scnchamp" autocomplete="off" placeholder="Chercher dans ta bibliothèque" '+
      'aria-label="Chercher dans ta bibliothèque" oninput="scFiltrerSeries()">'+
    '<div id="chpseries">'+listeSeries(l)+'</div>'+
    '<button class="btn block" id="chpok" onclick="scEnregistrer()"'+(choixSerie ? '' : ' disabled')+'>Enregistrer le chapitre</button>');
}
function listeSeries(l){
  if(!l.length){
    const v = document.getElementById('chpcherche');
    return '<p class="small muted">'+(v && v.value.trim() ? 'Rien de ce nom dans ta bibliothèque. Ajoute d\'abord la série, puis reviens.'
      : 'Aucun titre de ta bibliothèque ne ressemble à « '+esc(scan.titre)+' ». Cherche-le ci-dessus.')+'</p>';
  }
  return l.map(x=>{
    const on = choixSerie && choixSerie.type === x.type && choixSerie.id === x.id, f = scFiche(x.type, x.id);
    return '<button class="chpserie'+(on ? ' on' : '')+'" aria-pressed="'+!!on+'" onclick="scPrendreSerie(\''+x.type+'\','+x.id+')">'+
      posterEl(f.poster, 'w92', 'chpaff', x.nom)+'<span><b>'+esc(x.nom)+'</b><em>'+(x.type === 'movie' ? 'Film' : 'Série')+'</em></span></button>';
  }).join('');
}
function scFiltrerSeries(){
  document.getElementById('chpseries').innerHTML = listeSeries(scPropositions(scan.titre, document.getElementById('chpcherche').value));
}
function scPrendreSerie(type, id){
  choixSerie = { type:type, id:id };
  scFiltrerSeries();
  document.getElementById('chpok').disabled = false;
}
function scEnregistrer(){
  if(!choixSerie || scan.phase !== 'pret') return;
  if(scEnvoiActif() || loTourne()) return toast('Un envoi est déjà en cours');
  /* Vingt chapitres du même manga se suivent : le choix est retenu. */
  const s = scSeries(); s[scSerre(scan.titre)] = choixSerie.type + ':' + choixSerie.id;
  try{ localStorage.setItem(SC_SERIES, JSON.stringify(s)); }catch(e){}
  const e = envoiScan = { type:choixSerie.type, fiche:choixSerie.id, titre:scNomFiche(choixSerie.type, choixSerie.id), numero:scan.numero,
    planches:scan.etat.planches, sources:scan.sources, pretes:[], total:scan.etat.planches.length, fait:0, etape:'verifier',
    retour:scan };
  scan = { phase:'envoi' };
  closeSheet(); render(); window.scrollTo(0, 0);
  return scEnvoyer(e);
}

/* ======================= 6. La liste, et ce qu'on y fait =======================
   Les écrans sont dans app-19 (« Mes mangas », « Chapitres »). */

let mesChapitres = { phase:'vide' };

/* LA DERNIÈRE LISTE CONNUE EST GARDÉE SUR L'APPAREIL (lot C1) : le bouton de Mon
   profil et le bloc d'une fiche se dessinent sans attendre le réseau, et « Mes
   mangas » s'ouvre en avion. En tableaux et non en objets : mille chapitres
   tiennent dans 150 Ko, à côté de la bibliothèque. */
function scEtatConnu(){
  if(!mesChapitres.etat && scansOuverts()) try{
    const x = JSON.parse(localStorage.getItem(SC_ETAT));
    if(x && x.uid === db.auth.uid) mesChapitres.etat = Object.assign({}, x.s, { chapitres:x.c.map(a=> ({ id:a[0], type:a[1], fiche:a[2], numero:a[3], nb:a[4],
      octets:a[5], etat:a[6], maj:a[7], lecture:a[8] && { planche:a[8][0], cle:a[8][1], maj:a[8][2], lu:!!a[8][3], lu_maj:a[8][4] } })) });
  }catch(e){}
  return mesChapitres.etat || null;
}
function scGarderEtat(){
  const s = mesChapitres.etat;
  if(!s || !scansOuverts()) return;
  try{ localStorage.setItem(SC_ETAT, JSON.stringify({ uid:db.auth.uid, s:Object.assign({}, s, { chapitres:undefined }),
    c:s.chapitres.map(c=> [c.id, c.type, c.fiche, c.numero, c.nb, c.octets, c.etat, c.maj || 0,
      c.lecture ? [c.lecture.planche, c.lecture.cle, c.lecture.maj, c.lecture.lu ? 1 : 0, c.lecture.lu_maj] : 0]) })); }catch(e){}
}
/* Un chapitre envoyé par un lot entre dans la liste gardée sans la redemander. */
function scInscrire(e, octets){
  const s = scEtatConnu();
  if(!s) return;
  /* Repris : le serveur comptait déjà sa place. */
  if(!scChapitre(e.id)) s.pris += octets;
  s.chapitres = s.chapitres.filter(c=> c.id !== e.id)
    .concat([{ id:e.id, type:e.type, fiche:e.fiche, numero:e.numero, nb:e.total, octets:octets, etat:'pret', maj:Date.now(), lecture:null }]);
}
function scChapitre(id){ const s = scEtatConnu(); return s ? s.chapitres.find(c=> c.id === id) : undefined; }
/* Ce que la base a retenu après un envoi de lectures (app-19). */
function scPlusRecente(a, b){
  if(!a || !b) return a || b || null;
  const p = b.maj > a.maj ? b : a, l = b.lu_maj > a.lu_maj ? b : a;
  return { planche:p.planche, cle:p.cle, maj:p.maj, lu:l.lu, lu_maj:l.lu_maj };
}
function scLecturesRecues(lignes){
  lignes.forEach(x=>{ const c = scChapitre(x.id); if(c) c.lecture = scPlusRecente({ planche:x.planche, cle:x.cle, maj:x.maj, lu:x.lu, lu_maj:x.lu_maj }, c.lecture); });
  scGarderEtat();
}

/* Relu à chaque entrée, mais repeint seulement si quelque chose a changé. Rend une
   promesse : « Reprendre » attend cette réponse, une seconde au plus. */
function chargerChapitres(force){
  const m = mesChapitres;
  if(!scansOuverts() || (!force && m.quand && Date.now() - m.quand < 5000)) return Promise.resolve();
  /* Pendant un lot, la liste d'ici est tenue à jour chapitre par chapitre. */
  if(!force && m.etat && loTourne()) return Promise.resolve();
  /* Demandé pendant une lecture : elle a pu partir AVANT le changement. */
  if(m.encours){ if(force) m.encore = true; return m.encours; }
  return m.encours = scRelireListe(m);
}
async function scRelireListe(m){
  let etat = scEtatConnu(), err = '';
  m.encore = false;
  try{ etat = await scServeur({ action:'etat' }); }catch(e){ err = e.message; }
  if(m !== mesChapitres) return;
  /* Partie avant un envoi de lecture, la liste peut revenir après lui : elle ne doit
     pas ramener une planche plus ancienne que celle déjà retenue. */
  if(m.etat && etat !== m.etat) etat.chapitres.forEach(c=>{ const x = scChapitre(c.id); c.lecture = scPlusRecente(c.lecture, x && x.lecture); });
  const change = JSON.stringify([m.etat, m.err]) !== JSON.stringify([etat, err]) || m.phase !== 'pret';
  const premiere = m.phase !== 'pret';
  Object.assign(m, { encours:null, quand:Date.now(), etat:etat, err:err, phase:'pret' });
  /* Relue par un lot, la liste a grandi : elle ne bouge pas sous le doigt et se redessine
     à la prochaine entrée. Relue après un geste (supprimer), elle se redessine. */
  if(change && (premiere || !loRegarde())) peindreChapitres();
  if(!err){
    scansNoterVu(db.auth.uid); scGarderEtat(); scMenageLocal(etat.chapitres);
    lcMenage(etat.chapitres); lcAilleurs(); mgEnvoyer();
  }
  if(m.encore) return chargerChapitres(true);
}
/* Un travail à l'écran va être remplacé : on le dit avant. Après la question, on
   attend que son recul d'historique soit passé, sinon il annulerait `go()`. */
async function scLaisser(){
  const perdu = scan.phase === 'pret' && (!scan.stocke || scan.passe.length);
  if(!perdu) return true;
  if(!await confirmerDansFeuille(scan.stocke ? 'Des corrections ne sont pas enregistrées' : 'Une découpe n\'est pas enregistrée',
    '« ' + scan.titre + ' » sera à refaire si tu continues.', 'Continuer', 'Annuler')) return false;
  await scReculPasse();
  return true;
}
function scReculPasse(){ return new Promise(oui=>{ addEventListener('popstate', oui, { once:true }); setTimeout(oui, 450); }); }
/* Une feuille ouverte a posé une entrée d'historique. Avant de REMPLACER l'écran, il
   faut la retirer : sinon c'est elle qu'on remplace, et l'écran d'avant reste dessous. */
async function scFermerFeuille(){
  if(!document.getElementById('sheet').classList.contains('show')) return;
  closeSheet(); await scReculPasse();
}
async function scAjouter(type, fiche){
  if(scan.stocke){
    if(!await scLaisser()) return;
    scanJeton++; scan = { phase:'choix' };
  }
  if(scan.phase === 'envoi' && !envoiScan) scan = { phase:'choix' };
  ajoutPour = fiche ? { type:type, id:+fiche } : null;
  /* Depuis la fin d'un chapitre, le lecteur cède sa place : y revenir rouvrirait la
     première planche d'un chapitre fini. */
  if(view === 'lecteur') await scFermerFeuille();
  if(view === 'lecteur') return go('decoupe', { from:params.from }, 'enter', { remplacer:true });
  go('decoupe', { from:view }, 'enter');
}
async function scSupprimerChapitre(id){
  const c = scChapitre(id);
  if(!c || !await confirmerDansFeuille('Supprimer le chapitre ' + scNum(c.numero) + ' ?', 'Ses planches seront effacées de Backblaze. C\'est définitif.', 'Supprimer', 'Garder')) return;
  try{
    const r = await scServeur({ action:'supprimer', id:id });
    await scOublier(id); lcJeterChapitre(id);
    if(envoiScan && envoiScan.id === id){ scRendreDecoupe(); envoiScan = null; }
    toast(r.reste ? 'Backblaze ne répond pas : l\'effacement finira cette nuit'
      : r.attente ? 'Chapitre supprimé. Sa place revient dans 20 minutes' : 'Chapitre supprimé');
  }catch(e){ toast(e.message); }
  chargerChapitres(true);
}
async function scReverifier(){
  toast('Vérification…');
  try{ const r = await scServeur({ action:'controler' }); toast(r.ecart ? 'Il y a toujours ' + scMo(r.ecart) + ' en trop' : 'Tout est en ordre'); }catch(e){ toast(e.message); }
  chargerChapitres(true);
}
async function scPurger(n){
  if(!await confirmerDansFeuille('Supprimer ' + scPluriel(n, 'fichier', 'fichiers') + ' en trop ?', 'Ils n\'appartiennent à aucun chapitre enregistré. C\'est définitif.', 'Supprimer', 'Garder')) return;
  try{ await scServeur({ action:'purger', fichiers:n }); toast('Fichiers en trop supprimés'); }catch(e){ toast(e.message); }
  chargerChapitres(true);
}

/* ======================= 7. Corriger un chapitre enregistré =======================

   Le même écran que la découpe, sans les coupes : déplacer, retirer, recoller.
   Rien ne part avant « Enregistrer les corrections ». */
async function scVoirStocke(id){
  /* PAS DE `closeSheet()` ICI : il recule l'historique une tâche plus tard, donc
     APRÈS l'entrée que `go()` vient de pousser, et le balayage suivant sautait la
     liste. `go()` ferme la feuille lui-même, sans ce recul. Après une question,
     qui s'est refermée toute seule, on attend que ce recul soit passé. */
  if(!scEnvoiActif()) scRendreDecoupe();
  if(!await scLaisser()) return;
  const c = scChapitre(id), j = ++scanJeton;
  scLiberer();
  scan = { phase:'lecture', stocke:id, nom:scNomFiche(c.type, c.fiche) + ' · chapitre ' + scNum(c.numero), avance:'Ouverture du chapitre…' };
  go('decoupe', { from:'chapitres' });
  try{
    const r = await scServeur({ action:'lire', id:id });
    if(j !== scanJeton) return;
    const pl = [];
    r.planches.forEach(p=>{
      if(p.g && pl.length){ const d = pl[pl.length-1]; d.y1 += p.h; d.cles = d.cles.concat(p.c); d.srcs = d.srcs.concat(p.url); }
      else pl.push({ id:p.c, page:0, y0:0, y1:p.h, w:p.w, src:p.url, cles:[p.c], srcs:[p.url] });
    });
    scan = { phase:'pret', stocke:id, nom:'Chapitre enregistré', titre:scNomFiche(c.type, c.fiche), numero:c.numero, pages:0, refus:[], alertes:[],
      sources:[], sel:[], passe:[], etat:{ planches:pl, coupes:[] }, urls:[] };
  }catch(e){
    if(j !== scanJeton) return;
    scan = { phase:'choix', err:e.message };
  }
  if(view === 'decoupe') render();
}
/* Deux planches voisines n'en font plus qu'une : collées à la lecture. */
function scEtatColle(e, ids){
  const i = e.planches.findIndex(p=> ids.indexOf(p.id) >= 0), h = e.planches[i], b = e.planches[i+1];
  if(!h || !b || ids.indexOf(b.id) < 0) return e;
  const une = Object.assign({}, h, { y1:h.y1 + b.y1, cles:h.cles.concat(b.cles), srcs:h.srcs.concat(b.srcs) });
  return { planches:e.planches.map((p, k)=> k === i ? une : p).filter((_, k)=> k !== i + 1), coupes:e.coupes };
}
function scCollables(){ return !!scan.stocke && scan.sel.length === 2 && scEtatColle(scan.etat, scan.sel) !== scan.etat; }
function scColler(){ scChanger(scEtatColle(scan.etat, scan.sel), 'Planches recollées'); }
async function scCorriger(){
  if(!scan.passe.length || scan.occupe) return;
  const depart = scan.passe[0].etat.planches.reduce((n, p)=> n + p.cles.length, 0);
  const ote = depart - scan.etat.planches.reduce((n, p)=> n + p.cles.length, 0), s = scan;
  if(ote && !await confirmerDansFeuille('Retirer ' + scPluriel(ote, 'planche', 'planches') + ' ?', 'Elles seront effacées de Backblaze. C\'est définitif.', 'Enregistrer', 'Revenir')) return;
  s.occupe = true;
  try{
    scNoterMien(s.stocke);
    await scServeur({ action:'corriger', id:s.stocke, ordre:s.etat.planches.map(p=> p.cles) });
    s.passe = []; s.sel = []; toast('Corrections enregistrées');
  }catch(e){ toast(e.message); }
  s.occupe = false;
  if(s === scan) peindreScan();
  chargerChapitres(true);
}
