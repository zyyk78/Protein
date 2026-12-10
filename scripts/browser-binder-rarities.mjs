#!/usr/bin/env node
/*
 * Real-browser visual regression for the five binder card materials.
 *
 * Usage: node scripts/browser-binder-rarities.mjs [base-url]
 *
 * The test starts with a fresh profile, collects one representative owned card at each
 * rarity, opens 图鉴 and writes a screenshot to test-artifacts/binder-rarities.png.
 */

import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const CHROME=process.env.CHROME_BIN||'/usr/bin/google-chrome';
const PORT=Number(process.env.BINDER_CHROME_PORT||9334);
const PROFILE=path.join(ROOT,'.render',`binder-rarities-${process.pid}`);
const ART=path.join(ROOT,'test-artifacts');
const BASE=process.argv[2]||'http://127.0.0.1:8787/';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const assert=(ok,message)=>{if(!ok)throw new Error(message);};

async function json(url,options){
  const response=await fetch(url,options);
  if(!response.ok)throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

async function launch(){
  await fs.mkdir(path.dirname(PROFILE),{recursive:true});
  const child=spawn(CHROME,[
    '--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars',
    `--remote-debugging-port=${PORT}`,`--user-data-dir=${PROFILE}`,
    '--window-size=1440,1200','about:blank',
  ],{stdio:['ignore','ignore','ignore']});
  for(let i=0;i<80;i++){
    try{return {child,ws:(await json(`http://127.0.0.1:${PORT}/json/version`)).webSocketDebuggerUrl};}
    catch{
      if(child.exitCode!==null)throw new Error(`Chrome exited with ${child.exitCode}`);
      await wait(100);
    }
  }
  throw new Error('Chrome DevTools endpoint did not start');
}

class CDP{
  constructor(url){this.url=url;this.seq=0;this.pending=new Map();}
  async connect(){
    this.socket=new WebSocket(this.url);
    await new Promise((resolve,reject)=>{
      this.socket.addEventListener('open',resolve,{once:true});
      this.socket.addEventListener('error',reject,{once:true});
    });
    this.socket.addEventListener('message',event=>{
      const message=JSON.parse(event.data);
      if(!message.id)return;
      const item=this.pending.get(message.id);
      if(!item)return;
      this.pending.delete(message.id);
      message.error?item.reject(new Error(message.error.message)):item.resolve(message.result);
    });
  }
  send(method,params={},sessionId){
    const id=++this.seq;
    return new Promise((resolve,reject)=>{
      this.pending.set(id,{resolve,reject});
      this.socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));
    });
  }
  close(){this.socket.close();}
}

