/* L'ouvrier qui compresse les planches (SPEC-13 lot B, 28/12/2026).
   À part, pour que l'écran reste vivant pendant qu'il travaille. L'encodeur est
   chargé UNE fois, à la première planche.

   WebP 40, EFFORT 2 : choisi par Adrien sur 36 planches de trois mangas. L'effort
   4 pèse 2,7 % de moins et prend deux fois plus de temps, sans différence à
   l'œil. Changer un de ces deux nombres empêche de terminer un envoi coupé
   avant le changement : les tailles ne correspondraient plus. */
import fabriquer from './webp_enc_simd.js';

const REGLAGES = { quality:40, method:2, target_size:0, target_PSNR:0, sns_strength:50, filter_strength:60,
  filter_sharpness:0, filter_type:1, partitions:0, segments:4, pass:1, show_compressed:0, preprocessing:0,
  autofilter:0, partition_limit:0, alpha_compression:1, alpha_filtering:1, alpha_quality:100, lossless:0, exact:0,
  image_hint:0, emulate_jpeg_size:0, thread_level:0, low_memory:0, near_lossless:100, use_delta_palette:0, use_sharp_yuv:0 };
let encodeur = null;

/* Une planche grise enregistrée en couleur garde un voile de teinte invisible,
   qui se paie en octets. Au plus un pixel sur mille peut s'écarter du gris. */
function griser(px){
  let teintes = 0;
  for(let i = 0; i < px.length; i += 4){
    const r = px[i], v = px[i+1], b = px[i+2];
    if(Math.max(r, v, b) - Math.min(r, v, b) > 16) teintes++;
  }
  if(teintes * 4000 > px.length) return;
  for(let i = 0; i < px.length; i += 4)
    px[i] = px[i+1] = px[i+2] = (px[i]*299 + px[i+1]*587 + px[i+2]*114 + 500) / 1000;
}

self.onmessage = async ({ data })=>{
  try{
    encodeur = encodeur || await fabriquer({ noInitialRun:true });
    const px = new Uint8ClampedArray(data.px);
    griser(px);
    const r = encodeur.encode(px, data.w, data.h, REGLAGES);
    if(!r || !r.length) throw new Error('encodage');
    const o = new Uint8Array(r); // une copie : `r` vit dans la mémoire de l'encodeur
    self.postMessage({ o:o }, [o.buffer]);
  }catch(e){ self.postMessage({ err:String(e && e.message || e).slice(0, 200) }); }
};
