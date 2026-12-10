/* Loads the anime card pool before the game script runs; the game reads it from window.ANIME. */
(()=>{
  const root=document.documentElement;
  root.classList.add('anime-loading');
  const note=document.createElement('div');
  note.className='anime-boot';note.setAttribute('role','status');note.textContent='卡池加载中…';
  document.body.appendChild(note);
  // Every data URL is page-relative, so the same build boots at / locally and /Protein/ on Pages.
  const url=path=>new URL(path,document.baseURI).href;
  const json=path=>fetch(url(path)).then(r=>{if(!r.ok)throw new Error(path+' '+r.status);return r.json();});
  // the card art is optional (kept out of git): without its manifest every card shows its placeholder
  const manifest=json(window.ANIME_SITE?.artManifest||'assets/cards/manifest.json').catch(()=>[]);
  const variants=json('data/structures/variant-map.json').catch(()=>({}));
  Promise.all([json('data/cards.json'),json('data/sr.json'),json('data/packs.json'),manifest,variants]).then(([cards,sr,packs,art,variantMap])=>{
    window.ANIME=AnimePool.createPool({cards,sr,packs});
    // The generated structure map covers every card (quietly replace the stale legacy poster
    // manifest, which listed files no longer shipped and left some UR cards with effects only).
    AnimeFace.setArt([]);
    AnimeFace.setVariants(variantMap);
    const script=document.createElement('script');
    script.src=url('js/game.js?v=20261210-10');
    script.onload=()=>{note.remove();root.classList.remove('anime-loading');};
    script.onerror=()=>{note.textContent='卡池加载失败，请刷新重试';};
    document.body.appendChild(script);
  }).catch(error=>{
    console.error(error);
    note.textContent='卡池加载失败，请刷新重试';
  });
})();