async function main(){
  await fs.mkdir(ART,{recursive:true});
  const {child,ws}=await launch();
  const cdp=new CDP(ws);
  try{
    await cdp.connect();
    const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await cdp.send('Target.attachToTarget',{targetId,flatten:true});
    const send=(method,params={})=>cdp.send(method,params,sessionId);
    const evaluate=async expression=>{
      const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(result.exceptionDetails){
        const details=result.exceptionDetails.exception?.description||result.exceptionDetails.text||'page exception';
        throw new Error(details);
      }
      return result.result.value;
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Network.enable');
    // Inject the representative collection before game.js runs; the key list is the only
    // thing that needs to survive this bootstrap.
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      (()=>{
        // Put the two cards from the reported double-stripe screenshot first so the
        // captured artifact always exercises the exact regression.
        const selected=['2744','1241','4200','1763','1926','755','2699'];
        localStorage.setItem('anime-archive-1',JSON.stringify({
          pool:'eco-kegg-v1',keys:selected,favorites:[],draws:1,packs:{'base:1':10},
          currentPack:'base:1',baseLimited:true,sound:false,guideSeen:true,chests:0,
          stardust:500,dupes:{},level:{lv:1,charge:0,carry:0,tints:[]},trophy:null,
          pending:null,market:null,gifted:[],bought:[],shopPicks:[],pastLives:{},
          nameOverrides:{},freeUsed:[],giftDay:null,parked:{},tenMode:'quick',newsSeen:''
        }));
      })();
    `});
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1200,deviceScaleFactor:1,mobile:false});
    await send('Page.navigate',{url:BASE});
    for(let i=0;i<120;i++){
      if(await evaluate(`Boolean(window.ANIME&&document.getElementById('binderButton')&&document.body.dataset.screen)`).catch(()=>false))break;
      await wait(100);
      if(i===119)throw new Error('page did not finish booting');
    }

    const picked=await evaluate(`(()=>{
      // IDs are strings in a save. Use one representative per tier and bypass favourites.
      const selected=['2744','1241','4200','1763','1926','755','2699'];
      const cards=selected.map(id=>ANIME.card(Number(id)));
      if(cards.some(card=>!card))throw new Error('representative cards changed');
      if(cards[0].name!=='umpG'||cards[0].tier!==2||cards[1].name!=='adhE'||cards[1].tier!==2){
        throw new Error('reported SR cards changed');
      }
      if(cards.slice(2).some((card,i)=>card.tier!==[0,1,2,3,4][i])){
        throw new Error('representative card tiers changed');
      }
      const save={
        pool:ANIME.poolTag,
        keys:selected,
        favorites:[],
        draws:1,
        packs:{'base:1':10},
        currentPack:'base:1',
        baseLimited:true,
        sound:false,
        guideSeen:true,
        chests:0,
        stardust:500,
        dupes:{},
        level:{lv:1,charge:0,carry:0,tints:[]},
        trophy:null,
        pending:null,
        market:null,
        gifted:[],
        bought:[],
        shopPicks:[],
        pastLives:{},
        nameOverrides:{},
        freeUsed:[],
        giftDay:null,
        parked:{},
        tenMode:'quick',
        newsSeen:''
      };
      localStorage.setItem('anime-archive-1',JSON.stringify(save));
      return selected.map(id=>{const card=ANIME.card(Number(id));return {id:card.id,name:card.name,tier:card.tier};});
    })()`);

    await send('Page.reload',{ignoreCache:true});
    for(let i=0;i<120;i++){
      if(await evaluate(`Boolean(window.ANIME&&document.getElementById('binderButton')&&document.body.dataset.screen)`).catch(()=>false))break;
      await wait(100);
      if(i===119)throw new Error('page did not finish booting after save injection');
    }
    await evaluate(`document.getElementById('binderButton').click()`);
    // The binder page starts on 全部; switch to it when 按通路 is remembered from an earlier run.
    await evaluate(`document.getElementById('allTab')?.click()`);
    for(let i=0;i<80;i++){
      if(await evaluate(`document.body.dataset.screen==='binder'&&document.querySelectorAll('#binderList .binder-card').length===7`))break;
      await wait(100);
      if(i===79){
        const state=await evaluate(`({
          screen:document.body.dataset.screen,
          cards:document.querySelectorAll('#binderList .binder-card').length,
          count:document.getElementById('binderCount')?.textContent,
          keys:JSON.parse(localStorage.getItem('anime-archive-1')||'{}').keys,
          html:document.getElementById('binderList')?.innerHTML.slice(0,300)
        })`);
        throw new Error(`binder did not show the representative cards: ${JSON.stringify(state)}`);
      }
    }
    for(let i=0;i<80;i++){
      if(await evaluate(`[...document.querySelectorAll('#binderList .binder-card')].every(card=>{
        const img=card.querySelector('img.card-art'),artBox=card.querySelector('.thumb');
        return img?.naturalWidth&&artBox?.classList.contains('art-ready');
      })`))break;
      await wait(100);
      if(i===79)throw new Error('binder artwork did not reach art-ready');
    }
    // Capture the comparison after the tile entrance has settled and before opening any detail.
    await wait(1400);
    const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'binder-rarities.png'),Buffer.from(shot.data,'base64'));
    const result=await evaluate(`(()=>{
      const cards=[...document.querySelectorAll('#binderList .binder-card')];
      const art=card=>{
        const img=card.querySelector('img.card-art');
        const thumb=card.querySelector('.thumb');
        const placeholder=card.querySelector('.card-placeholder');
        const before=getComputedStyle(thumb,'::before'),after=getComputedStyle(thumb,'::after');
        return {
          grade:card.dataset.grade||'',
          name:card.querySelector('.binder-meta strong')?.textContent||'',
          src:img?.getAttribute('src')||'',
          loaded:Boolean(img?.naturalWidth),
          width:img?.naturalWidth||0,
          height:img?.naturalHeight||0,
          thumbWidth:thumb?.clientWidth||0,
          thumbHeight:thumb?.clientHeight||0,
          thumbRatio:thumb?.clientWidth?thumb.clientHeight/thumb.clientWidth:0,
          thumbBackground:thumb?getComputedStyle(thumb).backgroundImage:null,
          cardTexture:getComputedStyle(card,'::before').backgroundImage,
          cardTextureZ:getComputedStyle(card,'::before').zIndex,
          openZ:getComputedStyle(card.querySelector('.binder-open')).zIndex,
          artTall:Boolean(thumb?.classList.contains('art-tall')),
          imageFit:img?getComputedStyle(img).objectFit:'',
          imagePosition:img?getComputedStyle(img).objectPosition:'',
          imageBlend:img?getComputedStyle(img).mixBlendMode:'',
          imageZ:img?getComputedStyle(img).zIndex:'',
          artReady:Boolean(thumb?.classList.contains('art-ready')),
          placeholderDisplay:placeholder?getComputedStyle(placeholder).display:null,
          fieldDecorationZ:before.zIndex,
          fieldDecoration:before.backgroundImage,
          urRingZ:after.zIndex,
          urRingAnimation:after.animationName,
          patternCount:card.querySelectorAll('.binder-pattern').length,
          effectCount:card.querySelectorAll('.ur-card-art,.ur-art-fx,.twinkles,.ur-motes,.foil-skin,.tc-holo,.tc-glow').length,
          beforeContent:before.content,
          afterDisplay:after.display,
          afterContent:after.content,
          afterZ:after.zIndex
        };
      };
      return {
        cards:cards.map(art),
        binder:document.body.dataset.screen==='binder',
        scrollWidth:document.documentElement.scrollWidth,
        clientWidth:document.documentElement.clientWidth
      };
    })()`);
    assert(result.binder&&result.cards.length===7,`binder did not show all regression cards: ${JSON.stringify(result)}`);
    assert(result.scrollWidth<=result.clientWidth,`binder overflows horizontally: ${JSON.stringify(result)}`);
    for(const [name,src] of [['umpG','/structures/thumbs/AF-P0A840-F1.webp'],['adhE','/structures/thumbs/AF-P0A9Q7-F1.webp']]){
      const card=result.cards.find(item=>item.name===name);
      assert(card?.grade==='SR'&&card.src.includes(src),`reported SR card ${name} is missing: ${JSON.stringify(result.cards)}`);
    }
    for(const card of result.cards){
      assert(card.src.includes('/structures/thumbs/'),`${card.grade} ${card.name} did not use a lightweight structure: ${card.src}`);
      assert(card.loaded&&card.width===480&&card.height===640,`${card.grade} ${card.name} thumbnail did not load: ${JSON.stringify(card)}`);
      assert(card.thumbWidth>0&&Math.abs(card.thumbRatio-.75)<.02,
        `${card.grade} ${card.name} preview frame is not landscape 4:3: ${JSON.stringify(card)}`);
      assert(!card.artTall,`${card.grade} ${card.name} preview is incorrectly scaled by art-tall: ${JSON.stringify(card)}`);
      assert(card.imageFit==='contain',`${card.grade} ${card.name} preview structure must be contained: ${JSON.stringify(card)}`);
      assert(card.imagePosition==='50% 50%',
        `${card.grade} ${card.name} preview structure is not centred: ${JSON.stringify(card)}`);
      assert(card.imageBlend==='normal',
        `${card.grade} ${card.name} preview structure has a tint/blend layer: ${JSON.stringify(card)}`);
      assert(card.imageZ==='5',`${card.grade} structure is not the foremost layer: ${card.imageZ}`);
      assert(card.artReady,`${card.grade} ${card.name} artwork never became ready: ${JSON.stringify(card)}`);
      assert(card.placeholderDisplay==='none',
        `${card.grade} ${card.name} loading canvas still covers the card material: ${JSON.stringify(card)}`);
      assert(card.patternCount===0,`${card.grade} ${card.name} still has an old stripe layer: ${JSON.stringify(card)}`);
      assert(card.effectCount===0,`${card.grade} ${card.name} still has an effect layer: ${JSON.stringify(card)}`);
      assert(card.fieldDecorationZ==='1'&&Number(card.imageZ)>Number(card.fieldDecorationZ),
        `${card.grade} ${card.name} field decoration is not below the protein: ${JSON.stringify(card)}`);
      assert(/radial-gradient/.test(card.fieldDecoration||'')&&/repeating-linear-gradient/.test(card.fieldDecoration||''),
        `${card.grade} ${card.name} lost the original stripe/star field texture: ${JSON.stringify(card)}`);
      assert(/repeating-linear-gradient/.test(card.cardTexture||''),
        `${card.grade} ${card.name} lost the printed-paper texture: ${JSON.stringify(card)}`);
      assert(card.cardTextureZ==='0',`${card.grade} ${card.name} texture is not on the background layer: ${JSON.stringify(card)}`);
      assert(card.openZ==='1',`${card.grade} ${card.name} content is not above its texture: ${JSON.stringify(card)}`);
    }
    for(const card of result.cards){
      if(card.grade==='UR'){
        assert(card.afterContent==='""'&&card.afterZ==='2'&&Number(card.imageZ)>Number(card.afterZ)&&card.urRingAnimation==='ur-ring-glow',
          `UR orbit ring is missing or above the protein: ${JSON.stringify(card)}`);
      }else{
        assert(card.afterDisplay==='none',
          `${card.grade} ${card.name} has an unexpected orbit ring: ${JSON.stringify(card)}`);
      }
    }
    const byTier=Object.fromEntries(result.cards.map(card=>[card.grade,card]));
    assert(/75,\s*130,\s*220|42,\s*86,\s*168|23,\s*52,\s*111/.test(byTier.R.thumbBackground),
      `R card is not using the original blue field: ${JSON.stringify(byTier.R)}`);
    assert(/247,\s*215,\s*122|211,\s*156,\s*45|149,\s*101,\s*18/.test(byTier.SSR.thumbBackground),
      `SSR card is not using the warm gold field: ${JSON.stringify(byTier.SSR)}`);
    assert(!/repeating-linear-gradient/.test(byTier.SSR.thumbBackground),
      `SSR card field still contains a stripe pattern: ${JSON.stringify(byTier.SSR)}`);
    assert(byTier.UR.imageZ==='5',`UR protein is not foremost: ${JSON.stringify(byTier.UR)}`);

    // Opening a binder card must not add back a UR-only wrapper or atmosphere layer. Every tier
    // keeps the same contained structure over its own rarity field.
    await evaluate(`document.querySelector('#binderList .binder-card[data-grade="UR"] .binder-open').click()`);
    for(let i=0;i<100;i++){
      const ready=await evaluate(`(()=>{
        const portrait=document.querySelector('#personCard .portrait');
        const img=portrait?.querySelector('img.card-art');
        return document.body.dataset.screen==='result'&&
          portrait?.classList.contains('art-ready')&&
          img?.dataset.fullReady==='true'&&img.complete&&
          img.naturalWidth===960&&img.naturalHeight===1280;
      })()`);
      if(ready)break;
      await wait(100);
      if(i===99)throw new Error('UR binder detail full artwork did not finish decoding');
    }
    // Let the detail entrance animation finish and force two compositor frames before capture.
    await wait(900);
    await evaluate(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
    const detail=await evaluate(`(()=>{
      const portrait=document.querySelector('#personCard .portrait');
      const img=portrait?.querySelector('img.card-art');
      const canvas=portrait?.querySelector('.card-placeholder');
      return {
        grade:document.querySelector('.name-grade')?.textContent||'',
        fit:img?getComputedStyle(img).objectFit:'',
        position:img?getComputedStyle(img).objectPosition:'',
        blend:img?getComputedStyle(img).mixBlendMode:'',
        imageZ:img?getComputedStyle(img).zIndex:'',
        field:portrait?getComputedStyle(portrait).backgroundImage:'',
        cardWidth:document.querySelector('#personCard')?.getBoundingClientRect().width||0,
        portraitRatio:portrait?.clientWidth?portrait.clientHeight/portrait.clientWidth:0,
        texture:document.querySelector('#personCard .card-inner')?getComputedStyle(document.querySelector('#personCard .card-inner'),'::before').backgroundImage:'',
        ready:Boolean(portrait?.classList.contains('art-ready')),
        fullReady:img?.dataset.fullReady||'',
        src:img?.getAttribute('src')||'',
        width:img?.naturalWidth||0,
        height:img?.naturalHeight||0,
        opacity:img?getComputedStyle(img).opacity:'',
        visibility:img?getComputedStyle(img).visibility:'',
        display:img?getComputedStyle(img).display:'',
        rect:img?(()=>{const r=img.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};})():null,
        canvasDisplay:canvas?getComputedStyle(canvas).display:'',
        fieldDecorationZ:(()=>{const box=portrait,name=box?getComputedStyle(box,'::before'):null;return name?.zIndex||'';})(),
        fieldDecoration:(()=>{const box=portrait,name=box?getComputedStyle(box,'::before'):null;return name?.backgroundImage||'';})(),
        urRingZ:(()=>{const box=portrait,name=box?getComputedStyle(box,'::after'):null;return name?.zIndex||'';})(),
        urRingAnimation:(()=>{const box=portrait,name=box?getComputedStyle(box,'::after'):null;return name?.animationName||'';})(),
        effectCount:portrait?.querySelectorAll('.ur-card-art,.ur-art-fx,.twinkles,.ur-motes,.foil-skin,.binder-pattern,.tc-holo,.tc-glow').length||0,
        frameEffects:document.querySelectorAll('#personCard .twinkles,#personCard .ur-motes,#personCard .foil-skin').length
      };
    })()`);
    assert(detail.grade==='UR'&&detail.ready&&detail.fullReady==='true',
      `UR detail full artwork did not become ready: ${JSON.stringify(detail)}`);
    assert(detail.width===960&&detail.height===1280,
      `UR detail did not upgrade to the full-size structure: ${JSON.stringify(detail)}`);
    assert(detail.opacity!=='0'&&detail.visibility!=='hidden'&&detail.display!=='none'&&detail.rect?.width>0&&detail.rect?.height>0,
      `UR detail structure is not visibly rendered: ${JSON.stringify(detail)}`);
    assert(detail.fit==='contain'&&detail.position==='50% 50%',
      `UR detail structure is not contained and centred: ${JSON.stringify(detail)}`);
    assert(detail.blend==='normal'&&detail.imageZ==='5',
      `UR detail structure is not foremost: ${JSON.stringify(detail)}`);
    assert(detail.canvasDisplay==='none',`UR detail loading canvas still covers the structure: ${JSON.stringify(detail)}`);
    assert(detail.effectCount===0&&detail.frameEffects===0,
      `UR detail still has an old DOM decorative layer: ${JSON.stringify(detail)}`);
    assert(detail.fieldDecorationZ==='1'&&detail.urRingZ==='2'&&Number(detail.imageZ)>Number(detail.urRingZ),
      `UR field decorations are not below the protein: ${JSON.stringify(detail)}`);
    assert(/radial-gradient/.test(detail.fieldDecoration||'')&&/repeating-linear-gradient/.test(detail.fieldDecoration||''),
      `UR detail lost its stripe/star field texture: ${JSON.stringify(detail)}`);
    assert(detail.urRingAnimation==='ur-ring-glow',
      `UR detail orbit ring animation is missing: ${JSON.stringify(detail)}`);
    assert(Math.abs(detail.portraitRatio-.75)<.02,
      `UR detail structure field is not landscape 4:3: ${JSON.stringify(detail)}`);
    assert(/repeating-linear-gradient/.test(detail.texture||''),
      `UR detail lost the printed-paper texture: ${JSON.stringify(detail)}`);
    assert(/61,\s*53,\s*82|25,\s*23,\s*36|8,\s*8,\s*12/.test(detail.field),
      `UR detail field is not the simplified dark neutral field: ${JSON.stringify(detail)}`);
    const detailShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'card-detail-unified-ur.png'),Buffer.from(detailShot.data,'base64'));

    // R shares the same material as every other tier, but retains its original blue field.
    await evaluate(`document.getElementById('resultBack').click()`);
    for(let i=0;i<80;i++){
      if(await evaluate(`document.body.dataset.screen==='binder'&&Boolean(document.querySelector('#binderList .binder-card[data-grade="R"] .binder-open'))`))break;
      await wait(100);
    }
    await evaluate(`document.querySelector('#binderList .binder-card[data-grade="R"] .binder-open').click()`);
    for(let i=0;i<100;i++){
      const ready=await evaluate(`(()=>{
        const portrait=document.querySelector('#personCard .portrait');
        const img=portrait?.querySelector('img.card-art');
        return document.body.dataset.screen==='result'&&
          portrait?.classList.contains('art-ready')&&
          img?.dataset.fullReady==='true'&&img.complete&&
          img.naturalWidth===960&&img.naturalHeight===1280;
      })()`);
      if(ready)break;
      await wait(100);
      if(i===99)throw new Error('R binder detail full artwork did not finish decoding');
    }
    await wait(900);
    await evaluate(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
    const rDetail=await evaluate(`(()=>{
      const portrait=document.querySelector('#personCard .portrait');
      const img=portrait?.querySelector('img.card-art');
      const canvas=portrait?.querySelector('.card-placeholder');
      return {
        grade:document.querySelector('.name-grade')?.textContent||'',
        fit:img?getComputedStyle(img).objectFit:'',
        position:img?getComputedStyle(img).objectPosition:'',
        blend:img?getComputedStyle(img).mixBlendMode:'',
        imageZ:img?getComputedStyle(img).zIndex:'',
        field:portrait?getComputedStyle(portrait).backgroundImage:'',
        cardWidth:document.querySelector('#personCard')?.getBoundingClientRect().width||0,
        portraitRatio:portrait?.clientWidth?portrait.clientHeight/portrait.clientWidth:0,
        texture:document.querySelector('#personCard .card-inner')?getComputedStyle(document.querySelector('#personCard .card-inner'),'::before').backgroundImage:'',
        ready:Boolean(portrait?.classList.contains('art-ready')),
        fullReady:img?.dataset.fullReady||'',
        src:img?.getAttribute('src')||'',
        width:img?.naturalWidth||0,
        height:img?.naturalHeight||0,
        opacity:img?getComputedStyle(img).opacity:'',
        visibility:img?getComputedStyle(img).visibility:'',
        display:img?getComputedStyle(img).display:'',
        rect:img?(()=>{const r=img.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};})():null,
        canvasDisplay:canvas?getComputedStyle(canvas).display:'',
        fieldDecorationZ:(()=>{const box=portrait,name=box?getComputedStyle(box,'::before'):null;return name?.zIndex||'';})(),
        fieldDecoration:(()=>{const box=portrait,name=box?getComputedStyle(box,'::before'):null;return name?.backgroundImage||'';})(),
        urRingZ:(()=>{const box=portrait,name=box?getComputedStyle(box,'::after'):null;return name?.zIndex||'';})(),
        urRingAnimation:(()=>{const box=portrait,name=box?getComputedStyle(box,'::after'):null;return name?.animationName||'';})(),
        effectCount:portrait?.querySelectorAll('.ur-card-art,.ur-art-fx,.twinkles,.ur-motes,.foil-skin,.binder-pattern,.tc-holo,.tc-glow').length||0,
        frameEffects:document.querySelectorAll('#personCard .twinkles,#personCard .ur-motes,#personCard .foil-skin').length
      };
    })()`);
    assert(rDetail.grade==='R'&&rDetail.ready&&rDetail.fullReady==='true',
      `R detail full artwork did not become ready: ${JSON.stringify(rDetail)}`);
    assert(rDetail.width===960&&rDetail.height===1280,
      `R detail did not upgrade to the full-size structure: ${JSON.stringify(rDetail)}`);
    assert(rDetail.opacity!=='0'&&rDetail.visibility!=='hidden'&&rDetail.display!=='none'&&rDetail.rect?.width>0&&rDetail.rect?.height>0,
      `R detail structure is not visibly rendered: ${JSON.stringify(rDetail)}`);
    assert(rDetail.fit==='contain'&&rDetail.position==='50% 50%',
      `R detail structure is not contained and centred: ${JSON.stringify(rDetail)}`);
    assert(rDetail.blend==='normal'&&rDetail.imageZ==='5',
      `R detail structure is not foremost: ${JSON.stringify(rDetail)}`);
    assert(rDetail.canvasDisplay==='none',`R detail loading canvas still covers the structure: ${JSON.stringify(rDetail)}`);
    assert(rDetail.effectCount===0&&rDetail.frameEffects===0,
      `R detail still has an old DOM decorative layer: ${JSON.stringify(rDetail)}`);
    assert(rDetail.fieldDecorationZ==='1'&&Number(rDetail.imageZ)>Number(rDetail.fieldDecorationZ),
      `R field decoration is not below the protein: ${JSON.stringify(rDetail)}`);
    assert(/radial-gradient/.test(rDetail.fieldDecoration||'')&&/repeating-linear-gradient/.test(rDetail.fieldDecoration||''),
      `R detail lost its stripe/star field texture: ${JSON.stringify(rDetail)}`);
    assert(Math.abs(rDetail.portraitRatio-.75)<.02,
      `R detail structure field is not landscape 4:3: ${JSON.stringify(rDetail)}`);
    assert(/repeating-linear-gradient/.test(rDetail.texture||''),
      `R detail lost the printed-paper texture: ${JSON.stringify(rDetail)}`);
    assert(Math.abs(rDetail.cardWidth-detail.cardWidth)<1,
      `R and UR detail cards have different widths: ${JSON.stringify({r:rDetail.cardWidth,ur:detail.cardWidth})}`);
    assert(/75,\s*130,\s*220|42,\s*86,\s*168|23,\s*52,\s*111/.test(rDetail.field),
      `R detail field is not the original blue: ${JSON.stringify(rDetail)}`);
    const rDetailShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'card-detail-unified-r.png'),Buffer.from(rDetailShot.data,'base64'));
    console.log(JSON.stringify({base:BASE,picked,cards:result,targetTiers:5},null,2));
  }finally{
    cdp.close();
    child.kill('SIGTERM');
    await once(child,'exit').catch(()=>{});
    await fs.rm(PROFILE,{recursive:true,force:true,maxRetries:8,retryDelay:120}).catch(()=>{});
  }
}

main().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
