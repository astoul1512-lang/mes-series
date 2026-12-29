"use strict";
/* ===========================================================================
   LES SCANS — SPEC-13, LOT A : LA DÉCOUPE SEULE (28/12/2026)

   Un PDF de manga entre, des planches dans l'ordre en sortent. Rien ne part
   d'ici : compresser et envoyer sont dans app-18.

   LA RÈGLE QUI PASSE AVANT TOUTES LES AUTRES : un doute se montre, il ne se
   tranche pas en silence. D'où trois niveaux, et pas deux :
     · REFUS   — une page n'a pas pu être lue. Le chapitre serait incomplet, on
                 ne peut pas le valider ;
     · ALERTE  — la page est lue, mais quelque chose y est inhabituel ;
     · COUPE À REGARDER — la coupe est faite, l'œil doit la confirmer.

   POURQUOI PAS pdf.js. Son API publique ne rend que des pixels décodés ;
   `getRawData` n'existe que dans ses versions de test (vérifié sur la 6.5.438).
   La spec veut le JPEG d'origine. Les 22 fichiers d'Adrien ont tous un JPEG
   par page : un lecteur de cette taille y suffit, sans exception à la règle
   « aucune dépendance ». Ce qu'il ne sait pas lire, il le REFUSE en nommant la
   page — il ne devine jamais.

   Le fichier se lit de haut en bas : le PDF, le JPEG, la règle de coupe (pure),
   les pixels, l'état de l'écran (pur), l'écran.
   =========================================================================== */

/* ============================ 1. Lire le PDF ============================ */

/* L'erreur qui arrête tout le fichier. `code` sert aux tests, `message` se lit
   à l'écran. */
function scErreur(code, message){
  const e = new Error(message); e.code = code; return e;
}

const SC_BLANC = { 0:1, 9:1, 10:1, 12:1, 13:1, 32:1 };
const SC_DELIM = { 40:1, 41:1, 60:1, 62:1, 91:1, 93:1, 123:1, 125:1, 47:1, 37:1 };

/* Un lecteur d'objets PDF posé sur des octets. Ce qu'il rend :
     nombre · true/false/null · { nom } · { txt } · { ref } · { op } (un mot-clé)
     · tableau · { dic }.
   `undefined` veut dire « plus rien à lire ». */
