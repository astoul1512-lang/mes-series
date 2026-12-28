/* ---------------------------------------------------------------------------
   SPEC-13 lot A — LA FABRIQUE DE PDF DE TEST.

   Aucun scan dans le dépôt, il est publié en ligne : toutes les planches des
   tests sont DESSINÉES ici, dans la page, au moment du test. Chacune porte son
   rang en gros (pour l'œil) et en six carrés noirs ou blancs (pour la machine) :
   l'ordre se vérifie donc sur les PIXELS obtenus, pas sur les bornes que la
   découpe déclare elle-même.

   `installerFabrique` est envoyée telle quelle au navigateur.
--------------------------------------------------------------------------- */
function installerFabrique(){
  /* Une image : des planches empilées. `liens` dit ce qui traverse chaque
     couture : 'encre' (une barre noire), 'gris' (un ciel gris continu). */
  window.fImage = async (rangs, w, h, o)=>{
    o = o || {};
    const c = document.createElement('canvas'); c.width = w; c.height = h * rangs.length;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    rangs.forEach((n, i)=>{
      const y = i * h, m = Math.round(w * .06);
      x.strokeStyle = '#111'; x.lineWidth = 3;
      x.fillStyle = 'hsl(' + (n * 47 % 360) + ' 25% 78%)';
      x.fillRect(m, y + h*.12, w - 2*m, h*.38); x.strokeRect(m, y + h*.12, w - 2*m, h*.38);
      x.strokeRect(m, y + h*.54, (w - 3*m)/2, h*.38); x.strokeRect(w/2 + m/2, y + h*.54, (w - 3*m)/2, h*.38);
      x.fillStyle = '#111'; x.font = '800 ' + Math.round(w*.26) + 'px sans-serif'; x.textAlign = 'center';
      x.fillText(n, w/2, y + h*.41);
      const k = Math.round(w * .04);
      for(let b = 0; b < 6; b++){ x.fillStyle = n >> b & 1 ? '#000' : '#fff'; x.fillRect(m + b*k*1.5, y + h*.03, k, k); }
    });
    Object.keys(o.liens || {}).forEach(i=>{
      const y = (+i + 1) * h;
      if(o.liens[i] === 'encre'){ x.fillStyle = '#000'; x.fillRect(w*.3, y - h*.1, w*.17, h*.13); }
      if(o.liens[i] === 'gris'){ x.fillStyle = '#b9b9b9'; x.fillRect(0, y - h*.07, w, h*.09); }
    });
    const b = await new Promise(r=> c.toBlob(r, 'image/jpeg', .9));
    return { w:c.width, h:c.height, o:new Uint8Array(await b.arrayBuffer()) };
  };
  /* Une bande dessinée SANS aucune gouttière régulière : un webtoon. */
  window.fContinu = async (w, h)=>{
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#888'); g.addColorStop(1, '#444'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#111'; x.lineWidth = 9; x.beginPath();
    for(let y = 0; y < h; y += 7) x.lineTo(w/2 + Math.sin(y/90) * w*.4, y);
    x.stroke();
    const b = await new Promise(r=> c.toBlob(r, 'image/jpeg', .9));
    return { w:w, h:h, o:new Uint8Array(await b.arrayBuffer()) };
  };
  const oct = s=> Uint8Array.from(s, c=> c.charCodeAt(0) & 255);
  const coller = l=>{
    const t = new Uint8Array(l.reduce((s, a)=> s + a.length, 0)); let p = 0;
    l.forEach(a=>{ t.set(a, p); p += a.length; }); return t;
  };
  const gonfler = async o=> new Uint8Array(await new Response(new Blob([o]).stream()
    .pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

  /* Le PDF. `pages` : des images, ou { images:[…], texte, contenu, dico }.
     `o.desordre` écrit les objets à l'envers dans le fichier ; `o.moderne` les
     range dans un flux d'objets, avec une table en flux ; `o.abime` fausse la
     table ; `o.protege` annonce un chiffrement ; `o.annonce` ment sur le compte. */
  window.fPdf = async (pages, o)=>{
    o = o || {};
    const obj = {}; let n = 3; const refs = [];
    const flux = (dico, d)=> [oct('<<' + dico + '/Length ' + d.length + '>>\nstream\n'), d, oct('\nendstream')];
    for(const p0 of pages){
      const p = p0.images ? p0 : { images:[p0] };
      const pg = n++, ct = n++, ims = p.images.map(()=> n++);
      const W = p.images[0] ? p.images[0].w : 600, H = p.images[0] ? p.images[0].h : 800;
      const dessin = p.contenu !== undefined ? p.contenu
        : p.images.map((im, i)=> 'q ' + W + ' 0 0 ' + (H / p.images.length) + ' 0 ' + (H / p.images.length * i) + ' cm /I' + i + ' Do Q').join('\n') +
          (p.texte ? '\nBT /F1 24 Tf 50 50 Td (' + p.texte + ') Tj ET' : '');
      obj[pg] = [oct('<</Type/Page/Parent 2 0 R/MediaBox[0 0 ' + W + ' ' + H + ']/Contents ' + ct + ' 0 R/Resources<</XObject<<' +
        ims.map((r, i)=> '/I' + i + ' ' + r + ' 0 R').join('') + '>>/Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>>>')];
      obj[ct] = flux('/Filter/FlateDecode', await gonfler(oct(dessin)));
      p.images.forEach((im, i)=>{ obj[ims[i]] = flux('/Type/XObject/Subtype/Image/Width ' + im.w + '/Height ' + im.h +
        '/ColorSpace/DeviceRGB/BitsPerComponent 8' + (p.filtre || '/Filter/DCTDecode'), im.o); });
      refs.push(pg);
    }
    obj[1] = [oct('<</Type/Catalog/Pages 2 0 R>>')];
    obj[2] = [oct('<</Type/Pages/Kids[' + refs.map(r=> r + ' 0 R').join(' ') + ']/Count ' + (o.annonce || refs.length) + '>>')];
    const morceaux = [oct('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n')], pos = {}; let p = morceaux[0].length;
    const ecrire = a=>{ morceaux.push(a); p += a.length; };
    const range = {};
    let ids = Object.keys(obj).map(Number);
    if(o.moderne){
      const petits = ids.filter(i=> obj[i].length === 1); let tete = '', corps = '';
      petits.forEach((i, k)=>{ tete += i + ' ' + corps.length + ' '; corps += String.fromCharCode.apply(0, obj[i][0]) + ' '; range[i] = k; });
      ids = ids.filter(i=> obj[i].length > 1);
      const os = n++; petits.forEach(i=>{ range[i] = [os, range[i]]; });
      obj[os] = flux('/Type/ObjStm/N ' + petits.length + '/First ' + tete.length + '/Filter/FlateDecode', await gonfler(oct(tete + corps)));
      ids.push(os);
    }
    if(o.desordre) ids.reverse();
    ids.forEach(i=>{ pos[i] = p; ecrire(oct(i + ' 0 obj\n')); obj[i].forEach(ecrire); ecrire(oct('\nendobj\n')); });
    const xr = p + (o.abime ? 777 : 0);
    if(o.moderne){
      const moi = n++; pos[moi] = p;
      const t = [];
      for(let i = 0; i < n; i++){
        const r = range[i];
        const l = r ? [2, 0, 0, r[0] >> 8, r[0] & 255, r[1]] : pos[i] ? [1, pos[i] >>> 24, pos[i] >> 16 & 255, pos[i] >> 8 & 255, pos[i] & 255, 0] : [0,0,0,0,0,0];
        t.push(...l);
      }
      ecrire(oct(moi + ' 0 obj\n'));
      flux('/Type/XRef/Size ' + n + '/W[1 4 1]/Root 1 0 R/Filter/FlateDecode', await gonfler(Uint8Array.from(t))).forEach(ecrire);
      ecrire(oct('\nendobj\n'));
    }else{
      let s = 'xref\n0 ' + n + '\n0000000000 65535 f \n';
      for(let i = 1; i < n; i++) s += String((pos[i] || 0) + (o.abime ? 13 : 0)).padStart(10, '0') + ' 00000 n \n';
      ecrire(oct(s + 'trailer\n<</Size ' + n + '/Root 1 0 R' + (o.protege ? '/Encrypt<</Filter/Standard/V 1/R 2>>' : '') + '>>\n'));
    }
    ecrire(oct('startxref\n' + xr + '\n%%EOF'));
    return coller(morceaux);
  };
  /* Le rang lu sur l'image OBTENUE pour chaque planche. */
  window.fRangs = async (r)=>{
    const l = [];
    for(const p of r.planches){
      const im = await scImage(scBlobPage(r.pages[p.page-1])), h = p.y1 - p.y0;
      const c = document.createElement('canvas'); c.width = p.w; c.height = h;
      const x = c.getContext('2d'); x.drawImage(im.im, 0, p.y0, p.w, h, 0, 0, p.w, h); im.fermer();
      const m = Math.round(p.w*.06), k = Math.round(p.w*.04); let v = 0;
      for(let b = 0; b < 6; b++) if(x.getImageData(m + b*k*1.5 + k/2, h*.03 + k/2, 1, 1).data[0] < 128) v |= 1 << b;
      l.push(v);
    }
    return l;
  };
  window.fSuite = (a, b)=> Array.from({ length:b - a + 1 }, (_, i)=> a + i);
  /* Ce que le test compare : rien que des valeurs simples. */
  window.fPasse = async (pages, o)=>{
    let r;
    try{ r = await scAnalyser(await fPdf(pages, o), { sansImages:true }); }
    catch(e){ return { erreur:e.code || String(e) }; }
    return { H:r.H, n:r.planches.length, rangs:await fRangs(r), bandes:r.bandes, doubles:r.doubles, continu:r.continu,
      refus:r.refus.map(x=> x.page + ':' + x.code), alertes:r.alertes.map(x=> x.page + ':' + x.code),
      regarder:r.coupes.filter(c=> !c.vue).map(c=> c.page + '@' + c.y + ':' + c.raisons.join('+')),
      coupes:r.coupes.map(c=> c.y), bornes:r.planches.map(p=> p.y1 - p.y0) };
  };
}
module.exports = { installerFabrique };
