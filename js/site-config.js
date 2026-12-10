// 本地版：UR 蛋白结构卡图从本地 assets/protein-cards 读取（原站从 ani-img*.linxy.dev 读取）。
// 由 deploy 脚本生成的原始内容是：
// window.ANIME_SITE={artManifest:'data/art-manifest.json',artBase:id=>`https://ani-img${id%3}.linxy.dev/${id}.webp`};
window.ANIME_SITE={artManifest:'data/art-manifest.json',artBase:id=>new URL(`assets/protein-cards/${id}.webp`,document.baseURI).href};