function scLecteur(o, pos){
  let p = pos || 0;
  const n = o.length;
  function blancs(){
    while(p < n){
      if(SC_BLANC[o[p]]) p++;
      else if(o[p] === 37){ while(p < n && o[p] !== 10 && o[p] !== 13) p++; }
      else break;
    }
  }
  function mot(){
    let s = '';
    while(p < n && !SC_BLANC[o[p]] && !SC_DELIM[o[p]]) s += String.fromCharCode(o[p++]);
    return s;
  }
  function chaine(){
    let s = '', prof = 1; p++;
    while(p < n){
      const c = o[p++];
      if(c === 92){ s += String.fromCharCode(o[p++] || 0); continue; }
      if(c === 40) prof++;
      else if(c === 41 && --prof === 0) break;
      s += String.fromCharCode(c);
    }
    return { txt:s };
  }
  function lire(){
    blancs();
    if(p >= n) return undefined;
    const c = o[p];
    if(c === 47){
      p++;
      return { nom: mot().replace(/#([0-9a-fA-F]{2})/g, (_, h)=> String.fromCharCode(parseInt(h, 16))) };
    }
    if(c === 40) return chaine();
    if(c === 60){
      if(o[p+1] === 60){
        p += 2;
        const dic = Object.create(null);
        for(;;){
          const k = lire();
          if(k === undefined || (k && k.op === '>>')) break;
          if(!k || k.nom === undefined) continue;
          const v = lire();
          if(v === undefined || (v && v.op === '>>')) break;
          dic[k.nom] = v;
        }
        return { dic:dic };
      }
      let s = ''; p++;
      while(p < n && o[p] !== 62) s += String.fromCharCode(o[p++]);
      p++;
      s = s.replace(/[^0-9a-fA-F]/g, '');
      let t = '';
      for(let i = 0; i < s.length; i += 2) t += String.fromCharCode(parseInt((s.substr(i, 2) + '0').slice(0, 2), 16));
      return { txt:t };
    }
    if(c === 62){ if(o[p+1] === 62){ p += 2; return { op:'>>' }; } p++; return lire(); }
    if(c === 91){
      p++;
      const t = [];
      for(;;){
        const v = lire();
        if(v === undefined || (v && v.op === ']')) return t;
        t.push(v);
      }
    }
    if(c === 93){ p++; return { op:']' }; }
    if(SC_DELIM[c]){ p++; return lire(); }
    const m = mot();
    if(/^[+-]?(\d+\.?\d*|\.\d+)$/.test(m)){
      /* « 12 0 R » : trois mots pour une seule valeur. On regarde devant sans
         avancer, et on ne consomme que si c'en est vraiment une. */
      if(/^\d+$/.test(m)){
        const garde = p;
        blancs();
        const g = mot();
        if(/^\d+$/.test(g)){
          blancs();
          if(o[p] === 82 && (p+1 >= n || SC_BLANC[o[p+1]] || SC_DELIM[o[p+1]])){
            p++; return { ref:+m };
          }
        }
        p = garde;
      }
      return parseFloat(m);
    }
    if(m === 'true') return true;
    if(m === 'false') return false;
    if(m === 'null') return null;
    return { op:m };
  }
  return { lire:lire, pos:()=> p, aller:q=>{ p = q; } };
}

function scChercher(o, texte, de, fin){
  const c0 = texte.charCodeAt(0), l = texte.length;
  fin = Math.min(fin == null ? o.length : fin, o.length) - l;
  boucle: for(let i = de; i <= fin; i++){
    if(o[i] !== c0) continue;
    for(let k = 1; k < l; k++) if(o[i+k] !== texte.charCodeAt(k)) continue boucle;
    return i;
  }
  return -1;
}

/* Décompresser. `DecompressionStream` est dans Safari depuis iOS 16.4. Des
   octets en trop après la fin font lever certains navigateurs APRÈS avoir tout
   rendu : on garde donc ce qui est sorti, et on n'échoue que si rien n'est
   sorti. */
async function scDegonfler(o){
  if(typeof DecompressionStream === 'undefined')
    throw scErreur('navigateur', 'Ce navigateur ne sait pas ouvrir ce PDF.');
  const lect = new Blob([o]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const morceaux = []; let total = 0;
  try{
    for(;;){
      const r = await lect.read();
      if(r.done) break;
      morceaux.push(r.value); total += r.value.length;
    }
  }catch(e){ if(!total) throw scErreur('compression', 'Des données du PDF sont illisibles.'); }
  const sortie = new Uint8Array(total);
  let i = 0;
  morceaux.forEach(m=>{ sortie.set(m, i); i += m.length; });
  return sortie;
}

/* Les prédicteurs PNG, employés par les tables de références compressées. */
function scPredicteur(o, parms){
  const d = (parms && parms.dic) || {};
  if(!(d.Predictor >= 10)) return o;
  const bpp = Math.max(1, ((d.Colors || 1) * (d.BitsPerComponent || 8)) >> 3);
  const larg = Math.ceil((d.Columns || 1) * (d.Colors || 1) * (d.BitsPerComponent || 8) / 8);
  const rangs = Math.floor(o.length / (larg + 1)), s = new Uint8Array(rangs * larg);
  for(let r = 0; r < rangs; r++){
    const t = o[r*(larg+1)], src = r*(larg+1)+1, dst = r*larg;
    for(let i = 0; i < larg; i++){
      const a = i >= bpp ? s[dst+i-bpp] : 0, b = r ? s[dst-larg+i] : 0,
            c = r && i >= bpp ? s[dst-larg+i-bpp] : 0;
      let v = o[src+i];
      if(t === 1) v += a; else if(t === 2) v += b; else if(t === 3) v += (a+b) >> 1;
      else if(t === 4){
        const q = a+b-c, pa = Math.abs(q-a), pb = Math.abs(q-b), pc = Math.abs(q-c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      }
      s[dst+i] = v;
    }
  }
  return s;
}

/* Ouvre un PDF et rend de quoi suivre ses références. */
async function scOuvrirPdf(o){
  if(scChercher(o, '%PDF-', 0, 1024) < 0) throw scErreur('pas-pdf', 'Ce fichier n\'est pas un PDF.');
  const table = new Map();           // numéro -> { pos } ou { dans, rang }
  const cache = new Map(), paquets = new Map();
  let queue = null, reconstruite = false;

  const val = async v => {
    let garde = 0;
    while(v && v.ref !== undefined && garde++ < 20) v = await objet(v.ref);
    return v;
  };

  function objetA(pos, num){
    const l = scLecteur(o, pos);
    const a = l.lire(), g = l.lire(), m = l.lire();
    if(typeof a !== 'number' || typeof g !== 'number' || !m || m.op !== 'obj') return undefined;
    if(num !== undefined && a !== num) return undefined;
    const v = l.lire();
    if(v && v.dic){
      const apres = l.lire();
      if(apres && apres.op === 'stream'){
        let d = l.pos();
        if(o[d] === 13) d++;
        if(o[d] === 10) d++;
        return { dic:v.dic, debut:d };
      }
    }
    return v;
  }

  /* Les octets d'un flux. La longueur annoncée est VÉRIFIÉE : si « endstream »
     n'est pas au bout, on le cherche plutôt que de rendre des octets faux. */
  async function brut(f){
    if(f.octets) return f.octets;
    const l = await val(f.dic.Length);
    if(typeof l === 'number' && l >= 0 && f.debut + l <= o.length
       && scChercher(o, 'endstream', f.debut + l, f.debut + l + 16) >= 0)
      return o.subarray(f.debut, f.debut + l);
    const fin = scChercher(o, 'endstream', f.debut);
    if(fin < 0) throw scErreur('tronque', 'Le PDF est coupé avant la fin.');
    return o.subarray(f.debut, fin);
  }
  async function filtres(f){
    const v = await val(f.dic.Filter !== undefined ? f.dic.Filter : f.dic.F);
    const t = v == null ? [] : (Array.isArray(v) ? v : [v]);
    const s = [];
    for(const x of t){ const y = await val(x); s.push(y && y.nom); }
    return s;
  }
  /* Déroule les filtres jusqu'au premier qu'on ne sait pas défaire (une image
     JPEG, justement) ; `reste` dit lesquels attendent encore. */
  async function octets(f){
    const fl = await filtres(f);
    let parms = await val(f.dic.DecodeParms);
    if(!Array.isArray(parms)) parms = [parms];
    let b = await brut(f), i = 0;
    for(; i < fl.length; i++){
      if(fl[i] !== 'FlateDecode' && fl[i] !== 'Fl') break;
      b = scPredicteur(await scDegonfler(b), await val(parms[i]));
    }
    return { o:b, reste:fl.slice(i) };
  }

  async function objet(num){
    if(cache.has(num)) return cache.get(num);
    const e = table.get(num);
    let v;
    if(e && e.pos !== undefined){
      v = objetA(e.pos, num);
      if(v === undefined && !reconstruite){ reconstruire(); return objet(num); }
    }else if(e){
      let pq = paquets.get(e.dans);
      if(!pq){
        const f = await objet(e.dans);
        pq = new Map();
        if(f && f.debut !== undefined){
          const d = (await octets(f)).o, l = scLecteur(d, 0), nb = await val(f.dic.N), prem = await val(f.dic.First);
          const tete = [];
          for(let i = 0; i < nb; i++) tete.push([l.lire(), l.lire()]);
          tete.forEach(t=> pq.set(t[0], scLecteur(d, prem + t[1]).lire()));
        }
        paquets.set(e.dans, pq);
      }
      v = pq.get(num);
    }
    if(v === undefined) v = null;
    cache.set(num, v);
    return v;
  }

  /* La table est abîmée : on relit le fichier et on relève chaque « n g obj ».
     Le dernier gagne — c'est la règle du format, une correction s'ajoute à la
     fin du fichier. */
  function reconstruire(){
    reconstruite = true; table.clear(); cache.clear(); paquets.clear();
    let i = 0;
    while((i = scChercher(o, 'obj', i)) >= 0){
      let k = i - 1;
      const chiffres = ()=>{ let s = ''; while(k >= 0 && o[k] >= 48 && o[k] <= 57) s = String.fromCharCode(o[k--]) + s; return s; };
      while(k >= 0 && SC_BLANC[o[k]]) k--;
      const g = chiffres();
      const avant = k;
      while(k >= 0 && SC_BLANC[o[k]]) k--;
      const num = g && avant !== k ? chiffres() : '';
      if(num) table.set(+num, { pos:k+1 });
      i += 3;
    }
    let t = -1, j = 0;
    while((j = scChercher(o, 'trailer', j)) >= 0){
      const d = scLecteur(o, j + 7).lire();
      if(d && d.dic && d.dic.Root) t = d;
      j += 7;
    }
    if(t !== -1) queue = Object.assign(Object.create(null), queue || {}, t.dic);
  }

  async function lireTables(){
    let q = -1, j = Math.max(0, o.length - 2048);
    while((j = scChercher(o, 'startxref', j)) >= 0){ q = j; j += 9; }
    let pos = q < 0 ? undefined : scLecteur(o, q + 9).lire();
    const vus = {}, aVoir = [pos];
    while(aVoir.length){
      pos = aVoir.shift();
      if(typeof pos !== 'number' || vus[pos] || pos >= o.length) continue;
      vus[pos] = 1;
      const l = scLecteur(o, pos);
      const premier = l.lire();
      let dic;
      if(premier && premier.op === 'xref'){
        for(;;){
          const a = l.lire();
          if(a && a.op === 'trailer'){ const t = l.lire(); dic = t && t.dic; break; }
          const nb = l.lire();
          if(typeof a !== 'number' || typeof nb !== 'number') break;
          for(let i = 0; i < nb; i++){
            const ou = l.lire(); l.lire(); const sorte = l.lire();
            if(sorte && sorte.op === 'n' && !table.has(a+i)) table.set(a+i, { pos:ou });
          }
        }
      }else{
        const f = objetA(pos);
        if(f && f.debut !== undefined && f.dic.W){
          dic = f.dic;
          const d = (await octets(f)).o, w = dic.W, larg = w[0]+w[1]+w[2];
          const idx = dic.Index || [0, dic.Size];
          let p = 0;
          const nb = n=>{ let v = 0; while(n--) v = v*256 + d[p++]; return v; };
          for(let k = 0; k < idx.length; k += 2) for(let i = 0; i < idx[k+1] && p + larg <= d.length; i++){
            const t = w[0] ? nb(w[0]) : 1, a = nb(w[1]), b = nb(w[2]), num = idx[k]+i;
            if(table.has(num)) continue;
            if(t === 1) table.set(num, { pos:a });
            else if(t === 2) table.set(num, { dans:a, rang:b });
          }
        }
      }
      if(!dic) continue;
      if(!queue) queue = dic;
      aVoir.push(dic.XRefStm, dic.Prev);
    }
  }

  try{ await lireTables(); }catch(e){ queue = null; }
  if(!queue || !queue.Root) reconstruire();
  if(queue && queue.Encrypt) throw scErreur('protege', 'Ce PDF est protégé : il faut une version sans mot de passe.');
  let racine = queue && await val(queue.Root);
  if((!racine || !racine.dic || !(await val(racine.dic.Pages))) && !reconstruite){
    reconstruire(); racine = queue && await val(queue.Root);
  }
  if(!racine || !racine.dic) throw scErreur('illisible', 'Ce PDF est abîmé : sa liste de pages est introuvable.');
  return { val:val, octets:octets, filtres:filtres, racine:racine.dic };
}

/* L'ORDRE EST CELUI DE L'ARBRE DES PAGES, et de rien d'autre : ni la place des
   objets dans le fichier, ni leur numéro. Un maillon manquant n'est pas sauté :
   il devient une page illisible, à son rang. */
async function scPagesPdf(pdf){
  const pages = [], vus = new Set();
  const HERITE = ['Resources','MediaBox','CropBox','Rotate'];
  async function descendre(noeud, herite, prof){
    const n = await pdf.val(noeud);
    if(noeud && noeud.ref !== undefined && n && n.dic && n.dic.Kids){
      if(vus.has(noeud.ref) || prof > 60) return;
      vus.add(noeud.ref);
    }
    if(!n || !n.dic){ pages.push(null); return; }
    const h = Object.assign({}, herite);
    HERITE.forEach(k=>{ if(n.dic[k] !== undefined) h[k] = n.dic[k]; });
    const enfants = await pdf.val(n.dic.Kids);
    if(Array.isArray(enfants)){ for(const e of enfants) await descendre(e, h, prof + 1); return; }
    pages.push(Object.assign(Object.create(null), n.dic, h));
  }
  await descendre(pdf.racine.Pages, {}, 0);
  const tete = await pdf.val(pdf.racine.Pages);
  const annonce = tete && tete.dic ? await pdf.val(tete.dic.Count) : null;
  return { pages:pages, annonce: typeof annonce === 'number' ? annonce : null };
}

function scMul(m, n){   // m d'abord, puis n
  return [m[0]*n[0]+m[1]*n[2], m[0]*n[1]+m[1]*n[3], m[2]*n[0]+m[3]*n[2], m[2]*n[1]+m[3]*n[3],
          m[4]*n[0]+m[5]*n[2]+n[4], m[4]*n[1]+m[5]*n[3]+n[5]];
}

/* Ce qu'une page DESSINE vraiment. Une ressource déclarée mais jamais posée ne
   compte pas ; du texte invisible (mode 3, la couche d'un OCR) non plus. */
async function scDessins(pdf, page){
  const r = { images:[], texte:false, traits:false };
  async function jouer(o, ressources, base, prof){
    const res = await pdf.val(ressources), xo = res && res.dic ? await pdf.val(res.dic.XObject) : null;
    const l = scLecteur(o, 0);
    let pile = [], ctm = base, mode = 0;
    const etats = [];
    const pose = t => { if(mode !== 3 && t && t.txt !== undefined && /[^\s\0]/.test(t.txt)) r.texte = true; };
    for(;;){
      const v = l.lire();
      if(v === undefined) break;
      if(!v || v.op === undefined){ pile.push(v); if(pile.length > 200) pile.shift(); continue; }
      const op = v.op;
      if(op === 'q') etats.push([ctm, mode]);
      else if(op === 'Q'){ if(etats.length){ const e = etats.pop(); ctm = e[0]; mode = e[1]; } }
      else if(op === 'cm') ctm = scMul(pile.slice(-6), ctm);
      else if(op === 'Tr') mode = pile[pile.length-1];
      else if(op === 'Tj' || op === "'" || op === '"') pose(pile[pile.length-1]);
      else if(op === 'TJ') (pile[pile.length-1] || []).forEach(pose);
      /* Un aplat posé AVANT l'image est un fond ; après, il la recouvre. */
      else if(/^(f|F|f\*|B|B\*|b|b\*|S|s|sh)$/.test(op)){ if(r.images.length) r.traits = true; }
      else if(op === 'BI'){
        let p = scChercher(o, 'ID', l.pos());
        r.images.push({ enLigne:true, ctm:ctm });
        for(p = p < 0 ? o.length : p + 3; p < o.length; p++)
          if(o[p] === 69 && o[p+1] === 73 && SC_BLANC[o[p-1]] && (p+2 >= o.length || SC_BLANC[o[p+2]])) break;
        l.aller(Math.min(o.length, p + 2));
      }
      else if(op === 'Do'){
        const nom = pile[pile.length-1];
        const x = nom && xo && xo.dic ? await pdf.val(xo.dic[nom.nom]) : null;
        const sorte = x && x.dic ? await pdf.val(x.dic.Subtype) : null;
        if(sorte && sorte.nom === 'Form' && prof < 6){
          const f = await pdf.octets(x);
          if(f.reste.length) throw scErreur('contenu', 'son contenu est illisible');
          const m = await pdf.val(x.dic.Matrix);
          await jouer(f.o, x.dic.Resources || ressources, Array.isArray(m) ? scMul(m, ctm) : ctm, prof + 1);
        }else r.images.push({ x:x, ctm:ctm });
      }
      pile = [];
    }
  }
  let c = await pdf.val(page.Contents);
  c = c == null ? [] : (Array.isArray(c) ? c : [c]);
  const bouts = [];
  for(const x of c){
    const f = await pdf.val(x);
    if(!f || f.debut === undefined) continue;
    const d = await pdf.octets(f);
    if(d.reste.length) throw scErreur('contenu', 'son contenu est illisible');
    bouts.push(d.o);
  }
  /* Les morceaux forment UN seul contenu : un `q` ouvert dans l'un se ferme
     dans l'autre. On les recolle avec un blanc entre deux. */
  const tout = new Uint8Array(bouts.reduce((a, b)=> a + b.length + 1, 0)).fill(32);
  let i = 0; bouts.forEach(b=>{ tout.set(b, i); i += b.length + 1; });
  await jouer(tout, page.Resources, [1,0,0,1,0,0], 0);
  const an = await pdf.val(page.Annots);
  for(const a of (Array.isArray(an) ? an : [])){
    const d = await pdf.val(a), s = d && d.dic ? await pdf.val(d.dic.Subtype) : null;
    if(s && !/^(Link|Popup)$/.test(s.nom)) r.traits = true;
  }
  return r;
}

/* ============================ 2. Lire le JPEG ============================ */

/* Dimensions, composantes, et surtout : EST-IL ENTIER ? Un JPEG coupé se
   décode sans erreur dans un navigateur — le bas de la planche sort gris. Les
   données compressées ne contiennent jamais FF D9 par hasard : son absence
   suffit donc à dire « il manque la fin ». */
function scLireJpeg(o){
  let p = 0;
  while(p < o.length - 1 && !(o[p] === 0xff && o[p+1] === 0xd8)) p++;
  if(p >= o.length - 1) return null;
  const r = { debut:p, w:0, h:0, comps:0, exif:[], entier:false };
  p += 2;
  while(p < o.length - 3){
    if(o[p] !== 0xff){ p++; continue; }
    const m = o[p+1];
    if(m === 0xff){ p++; continue; }
    if(m === 0 || m === 1 || (m >= 0xd0 && m <= 0xd8)){ p += 2; continue; }
    const l = (o[p+2] << 8) | o[p+3];
    if(m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc){
      r.h = (o[p+5] << 8) | o[p+6]; r.w = (o[p+7] << 8) | o[p+8]; r.comps = o[p+9];
    }
    if(m === 0xe1 && o[p+4] === 0x45 && o[p+5] === 0x78) r.exif.push([p, p + 2 + l]);
    if(m === 0xda){
      for(let q = o.length - 2; q > p; q--)
        if(o[q] === 0xff && o[q+1] === 0xd9){ r.entier = true; break; }
      break;
    }
    p += 2 + l;
  }
  return r;
}

/* Le JPEG prêt à être affiché. Le bloc EXIF est retiré : un PDF ignore son
   orientation, un navigateur l'applique — la planche sortirait tournée. */
function scBlobPage(page){
  const o = page.octets, bouts = [];
  let i = page.jpeg.debut;
  page.jpeg.exif.forEach(e=>{ bouts.push(o.subarray(i, e[0])); i = e[1]; });
  bouts.push(o.subarray(i));
  return new Blob(bouts, { type:'image/jpeg' });
}

/* Toutes les pages d'un PDF, dans l'ordre. Chacune porte SOIT ses dimensions,
   SOIT un `refus` écrit pour être lu. */
async function scLirePages(o, suivi){
  const pdf = await scOuvrirPdf(o);
  const arbre = await scPagesPdf(pdf);
  const sortie = [];
  for(let i = 0; i < arbre.pages.length; i++){
    const n = i + 1, p = { n:n, w:0, h:0, alertes:[] };
    sortie.push(p);
    try{
      if(!arbre.pages[i]) throw scErreur('page', 'elle est abîmée dans le PDF');
      const d = await scDessins(pdf, arbre.pages[i]);
      if(!d.images.length) throw scErreur('sans-image', 'elle ne contient aucune image');
      if(d.images.length > 1) throw scErreur('plusieurs', 'elle contient ' + d.images.length + ' images au lieu d\'une');
      const im = d.images[0];
      if(im.enLigne || !im.x || im.x.debut === undefined) throw scErreur('image', 'son image est introuvable');
      const f = await pdf.octets(im.x);
      if(f.reste.length !== 1 || !/^(DCTDecode|DCT)$/.test(f.reste[0]))
        throw scErreur('format', 'son image n\'est pas un JPEG');
      const j = scLireJpeg(f.o);
      if(!j || !j.w || !j.h) throw scErreur('image', 'son image est illisible');
      if(!j.entier) throw scErreur('coupee', 'son image est incomplète');
      if(j.comps === 4) throw scErreur('cmjn', 'ses couleurs sont prévues pour l\'imprimerie (CMJN)');
      const dec = await pdf.val(im.x.dic.Decode);
      if(Array.isArray(dec) && dec[0] > dec[1]) throw scErreur('inversee', 'son image est enregistrée en négatif');
      const m = im.ctm, rot = await pdf.val(arbre.pages[i].Rotate);
      const eps = 0.001 * (Math.abs(m[0]) + Math.abs(m[3]));
      if((rot || 0) % 360 !== 0 || Math.abs(m[1]) > eps || Math.abs(m[2]) > eps || m[0] <= 0 || m[3] <= 0)
        throw scErreur('tournee', 'son image est tournée ou retournée');
      p.w = j.w; p.h = j.h; p.octets = f.o; p.jpeg = j;
      if(d.texte) p.alertes.push({ code:'texte', texte:'du texte est posé par-dessus l\'image, il n\'est pas dans la planche' });
      if(d.traits) p.alertes.push({ code:'traits', texte:'un dessin est posé par-dessus l\'image, il n\'est pas dans la planche' });
      if(im.x.dic.SMask || im.x.dic.Mask) p.alertes.push({ code:'masque', texte:'une partie de l\'image est masquée dans le PDF' });
      let b = await pdf.val(arbre.pages[i].CropBox || arbre.pages[i].MediaBox);
      if(Array.isArray(b) && b.length === 4){
        const v = []; for(const x of b) v.push(await pdf.val(x));
        const tx = 0.01 * Math.abs(v[2]-v[0]), ty = 0.01 * Math.abs(v[3]-v[1]);
        if(m[4] < Math.min(v[0],v[2]) - tx || m[5] < Math.min(v[1],v[3]) - ty
           || m[4]+m[0] > Math.max(v[0],v[2]) + tx || m[5]+m[3] > Math.max(v[1],v[3]) + ty)
          p.alertes.push({ code:'rognee', texte:'le PDF ne montre qu\'une partie de son image' });
      }
    }catch(e){ p.refus = { code:e.code || 'page', texte: e.code ? e.message : 'elle est illisible' }; }
    if(suivi) suivi(n, arbre.pages.length);
  }
  if(!sortie.length) throw scErreur('vide', 'Ce PDF ne contient aucune page.');
  return { pages:sortie, annonce:arbre.annonce };
}

/* ======================= 3. La règle de coupe (pure) ======================= */

const SC_TOLERANCE = 0.005;     // écart admis entre une planche et H (0,5 %)
const SC_ENCRE = 0.05;          // au-delà, l'encre traverse la coupe
const SC_SOMBRE = 110;
const SC_LIGNES = 6;            // de chaque côté de la coupe

function scMediane(t){
  /* La médiane BASSE, pas la moyenne des deux du milieu : H doit être la
     hauteur d'une vraie page, sinon aucun multiple ne tombe juste. */
  const s = t.slice().sort((a, b)=> a - b);
  return s.length ? s[(s.length - 1) >> 1] : null;
}
/* H, par fichier. Les doubles pages sont écartées dès qu'une page en hauteur
   existe (Adrien, 28/12) : leur hauteur peut différer et tirer la médiane. */
function scHauteurType(pages){
  const lues = pages.filter(p => p.w && p.h && p.h <= 2 * p.w);
  const debout = lues.filter(p => p.h >= p.w);
  return scMediane((debout.length ? debout : lues).map(p => p.h));
}

/* Ce qu'on fait d'une page : `simple`, `double` ou `bande`. Une bande sans
   `coupes` est à chercher dans les pixels. */
function scPlanPage(p, H){
  if(p.w > p.h) return { sorte:'double', coupes:[],
    haute: !!H && p.h >= 2 * H * (1 - SC_TOLERANCE) };
  if(p.h <= 2 * p.w) return { sorte:'simple', coupes:[],
    haute: !!H && p.h >= 2 * H * (1 - SC_TOLERANCE) };
  const nb = H ? Math.round(p.h / H) : 0;
  if(nb >= 1 && Math.abs(p.h / nb - H) <= H * SC_TOLERANCE){
    /* On coupe à hauteur ÷ nombre, pas aux multiples de H : un pixel d'écart
       sur H en ferait seize au bas d'une bande de seize planches. */
    const c = [];
    for(let i = 1; i < nb; i++) c.push(Math.round(i * p.h / nb));
    return { sorte:'bande', coupes:c };
  }
  return { sorte:'bande', coupes:null };
}

/* LES DEUX CONTRÔLES D'UNE COUPE, sur `2 × SC_LIGNES` lignes de gris.
   1. L'encre qui traverse : une colonne compte si ses 12 pixels sont tous
      sombres. Au-delà de 5 % des colonnes, à regarder.
   2. Le dessin qui continue (Adrien, 28/12) : le premier contrôle ne voit que
      le noir, une coupe fausse dans un ciel gris lui échappait. Si les deux
      lignes voisines se ressemblent (écart moyen < 10) sans que la zone soit
      du papier blanc (97 % de pixels au-dessus de 235), à regarder. */
function scControleCoupe(gris, w){
  const nl = 2 * SC_LIGNES;
  let traverse = 0, ecart = 0, clairs = 0;
  for(let x = 0; x < w; x++){
    let tout = true;
    for(let y = 0; y < nl; y++){
      const g = gris[y*w + x];
      if(g >= SC_SOMBRE) tout = false;
      if(g > 235) clairs++;
    }
    if(tout) traverse++;
    ecart += Math.abs(gris[(SC_LIGNES-1)*w + x] - gris[SC_LIGNES*w + x]);
  }
  const r = { encre: traverse / w, ecart: ecart / w, clair: clairs / (nl * w), raisons:[] };
  if(r.encre > SC_ENCRE) r.raisons.push('encre');
  if(r.ecart < 10 && r.clair < 0.97) r.raisons.push('continu');
  return r;
}

/* Une bande dont la hauteur ne tombe pas juste. `lignes` donne, pour chaque
   ligne de pixels, l'écart moyen avec la précédente (`ecart`) et l'amplitude
   de gris (`ampl`).
   On relève les endroits où l'on POURRAIT couper — rupture nette, ou milieu
   d'une gouttière unie — puis on cherche un pas régulier qui y tombe à chaque
   fois. C'est la régularité qui fait la preuve : un webtoon a des gouttières
   partout, mais aucune cadence. Sans cadence, `null` : la bande reste entière.
   Tout ce qui sort d'ici est « à regarder », sans exception. */
function scCoupesLibres(lignes, w, h, H){
  const cand = [];
  let d = -1;
  for(let y = 1; y < h; y++){
    if(lignes.ecart[y] >= 40) cand.push(y);
    if(lignes.ampl[y] <= 24){ if(d < 0) d = y; }
    else if(d >= 0){ if(y - d >= 8) cand.push((d + y) >> 1); d = -1; }
  }
  cand.sort((a, b)=> a - b);
  /* Le candidat le plus proche de `y`, à 2 % d'une planche. */
  const pres = (y, pas)=>{
    let m = null;
    for(const c of cand){
      if(c > y + pas * 0.02) break;
      if(Math.abs(c - y) <= pas * 0.02 && (m === null || Math.abs(c - y) < Math.abs(m - y))) m = c;
    }
    return m;
  };
  const essayer = pas=>{
    const t = [];
    let y = 0, somme = 0;
    while(h - y > pas * 1.03){
      const c = pres(y + pas, pas);
      if(c === null) return null;
      somme += Math.abs(c - y - pas); t.push(c); y = c;
    }
    return t.length ? { coupes:t, faute: somme / t.length + (Math.abs(h - y - pas) > pas * 0.03 ? pas * 0.05 : 0) } : null;
  };
  /* D'abord des parts ÉGALES : c'est ainsi qu'une bande est fabriquée. Chaque
     coupe doit tomber dans une gouttière — n'importe où, pas seulement en son
     milieu : une marge basse et une marge haute n'ont pas la même taille — ou
     sur une rupture. Le format le plus proche de H gagne. */
  const libre = y=>{
    for(let k = y - 3; k <= y + 3; k++) if(lignes.ecart[k] >= 40) return true;
    for(let k = y - 4; k < y + 4; k++) if(!(lignes.ampl[k] <= 24)) return false;
    return true;
  };
  const parts = [];
  for(let nb = Math.max(2, Math.ceil(h / (w * 1.65))); nb <= h / (w * 1.3); nb++) parts.push(nb);
  const vise = H || w * 1.43;
  parts.sort((a, b)=> Math.abs(h/a - vise) - Math.abs(h/b - vise));
  for(const nb of parts){
    const t = [];
    for(let i = 1; i < nb; i++) t.push(Math.round(i * h / nb));
    if(t.every(libre)) return t;
  }
  let mieux = null;
  const garder = r=>{ if(r && (!mieux || r.faute < mieux.faute)) mieux = r; };
  if(H) garder(essayer(H));
  /* Sans H, ou H sans succès : on essaie les formats d'une planche de manga,
     de 1,3 à 1,65 fois la largeur. */
  if(!mieux) for(let k = 130; k <= 165; k++) garder(essayer(w * k / 100));
  return mieux ? mieux.coupes : null;
}

/* Le numéro lu dans le nom du fichier : 5, 1010, 10.5, ou null. */
function scNumero(nom){
  const s = String(nom || '').normalize('NFC').replace(/\.(pdf|cbz)$/i, '').replace(/_/g, ' ');
  let m = /\bch(?:ap(?:itre|ter)?)?s?[\s.\-#n°]*(\d+(?:[.,]\d+)?)/i.exec(s);
  if(!m){
    const t = s.replace(/\b(?:t|tome|v|vol|volume)[\s.]*\d+/ig, ' ').match(/\d+(?:[.,]\d+)?/g);
    if(t) m = [0, t[t.length-1]];
  }
  return m ? parseFloat(m[1].replace(',', '.')) : null;
}
function scTitre(nom){
  const s = String(nom || '').normalize('NFC').replace(/\.(pdf|cbz)$/i, '').replace(/_/g, ' ');
  return s.replace(/[\s\-–,#]*\bch(?:ap(?:itre|ter)?)?s?[\s.\-#n°]*\d.*$/i, '').trim() || s.trim();
}
/* Tri par numéro, EN NOMBRE (2 avant 10). Un fichier sans numéro passe à la
   fin, dans l'ordre reçu. */
function scTrier(noms){
  return noms.map((n, i)=> ({ n:n, i:i, c:scNumero(n) }))
    .sort((a, b)=> (a.c === null) - (b.c === null) || (a.c - b.c) || (a.i - b.i)).map(x => x.n);
}

/* ============================ 4. Les pixels ============================ */

function scImage(blob){
  return new Promise((oui, non)=>{
    const u = URL.createObjectURL(blob), im = new Image();
    im.onload = ()=> oui({ im:im, fermer:()=>{ URL.revokeObjectURL(u); im.src = ''; } });
    im.onerror = ()=>{ URL.revokeObjectURL(u); non(scErreur('image', 'son image est illisible')); };
    im.src = u;
  });
}
function scToile(w, h){
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
/* Safari garde la mémoire d'une toile jusqu'au ramassage ; la réduire à rien la
   rend tout de suite. Sur une bande de 19 200 px, ça compte. */
function scJeter(c){ c.width = 0; c.height = 0; }
function scGris(ctx, y, w, h){
  const d = ctx.getImageData(0, y, w, h).data, g = new Uint8Array(w * h);
  for(let i = 0, j = 0; i < g.length; i++, j += 4)
    g[i] = (d[j]*299 + d[j+1]*587 + d[j+2]*114 + 500) / 1000;
  return g;
}
/* Un morceau d'image en petit JPEG, et son adresse. */
function scExtrait(im, w, y, h, larg){
  const e = Math.min(1, larg / w), c = scToile(Math.max(1, Math.round(w*e)), Math.max(1, Math.round(h*e)));
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(im, 0, y, w, h, 0, 0, c.width, c.height);
  return new Promise(oui=> c.toBlob(b=>{ scJeter(c); oui(b ? URL.createObjectURL(b) : ''); }, 'image/jpeg', 0.82));
}
/* Le relevé ligne à ligne d'une bande, par tranches : jamais la bande entière
   dans une seule toile. */
function scReleverLignes(im, w, h){
  const r = { ecart:new Float32Array(h), ampl:new Uint8Array(h) };
  const T = 1000, c = scToile(w, T), x = c.getContext('2d', { willReadFrequently:true });
  let avant = null;
  for(let y0 = 0; y0 < h; y0 += T){
    const n = Math.min(T, h - y0);
    x.drawImage(im, 0, y0, w, n, 0, 0, w, n);
    const g = scGris(x, 0, w, n);
    for(let y = 0; y < n; y++){
      let mi = 255, ma = 0, s = 0;
      for(let k = 0; k < w; k++){
        const v = g[y*w+k];
        if(v < mi) mi = v; if(v > ma) ma = v;
        const q = y ? g[(y-1)*w+k] : (avant ? avant[k] : v);
        s += Math.abs(v - q);
      }
      r.ecart[y0+y] = s / w; r.ampl[y0+y] = ma - mi;
    }
    avant = g.slice((n-1)*w, n*w);
  }
  scJeter(c);
  return r;
}

const SC_VIGNETTE = 220, SC_APERCU = 460;

/* LE PASSAGE COMPLET : des octets d'un PDF aux planches. Une page à la fois,
   dans l'ordre, et chaque planche reçoit son rang AVANT toute conversion : le
   temps de décodage ne peut donc rien intervertir. `opts.vivant` rend faux
   quand la personne a choisi un autre fichier entre-temps. */
async function scAnalyser(o, opts){
  opts = opts || {};
  const vivant = opts.vivant || (()=> true);
  const lu = await scLirePages(o);
  const pages = lu.pages, H = scHauteurType(pages);
  const r = { H:H, pages:pages, planches:[], coupes:[], refus:[], alertes:[],
              bandes:0, doubles:0, continu:false };
  if(lu.annonce !== null && lu.annonce !== pages.length)
    r.refus.push({ page:0, code:'compte', texte:'Le PDF annonce ' + lu.annonce + ' pages, il en contient ' + pages.length + '.' });
  for(const p of pages){
    if(!vivant()) return null;
    if(p.refus){ r.refus.push({ page:p.n, code:p.refus.code, texte:'Page ' + p.n + ' : ' + p.refus.texte + '.' }); continue; }
    let img;
    try{
      img = await scImage(scBlobPage(p));
      if(img.im.naturalWidth !== p.w || img.im.naturalHeight !== p.h) throw scErreur('image', 'son image est illisible');
    }catch(e){
      if(img) img.fermer();
      p.refus = { code:'image', texte:'son image est illisible' };
      r.refus.push({ page:p.n, code:'image', texte:'Page ' + p.n + ' : son image est illisible.' });
      continue;
    }
    const plan = scPlanPage(p, H);
    p.sorte = plan.sorte;
    if(plan.sorte === 'double') r.doubles++;
    if(plan.haute) p.alertes.push({ code:'haute', texte:'elle est au moins deux fois plus haute que les autres : peut-être plusieurs planches' });
    let coupes = plan.coupes, libre = false;
    if(plan.sorte === 'bande'){
      r.bandes++;
      if(!coupes){
        libre = true;
        coupes = scCoupesLibres(scReleverLignes(img.im, p.w, p.h), p.w, p.h, H);
        if(!coupes){
          coupes = []; r.continu = true;
          p.alertes.push({ code:'continu', texte:'longue bande sans coupe sûre, gardée entière' });
        }
      }
    }
    p.alertes.forEach(a=> r.alertes.push({ page:p.n, code:a.code, texte:'Page ' + p.n + ' : ' + a.texte + '.' }));
    const bornes = [0].concat(coupes, [p.h]);
    for(let i = 0; i < bornes.length - 1; i++){
      const pl = { id:'p' + p.n + '-' + bornes[i] + '-' + bornes[i+1], page:p.n, y0:bornes[i], y1:bornes[i+1], w:p.w, src:'' };
      r.planches.push(pl);
    }
    for(const y of coupes){
      const c = scToile(p.w, 2 * SC_LIGNES), x = c.getContext('2d', { willReadFrequently:true });
      x.drawImage(img.im, 0, y - SC_LIGNES, p.w, 2*SC_LIGNES, 0, 0, p.w, 2*SC_LIGNES);
      const k = scControleCoupe(scGris(x, 0, p.w, 2*SC_LIGNES), p.w);
      scJeter(c);
      if(libre) k.raisons.push('libre');
      const cp = { id:'c' + p.n + '-' + y, page:p.n, y:y, encre:k.encre, ecart:k.ecart, clair:k.clair,
                   raisons:k.raisons, vue:!k.raisons.length, haut:'', bas:'' };
      if(!cp.vue && !opts.sansImages){
        const z = Math.min(Math.round(p.w * 0.37), y, p.h - y);
        cp.haut = await scExtrait(img.im, p.w, y - z, z, SC_APERCU);
        cp.bas = await scExtrait(img.im, p.w, y, z, SC_APERCU);
      }
      r.coupes.push(cp);
    }
    if(!opts.sansImages) for(const pl of r.planches) if(pl.page === p.n)
      pl.src = await scExtrait(img.im, p.w, pl.y0, pl.y1 - pl.y0, SC_VIGNETTE);
    img.fermer();
    if(opts.suivi) opts.suivi(p.n, pages.length);
  }
  return r;
}

/* ====================== 5. L'état de la vérification (pur) ====================== */

/* Ces fonctions ne modifient JAMAIS ce qu'on leur donne : elles rendent un
   nouvel état. C'est ce qui rend « Annuler » exact — on garde l'ancien, on le
   remet, il n'y a rien à défaire. */
function scVoisines(e, c){
  const a = e.planches.findIndex(p => p.page === c.page && p.y1 === c.y);
  const b = e.planches.findIndex(p => p.page === c.page && p.y0 === c.y);
  return a < 0 || b < 0 ? null : { haut:a, bas:b };
}
/* Une coupe dont une des deux planches a été retirée ne se pose plus. Elle se
   DÉDUIT de l'état au lieu d'y être notée : annuler le retrait la fait revenir. */
function scCoupesPosees(e){ return e.coupes.filter(c => scVoisines(e, c)); }
function scDoutes(e){ return scCoupesPosees(e).filter(c => !c.vue); }

function scEtatVue(e, idCoupe){
  return { planches:e.planches, coupes:e.coupes.map(c => c.id === idCoupe ? Object.assign({}, c, { vue:true }) : c) };
}
/* Recoller : la planche entière prend la place de celle du DESSUS. */
function scEtatRecolle(e, idCoupe){
  const c = e.coupes.find(x => x.id === idCoupe), v = c && scVoisines(e, c);
  if(!v) return e;
  const h = e.planches[v.haut], b = e.planches[v.bas];
  const une = { id:'p' + h.page + '-' + h.y0 + '-' + b.y1, page:h.page, y0:h.y0, y1:b.y1, w:h.w, src:'' };
  return { planches:e.planches.map((p, i)=> i === v.haut ? une : p).filter((_, i)=> i !== v.bas),
           coupes:e.coupes.filter(x => x.id !== idCoupe) };
}
function scEtatDeplace(e, id, d){
  const i = e.planches.findIndex(p => p.id === id), j = i + d;
  if(i < 0 || j < 0 || j >= e.planches.length) return e;
  const t = e.planches.slice(); t.splice(j, 0, t.splice(i, 1)[0]);
  return { planches:t, coupes:e.coupes };
}
function scEtatRetire(e, ids){
  return { planches:e.planches.filter(p => ids.indexOf(p.id) < 0), coupes:e.coupes };
}

/* ======================= 6. L'écran « Vérifier la découpe » =======================

   Il s'ouvre depuis « Mes mangas » (app-19) et les fiches, pour les comptes inscrits. Il
   est plein écran (classe `accueil`), et son état vit ICI, en mémoire : quitter
   puis revenir retrouve les corrections ; recharger l'app les perd, et l'écran
   le dit. Il sert aussi à corriger un chapitre déjà enregistré (`scan.stocke`).

   DEUX ZONES DE REPEINT, jamais un `render()` entier : reconstruire soixante
   vignettes à chaque appui les ferait clignoter et perdrait la position. La
   grille réemploie ses nœuds (`peindreGrilleScan`), le reste se réécrit. */
let scan = { phase:'choix' };
let scanJeton = 0;

const SC_CROIX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const SC_CISEAUX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.5 7.7 20 17M8.5 16.3 20 7"/></svg>';
const SC_FLECHE = '<svg viewBox="0 0 34 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 10h29M23 3l8 7-8 7"/></svg>';

function scPluriel(n, un, des){ return n + ' ' + (n > 1 ? des : un); }

function viewDecoupe(){
  if(!scansOuverts()) return viewSettings();
  const choix = scan.phase === 'choix';
  return '<div class="scnecran"><header><div class="hbar">'+
      '<button class="iconbtn" aria-label="Fermer" onclick="goBack()">'+SC_CROIX+'</button>'+
      '<div class="htitle">'+(choix || scan.phase === 'envoi' ? 'Ajouter un chapitre' : scan.stocke ? 'Corriger le chapitre' : 'Vérifier la découpe')+'</div>'+
    '</div></header>'+
    '<input type="file" id="scfic" accept="application/pdf,.pdf" style="display:none" onchange="scOuvrirFichier(this)">'+champMemePdf()+
    '<div id="scncorps">'+corpsScan()+'</div>'+
    '<div id="scngrille" class="scngrille">'+(scan.phase === 'pret' ? scan.etat.planches.map(vignetteScan).join('') : '')+'</div>'+
    '<div id="scnbas" class="scnbas">'+basScan()+'</div></div>';
}
function corpsScan(){
  if(scan.phase === 'envoi') return '<div class="wrap">'+cadreEnvoi()+'</div>';
  if(scan.phase === 'choix')
    return '<div class="wrap"><button class="scnchoix" onclick="scChoisir()"><b>Choisir un PDF</b>'+
        '<span>Un chapitre à la fois</span></button>'+
      (scan.err ? '<div class="banner" role="alert">'+esc(scan.err)+'</div>' : '')+
      '<p class="small muted">Les longues bandes sont découpées en planches, et tu vérifies le résultat. '+
      'Rien n\'est envoyé avant ta validation.</p></div>';
  if(scan.phase === 'lecture')
    return '<div class="wrap scnattente" role="status"><b id="scnav">'+esc(scan.avance || 'Lecture du PDF…')+'</b>'+
      '<span class="small muted">'+esc(scan.nom)+'</span></div>';
  const e = scan.etat, d = scDoutes(e), posees = scCoupesPosees(e).length, nettes = posees - d.length;
  const grille = '<div class="scntitre">'+(e.planches.length > 1 ? 'Les '+e.planches.length+' planches, dans l\'ordre' : scPluriel(e.planches.length, 'planche', 'planches'))+'</div>'+
    '<p class="scnsous">'+(scan.stocke ? 'Touche une planche pour la déplacer ou la retirer, ou deux voisines pour les recoller.' : 'Touche une planche pour la déplacer ou la retirer.')+'</p>';
  if(scan.stocke) return '<div class="scnnom"><div><b>'+esc(scan.titre)+'</b><span class="small muted">Chapitre '+esc(scNum(scan.numero))+'</span></div></div>'+grille;
  let h = '<div class="scnnom"><div><b>'+esc(scan.titre)+'</b><span class="small muted">'+esc(scan.nom)+'</span></div>'+
      '<button class="scnnum" onclick="scChangerNumero()">'+
        (scan.numero === null ? 'Quel chapitre ?' : 'Chapitre '+esc(String(scan.numero).replace('.', ',')))+'</button></div>'+
    '<div class="scnbilan"><div><b>'+scan.pages+'</b><span>'+(scan.pages > 1 ? 'pages' : 'page')+' dans le PDF</span></div>'+
      SC_FLECHE+'<div class="scnfin"><b>'+e.planches.length+'</b><span>'+(e.planches.length > 1 ? 'planches' : 'planche')+' à lire</span></div></div>';
  if(scan.refus.length)
    h += '<div class="scnmot scnrefus" role="alert"><b>Chapitre incomplet</b>'+
      scan.refus.map(r=> '<span>'+esc(r.texte)+'</span>').join('')+'</div>';
  if(scan.alertes.length)
    h += '<div class="scnmot"><b>À regarder dans ce PDF</b>'+
      scan.alertes.map(a=> '<span>'+esc(a.texte)+'</span>').join('')+'</div>';
  if(d.length){
    h += '<div class="scntitre">'+scPluriel(d.length, 'coupe à regarder', 'coupes à regarder')+'</div>'+
      (nettes ? '<p class="scnsous">'+(nettes > 1 ? 'Les '+nettes+' autres tombent net' : 'L\'autre tombe net')+' entre deux planches.</p>' : '')+
      '<div class="scnrail">'+d.map(c=>{
        const v = scVoisines(e, c);
        return '<div class="scncoupe" role="group" aria-label="Coupe entre les planches '+(v.haut+1)+' et '+(v.bas+1)+'">'+
          '<div class="scnmoitie scnhaut" style="background-image:url('+c.haut+')"></div>'+
          '<div class="scntrait">'+SC_CISEAUX+'<i></i></div>'+
          '<div class="scnmoitie" style="background-image:url('+c.bas+')"></div>'+
          '<div class="scnduo"><button class="btn ghost" onclick="scRecoller(\''+escJs(c.id)+'\')">Recoller</button>'+
          '<button class="btn" onclick="scBon(\''+escJs(c.id)+'\')">C\'est bon</button></div></div>';
      }).join('')+'</div>';
  }else if(posees)
    h += '<div class="scntitre">Toutes les coupes sont bonnes</div><p class="scnsous">'+
      (posees > 1 ? 'Les '+posees+' coupes tombent' : 'La coupe tombe')+' entre deux planches.</p>';
  return h + grille;
}
function vignetteScan(p, i){
  const sel = scan.sel.indexOf(p.id) >= 0;
  return '<button class="scnvig'+(sel ? ' on' : '')+'" data-pl="'+esc(p.id)+'" aria-pressed="'+sel+'" aria-label="Planche '+(i+1)+'" '+
    'onclick="scToucher(\''+escJs(p.id)+'\')">'+
    '<img alt="" class="'+(p.w > p.y1 - p.y0 || p.y1 - p.y0 > 2 * p.w ? 'large' : '')+'"'+(p.src ? ' src="'+esc(p.src)+'"' : '')+'><span>'+(i+1)+'</span></button>';
}
function basScan(){
  if(scan.phase !== 'pret') return '';
  const n = scan.sel.length, e = scan.etat;
  let h = '';
  if(n === 1){
    const i = e.planches.findIndex(p => p.id === scan.sel[0]);
    h = '<div class="scnactions"><button class="btn ghost" onclick="scDeplacer(-1)"'+(i <= 0 ? ' disabled' : '')+'>Plus tôt</button>'+
      '<button class="btn ghost" onclick="scDeplacer(1)"'+(i >= e.planches.length-1 ? ' disabled' : '')+'>Plus tard</button>'+
      '<button class="btn ghost" onclick="scAgrandir()">Agrandir</button>'+
      '<button class="btn ghost scnrouge" onclick="scRetirer()">Retirer</button></div>';
  }else if(n > 1)
    h = '<div class="scnactions"><button class="btn ghost" onclick="scLacher()">Tout lâcher</button>'+
      (scCollables() ? '<button class="btn ghost" onclick="scColler()">Recoller</button>' : '')+
      '<button class="btn ghost scnrouge" onclick="scRetirer()">Retirer '+n+' planches</button></div>';
  else if(scan.passe.length)
    h = '<div class="scnactions"><span>'+esc(scan.passe[scan.passe.length-1].mot)+'</span>'+
      '<button class="btn ghost" onclick="scAnnuler()">Annuler</button></div>';
  const bloque = scan.refus.length || !e.planches.length;
  if(scan.stocke) return h + '<div class="scnvalider"><button class="btn block" onclick="scCorriger()"'+(bloque || !scan.passe.length ? ' disabled' : '')+'>Enregistrer les corrections</button></div>';
  return h + '<div class="scnvalider"><button class="btn block" onclick="scValider()"'+(bloque ? ' disabled' : '')+'>'+
      (scan.refus.length ? 'Chapitre incomplet' : 'Valider la découpe')+'</button>'+
    '<div class="small muted">Rien n\'est envoyé avant ta validation · <button class="scnlien" onclick="scChoisir()">Autre fichier</button></div></div>';
}

/* Le repeint. `htmlDeLaVue` fabrique aussi l'écran pendant un geste : on ne
   touche au DOM que si c'est bien lui qui est affiché. */
function peindreScan(){
  const corps = document.getElementById('scncorps');
  if(view !== 'decoupe' || !corps) return;
  const rail = corps.querySelector('.scnrail'), x = rail ? rail.scrollLeft : 0;
  corps.innerHTML = corpsScan();
  const apres = corps.querySelector('.scnrail');
  if(apres) apres.scrollLeft = x;
  peindreGrilleScan();
  document.getElementById('scnbas').innerHTML = basScan();
}
function peindreGrilleScan(){
  const g = document.getElementById('scngrille');
  if(!g) return;
  const la = {};
  g.querySelectorAll('.scnvig').forEach(n=>{ la[n.dataset.pl] = n; });
  g.replaceChildren.apply(g, scan.phase !== 'pret' ? [] : scan.etat.planches.map((p, i)=>{
    let n = la[p.id];
    if(!n){ const t = document.createElement('div'); t.innerHTML = vignetteScan(p, i); return t.firstChild; }
    const sel = scan.sel.indexOf(p.id) >= 0;
    n.classList.toggle('on', sel); n.setAttribute('aria-pressed', sel);
    n.setAttribute('aria-label', 'Planche ' + (i+1)); n.querySelector('span').textContent = i + 1;
    const im = n.querySelector('img');
    if(p.src && im.getAttribute('src') !== p.src) im.src = p.src;
    return n;
  }));
}

function scChoisir(){ const f = document.getElementById('scfic'); if(f){ f.value = ''; f.click(); } }
/* Les adresses d'images vivent jusqu'à ce qu'on les rende : un chapitre en
   laisserait soixante derrière lui à chaque nouveau fichier. */
function scLiberer(){
  (scan.urls || []).forEach(u=> URL.revokeObjectURL(u));
}
function scOuvrirFichier(champ){ const f = champ.files && champ.files[0]; if(f) return scLireFichier(f); }
/* `lien` : le chapitre d'un lot (app-21) qui attend cette vérification. */
async function scLireFichier(f, lien){
  const j = ++scanJeton;
  scLiberer();
  /* Avant tout : un navigateur qui brouille les pixels fausserait déjà les coupes. */
  if(!scPixelsFideles()){ scan = { phase:'choix', err:SC_BRUIT }; if(view === 'decoupe') render(); return; }
  scan = { phase:'lecture', nom:f.name };
  peindreScan(); window.scrollTo(0, 0);
  try{
    const o = new Uint8Array(await f.arrayBuffer());
    const r = await scAnalyser(o, { vivant:()=> j === scanJeton, suivi:(n, t)=>{
      scan.avance = 'Page ' + n + ' sur ' + t;
      const el = document.getElementById('scnav'); if(el) el.textContent = scan.avance;
    } });
    if(!r || j !== scanJeton) return;
    scan = { phase:'pret', lot:lien, nom:f.name, titre:scTitre(f.name), numero:lien ? lien.n : scNumero(f.name), pages:r.pages.length,
      refus:r.refus, alertes:r.alertes, sources:r.pages, sel:[], passe:[],
      etat:{ planches:r.planches, coupes:r.coupes },
      urls:r.planches.map(p=> p.src).concat(r.coupes.map(c=> c.haut), r.coupes.map(c=> c.bas)).filter(Boolean) };
  }catch(e){
    if(j !== scanJeton) return;
    scan = { phase:'choix', err: e && e.code ? e.message : 'Ce PDF n\'a pas pu être lu.' };
    if(!e || !e.code) console.error('[scan]', e);
  }
  if(view === 'decoupe') render();
}

/* Le chapitre d'un lot est validé : l'écran est rendu, ses images aussi. */
function scFermerDecoupe(){ scanJeton++; scLiberer(); scan = { phase:'choix' }; }
function scChanger(etat, mot, sel){
  if(etat === scan.etat) return;
  /* Un geste fait pendant l'enregistrement paraîtrait sauvé sans l'être. */
  if(scan.occupe) return toast('Enregistrement en cours…');
  scan.passe = scan.passe.concat([{ etat:scan.etat, mot:mot }]).slice(-50);
  scan.etat = etat; scan.sel = sel || [];
  peindreScan();
}
function scAnnuler(){
  const p = scan.passe[scan.passe.length-1];
  if(!p || scan.occupe) return;
  scan.passe = scan.passe.slice(0, -1); scan.etat = p.etat; scan.sel = [];
  peindreScan();
}
function scToucher(id){
  scan.sel = scan.sel.indexOf(id) >= 0 ? scan.sel.filter(x => x !== id) : scan.sel.concat([id]);
  peindreGrilleScan(); document.getElementById('scnbas').innerHTML = basScan();
}
function scLacher(){ scan.sel = []; peindreGrilleScan(); document.getElementById('scnbas').innerHTML = basScan(); }
function scDeplacer(d){ scChanger(scEtatDeplace(scan.etat, scan.sel[0], d), 'Planche déplacée', scan.sel); }
function scRetirer(){
  const n = scan.sel.length;
  scChanger(scEtatRetire(scan.etat, scan.sel), n > 1 ? n + ' planches retirées' : 'Planche retirée');
}
function scBon(id){ scChanger(scEtatVue(scan.etat, id), 'Coupe gardée'); }
async function scRecoller(id){
  const j = scanJeton;
  scChanger(scEtatRecolle(scan.etat, id), 'Planches recollées');
  /* La planche recollée n'a pas encore de vignette : on la refait depuis la
     page d'origine, sans perte puisque rien n'avait été coupé pour de vrai. */
  for(const p of scan.etat.planches.filter(x => !x.src)){
    let src = '';
    try{ src = await scPlancheEnImage(p, SC_VIGNETTE); }catch(e){}
    if(j !== scanJeton){ if(src) URL.revokeObjectURL(src); return; }
    p.src = src; if(src) scan.urls.push(src);
  }
  if(view === 'decoupe') peindreGrilleScan();
}
async function scPlancheEnImage(p, larg){
  const img = await scImage(scBlobPage(scan.sources[p.page-1]));
  try{ return await scExtrait(img.im, p.w, p.y0, p.y1 - p.y0, larg); } finally { img.fermer(); }
}
/* En grand, dans la feuille modale : elle sait déjà se fermer par la flèche, le
   balayage et le bouton du téléphone. Une surface de plus aurait demandé sa
   garde, ici et dans `popstate`. */
async function scAgrandir(){
  const id = scan.sel[0], i = scan.etat.planches.findIndex(p => p.id === id), p = scan.etat.planches[i], j = scanJeton;
  if(!p) return;
  if(scan.stocke) return openSheet('<h3>Planche '+(i+1)+'</h3>'+p.srcs.map(u=> '<img class="scngrand scncolle" alt="Planche '+(i+1)+'" src="'+esc(u)+'">').join(''));
  let src = '';
  try{ src = await scPlancheEnImage(p, 1700); }catch(e){}
  if(j !== scanJeton || view !== 'decoupe' || scan.sel[0] !== id){ if(src) URL.revokeObjectURL(src); return; }
  if(!src) return toast('Cette planche n\'a pas pu être agrandie');
  scan.urls.push(src);
  openSheet('<h3>Planche '+(i+1)+'</h3><img class="scngrand" alt="Planche '+(i+1)+'" src="'+src+'">');
}
/* Ce que le serveur accepte, dit AVANT de compresser. */
const SC_NUMERO = /^\d{1,5}(\.\d{1,2})?$/;
function scChangerNumero(){
  openSheet('<h3>Numéro du chapitre</h3><input type="text" id="scnumero" class="scnchamp" inputmode="decimal" autocomplete="off" '+
    'aria-label="Numéro du chapitre" value="'+(scan.numero === null ? '' : esc(String(scan.numero).replace('.', ',')))+'">'+
    '<button class="btn block" onclick="scPoserNumero()">Enregistrer</button>');
}
function scPoserNumero(){
  const v = document.getElementById('scnumero').value.trim().replace(',', '.');
  if(!SC_NUMERO.test(v)) return toast('Un numéro, par exemple 12 ou 10,5');
  scan.numero = parseFloat(v); closeSheet(); peindreScan();
}
async function scValider(){
  if(scan.phase !== 'pret' || scan.refus.length || !scan.etat.planches.length) return;
  if(scan.numero === null || !SC_NUMERO.test(String(scan.numero))) return scChangerNumero();
  if(scan.etat.planches.length > 500) return toast('500 planches au plus par chapitre : retires-en, ou coupe le PDF en deux');
  const d = scDoutes(scan.etat).length;
  if(d && !await confirmerDansFeuille(scPluriel(d, 'coupe', 'coupes') + ' à regarder',
      'Tu peux valider quand même, ou les regarder d\'abord.', 'Valider quand même', 'Les regarder')) return;
  if(scan.lot) return loValide(scan);
  scChoisirSerie();
}
