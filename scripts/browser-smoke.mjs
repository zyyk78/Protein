#!/usr/bin/env node
/*
 * Real-browser smoke test over the existing Chrome DevTools endpoint.
 *
 * The test uses a fresh isolated browser context, opens a real base pack, verifies the draw
 * bookkeeping and card art, checks the binder's fame sort and radar label, and inspects a
 * 320x568 viewport for horizontal overflow. Screenshots are written to test-artifacts/.
 */

import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const CHROME=process.env.CHROME_BIN||'/usr/bin/google-chrome';
const PORT=9333;
const PROFILE=path.join(ROOT,'.render',`browser-${process.pid}`);
const ART=path.join(ROOT,'test-artifacts');
const BASE='http://127.0.0.1:8787/';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const clearCeremony=`(()=>{
  const levelDialog=document.getElementById('levelDialog');
  const levelOk=document.getElementById('levelDialogOk');
  if(levelDialog&&!levelDialog.hidden&&levelOk)levelOk.click();
  for(const id of ['levelSplash','urSplash','urCutin','tenFeature']){
    const node=document.getElementById(id);
    if(node){node.classList.remove('go','hush');node.hidden=true;}
  }
  document.getElementById('flash')?.classList.remove('go');
  document.getElementById('levelBlock')?.setAttribute('hidden','');
  document.querySelectorAll('.exp-tag').forEach(node=>node.remove());
})()`;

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
    '--window-size=1440,1000','about:blank',
  ],{stdio:['ignore','ignore','ignore']});
  for(let i=0;i<80;i++){
    try{
      const version=await json(`http://127.0.0.1:${PORT}/json/version`);
      return {child,ws:version.webSocketDebuggerUrl};
    }catch{
      if(child.exitCode!==null)throw new Error(`Chrome exited with ${child.exitCode}`);
      await wait(100);
    }
  }
  throw new Error('Chrome DevTools endpoint did not start');
}

class CDP{
  constructor(url){this.url=url;this.seq=0;this.pending=new Map();this.events=new Map();}
  async connect(){
    this.socket=new WebSocket(this.url);
    await new Promise((resolve,reject)=>{
      this.socket.addEventListener('open',resolve,{once:true});
      this.socket.addEventListener('error',reject,{once:true});
    });
    this.socket.addEventListener('message',event=>{
      const message=JSON.parse(event.data);
      if(message.id){
        const item=this.pending.get(message.id);
        if(!item)return;
        this.pending.delete(message.id);
        message.error?item.reject(new Error(message.error.message)):item.resolve(message.result);
        return;
      }
      const listeners=this.events.get(message.method)??[];
      for(const listener of listeners)listener(message.params);
    });
  }
  send(method,params={}){
    const id=++this.seq;
    return new Promise((resolve,reject)=>{
      this.pending.set(id,{resolve,reject});
      this.socket.send(JSON.stringify({id,method,params}));
    });
  }
  on(method,listener){
    const list=this.events.get(method)??[];
    list.push(listener);
    this.events.set(method,list);
  }
  close(){this.socket.close();}
}

async function main(){
  await fs.mkdir(ART,{recursive:true});
  const {child,ws}=await launch();
  const cdp=new CDP(ws);
  const browserConsole=[];
  const failedRequests=[];
  try{
    await cdp.connect();
    const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await cdp.send('Target.attachToTarget',{targetId,flatten:true});
    const send=(method,params={})=>new Promise((resolve,reject)=>{
      const id=++cdp.seq;
      cdp.pending.set(id,{resolve,reject});
      cdp.socket.send(JSON.stringify({id,method,params,sessionId}));
    });
    const evaluate=async expression=>{
      const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'page exception');
      return result.result.value;
    };
    cdp.on('Runtime.consoleAPICalled',params=>{
      if(params.type==='error')browserConsole.push(params.args.map(arg=>arg.value??arg.description).join(' '));
    });
    cdp.on('Runtime.exceptionThrown',params=>{
      const detail=params.exceptionDetails;
      const stack=detail?.exception?.description||detail?.stackTrace?.callFrames
        ?.map(frame=>`${frame.functionName||'<anonymous>'} (${frame.url||'?'}:${frame.lineNumber+1}:${frame.columnNumber+1})`).join(' <- ');
      browserConsole.push([detail?.text,detail?.exception?.description,stack,detail?.url].filter(Boolean).join(' | ')||'uncaught exception');
    });
    cdp.on('Log.entryAdded',params=>{if(params.entry?.level==='error')browserConsole.push(`${params.entry.text} ${params.entry.url||''}`);});
    cdp.on('Network.loadingFailed',params=>{if(params.sessionId===sessionId)failedRequests.push(params);});
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Network.enable');
    await send('Network.setCacheDisabled',{cacheDisabled:true});
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      window.__smokeErrors=[];
      addEventListener('error',event=>{
        window.__smokeErrors.push((event.error?.stack||event.message||'window error')+' '+(event.filename||''));
      },true);
      addEventListener('unhandledrejection',event=>{
        window.__smokeErrors.push('unhandled rejection: '+(event.reason?.stack||String(event.reason)));
      });
    `});
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await send('Page.navigate',{url:BASE});
    for(let i=0;i<100;i++){
      const note=await evaluate(`document.querySelector('.anime-boot')?.textContent||''`).catch(()=>'');
      if(note.includes('失败')){
        const detail=await evaluate(`(()=>({
          anime:Boolean(window.ANIME),
          scripts:[...document.scripts].map(s=>({src:s.src,loaded:s.readyState})),
          scriptsAny:typeof document.querySelectorAll==='function',
          hasFace:typeof window.AnimeFace,
          html:document.documentElement.className
        }))()`).catch(error=>({evalError:String(error)}));
        const injected=await evaluate(`window.__smokeErrors||[]`).catch(()=>[]);
        throw new Error(`boot failed: ${JSON.stringify(detail)} injected=${JSON.stringify(injected)} console=${browserConsole.join(' | ')}`);
      }
      if(note===''&&await evaluate(`Boolean(document.querySelector('#pouch'))`).catch(()=>false))break;
      await wait(100);
    }
    for(let i=0;i<80;i++){
      const ready=await evaluate(`Boolean(window.ANIME&&document.getElementById('pouch')&&document.body.dataset.screen)`);
      if(ready)break;
      await wait(100);
      if(i===79){
        const state=await evaluate(`({
          url:location.href,
          title:document.title,
          ready:document.readyState,
          anime:Boolean(window.ANIME),
          screen:document.body?.dataset.screen||'',
          boot:document.querySelector('.anime-boot')?.textContent||'',
          html:document.documentElement?.className||''
        })`);
        throw new Error(`page did not finish booting: ${JSON.stringify(state)} console=${browserConsole.join(' | ')}`);
      }
    }
    await wait(500);
    const home=await evaluate(`(()=>({
      title:document.title,
      heading:document.getElementById('gameTitle')?.innerText,
      screen:document.body.dataset.screen,
      proteins:ANIME.size,
      pathways:ANIME.workCandidates().length,
      width:document.documentElement.scrollWidth,
      viewport:innerWidth,
      errors:document.querySelectorAll('[data-error]').length
    }))()`);
    assert(home.proteins===1253,`expected 1253 proteins, got ${home.proteins}`);
    assert(home.pathways===43,`expected 43 pathways, got ${home.pathways}`);
    assert(home.title==='菌の名字：1253个蛋白',`unexpected document title: ${home.title}`);
    assert(home.heading.trim()==='菌の名字：1253个蛋白',`unexpected homepage title: ${home.heading}`);
    assert(home.width<=home.viewport,'desktop page has horizontal overflow');
    const background=await evaluate(`(()=>{
      const body=getComputedStyle(document.body).backgroundImage;
      const view=document.getElementById('homeView');
      const before=getComputedStyle(view,'::before').backgroundImage;
      const after=getComputedStyle(view,'::after').backgroundImage;
      return {body,viewBefore:before,viewAfter:after};
    })()`);
    const servedGame=await fetch(BASE+'js/game.js?v='+Date.now(),{cache:'no-store'}).then(response=>response.text());
    assert(servedGame.includes('const ATLAS_GROUPS=['),'the preview server has no atlas code');
    assert(servedGame.includes('class="atlas-lanes"'),'the preview server is serving a stale pathway layout');
    assert(servedGame.includes('const BINDER_HELP='),'the preview server has no in-page binder help');
    assert(background.body.includes('map01100.webp'),`site background is missing: ${JSON.stringify(background)}`);
    assert(background.viewAfter==='none','home still has a coloured overlay layer');

    await evaluate(`document.getElementById('mapButton').click()`);
    for(let i=0;i<60;i++){
      if(await evaluate(`document.body.dataset.screen==='map'&&document.querySelectorAll('.atlas-node').length===43`))break;
      await wait(100);
    }
    const atlas=await evaluate(`(()=>({
      screen:document.body.dataset.screen,
      nodes:document.querySelectorAll('.atlas-node').length,
      lit:document.querySelectorAll('.atlas-node.lit').length,
      lanes:document.querySelectorAll('.atlas-lane').length,
      laneSizes:[...document.querySelectorAll('.atlas-lane')].map(lane=>lane.querySelectorAll('.atlas-node').length),
      scrollableRows:[...document.querySelectorAll('.atlas-row')].filter(row=>row.scrollWidth>row.clientWidth).length,
      count:document.getElementById('mapCount')?.textContent,
      help:Boolean(document.getElementById('mapHelpButton')),
      oldNotes:document.querySelectorAll('.map-lead,.map-note').length,
      width:document.documentElement.scrollWidth,
      viewport:innerWidth,
      debug:[...document.querySelectorAll('.atlas-node')].slice(0,3).map(n=>({work:n.dataset.atlasWork,kegg:n.dataset.kegg,label:n.textContent.trim()}))
    }))()`);
    assert(atlas.screen==='map',`atlas navigation landed on ${atlas.screen}`);
    assert(atlas.nodes===43,`atlas has ${atlas.nodes} pathways, expected 43`);
    assert(atlas.lanes===6,`atlas has ${atlas.lanes} lanes, expected 6: ${JSON.stringify(atlas.debug)}`);
    assert(atlas.laneSizes.every(size=>size>0),`an atlas lane is empty: ${JSON.stringify(atlas.laneSizes)}`);
    assert(atlas.laneSizes.reduce((sum,size)=>sum+size,0)===43,`atlas lane counts do not add up: ${JSON.stringify(atlas.laneSizes)}`);
    assert(atlas.lit===0,`fresh atlas already has ${atlas.lit} lit pathways`);
    assert(atlas.help&&atlas.oldNotes===0,`atlas help was not moved into its question mark: ${JSON.stringify(atlas)}`);
    assert(atlas.width<=atlas.viewport,`atlas overflows desktop: ${atlas.width} > ${atlas.viewport}`);
    await evaluate(`document.getElementById('mapHelpButton').click()`);
    await wait(150);
    const atlasHelp=await evaluate(`(()=>({
      open:document.getElementById('dialog').open,
      title:document.getElementById('dialogTitle')?.textContent,
      text:document.getElementById('dialogBody')?.innerText||''
    }))()`);
    assert(atlasHelp.open&&atlasHelp.title==='通路星图说明',`atlas help dialog did not open: ${JSON.stringify(atlasHelp)}`);
    assert(atlasHelp.text.includes('点亮规则')&&atlasHelp.text.includes('重叠计数')&&atlasHelp.text.includes('RNA 本身承担催化'),
      'atlas help is missing its page explanation');
    await evaluate(`document.getElementById('dialog').close()`);
    const atlasShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-atlas-desktop.png'),Buffer.from(atlasShot.data,'base64'));
    await evaluate(`document.getElementById('homeButton').click()`);
    await wait(250);

    await evaluate(`document.getElementById('pouch').click()`);
    for(let i=0;i<120;i++){
      const screen=await evaluate(`document.body.dataset.screen`);
      if(screen==='result')break;
      await wait(100);
      if(i===119)throw new Error('pack did not open');
    }
    await wait(700);
    const result=await evaluate(`(()=>({
      screen:document.body.dataset.screen,
      name:document.getElementById('personName')?.textContent,
      grade:document.querySelector('.name-grade')?.textContent,
      summary:document.querySelector('.origin')?.innerText,
      cardText:document.getElementById('personCard')?.innerText.slice(0,1000),
      radar:document.querySelector('.radar-label:nth-of-type(4)')?.innerText||document.querySelector('.radar')?.innerText||'',
      art:document.querySelector('#personCard img.card-art')?.getAttribute('src')||'',
      artLoaded:Boolean(document.querySelector('#personCard img.card-art')?.naturalWidth),
      keys:JSON.parse(localStorage.getItem('anime-archive-1')||'{}').keys?.length??0,
      packs:Object.values(JSON.parse(localStorage.getItem('anime-archive-1')||'{}').packs||{}).reduce((a,b)=>a+b,0)
    }))()`);
    assert(result.screen==='result',`draw ended on ${result.screen}`);
    assert(result.name,'drawn card has no protein name');
    assert(result.keys>=1,'collection did not gain a protein');
    assert(result.cardText.includes('KEGG')&&result.cardText.includes('aa'),'card lacks KEGG annotation');
    assert(result.artLoaded,'card structure/placeholder did not load');
    const share=await evaluate(`(()=>new Promise(resolve=>{
      document.getElementById('shareButton').click();
      const finish=()=>{
        const dialog=document.getElementById('dialog');
        const img=dialog.querySelector('img.share-picture');
        const rect=img?.getBoundingClientRect();
        resolve({
          open:dialog.open,
          title:document.getElementById('dialogTitle')?.textContent,
          srcPrefix:img?.src.slice(0,30)||'',
          naturalWidth:img?.naturalWidth||0,
          naturalHeight:img?.naturalHeight||0,
          data:img?.src||'',
          width:rect?.width||0,
          height:rect?.height||0,
          dialogHeight:dialog.getBoundingClientRect().height,
          dialogScrollHeight:dialog.scrollHeight,
          bodyWidth:document.getElementById('dialogBody')?.getBoundingClientRect().width||0
        });
      };
      let tries=0;
      const poll=()=>{
        const img=document.querySelector('#dialog img.share-picture');
        if(img?.complete&&img.naturalWidth)finish();
        else if(++tries>80)finish();
        else setTimeout(poll,100);
      };
      poll();
    }))()`);
    assert(share.open&&share.title==='分享',`share dialog did not open: ${JSON.stringify(share)}`);
    assert(share.naturalWidth===600&&share.naturalHeight===800,`share picture has the wrong dimensions: ${JSON.stringify(share)}`);
    assert(share.width>0&&share.width<=share.bodyWidth,`share picture overflows its dialog: ${JSON.stringify(share)}`);
    assert(share.data.startsWith('data:image/png;base64,'),'share picture is not an embedded PNG');
    await fs.writeFile(path.join(ART,'smoke-share-card.png'),Buffer.from(share.data.split(',')[1],'base64'));
    const shareShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-share-desktop.png'),Buffer.from(shareShot.data,'base64'));
    const decodedShare=await evaluate(`(()=>new Promise(resolve=>{
      const img=document.querySelector('#dialog img.share-picture');
      document.getElementById('dialog').close();
      document.getElementById('giftButton').click();
      const input=document.getElementById('giftFile');
      const bytes=Uint8Array.from(atob(img.src.split(',')[1]),char=>char.charCodeAt(0));
      const file=new File([bytes],'share.png',{type:'image/png'});
      const transfer=new DataTransfer();
      transfer.items.add(file);
      input.files=transfer.files;
      input.dispatchEvent(new Event('change',{bubbles:true}));
      let tries=0;
      const poll=()=>{
        const message=document.getElementById('giftMessage')?.textContent||'';
        const confirm=document.querySelector('[data-gift="confirm"]');
        if(confirm||message)return resolve({message,recognized:Boolean(confirm)||message==='已拥有这个蛋白'});
        if(++tries>80)return resolve({message,recognized:false});
        setTimeout(poll,100);
      };
      poll();
    }))()`);
    assert(decodedShare.recognized,`share picture cannot be decoded: ${JSON.stringify(decodedShare)}`);
    await evaluate(`document.getElementById('dialog').close()`);
    await send('Emulation.setDeviceMetricsOverride',{width:320,height:568,deviceScaleFactor:1,mobile:true});
    await wait(250);
    await evaluate(`document.getElementById('binderButton').click()`);
    for(let i=0;i<60;i++){
      if(await evaluate(`document.body.dataset.screen==='binder'&&document.querySelector('#binderList .binder-card')`))break;
      await wait(100);
    }
    await evaluate(`document.querySelector('#binderList .binder-open[data-person]').click()`);
    for(let i=0;i<60;i++){
      if(await evaluate(`document.body.dataset.screen==='result'&&!document.getElementById('shareRow').hidden`))break;
      await wait(100);
    }
    const mobileShare=await evaluate(`(()=>new Promise(resolve=>{
      const button=document.getElementById('shareButton');
      const finish=()=>{
        const dialog=document.getElementById('dialog');
        const img=dialog.querySelector('img.share-picture');
        const rect=img?.getBoundingClientRect();
        resolve({
          open:dialog.open,
          screen:document.body.dataset.screen,
          viewport:innerWidth,
          shareHidden:document.getElementById('shareRow')?.hidden,
          width:rect?.width||0,
          height:rect?.height||0,
          bodyWidth:document.getElementById('dialogBody')?.getBoundingClientRect().width||0,
          scrollWidth:document.documentElement.scrollWidth,
          clientWidth:document.documentElement.clientWidth
        });
      };
      let tries=0;
      button.click();
      const poll=()=>{
        const dialog=document.getElementById('dialog');
        const img=dialog.querySelector('img.share-picture');
        if(dialog.open&&img?.complete&&img.naturalWidth)finish();
        else if(++tries>160)finish();
        else setTimeout(poll,100);
      };
      setTimeout(poll,100);
    }))()`);
    assert(mobileShare.open&&mobileShare.width>0&&mobileShare.width<=mobileShare.bodyWidth,
      `mobile share picture overflows its dialog: ${JSON.stringify(mobileShare)}`);
    assert(mobileShare.scrollWidth<=mobileShare.clientWidth,
      `mobile share page has horizontal overflow: ${JSON.stringify(mobileShare)}`);
    const mobileShareShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-share-320.png'),Buffer.from(mobileShareShot.data,'base64'));
    await evaluate(`document.getElementById('dialog').close()`);
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await evaluate(clearCeremony);
    await evaluate(`document.getElementById('mapButton').click()`);
    for(let i=0;i<60;i++){
      if(await evaluate(`document.body.dataset.screen==='map'&&document.querySelectorAll('.atlas-node.lit').length>0`))break;
      await wait(100);
    }
    const litAtlas=await evaluate(`(()=>({
      screen:document.body.dataset.screen,
      lit:document.querySelectorAll('.atlas-node.lit').length,
      count:document.getElementById('mapCount')?.textContent,
      owned:JSON.parse(localStorage.getItem('anime-archive-1')||'{}').keys?.length??0
    }))()`);
    assert(litAtlas.screen==='map',`atlas did not open after a draw: ${JSON.stringify(litAtlas)}`);
    assert(litAtlas.lit>=1,`drawn protein did not light any pathway: ${JSON.stringify(litAtlas)}`);
    assert(litAtlas.count===`${litAtlas.lit} / 43 条通路已点亮`,
      `atlas lit count text does not match its nodes: ${JSON.stringify(litAtlas)}`);
    const litShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-atlas-lit.png'),Buffer.from(litShot.data,'base64'));
    await evaluate(`document.getElementById('binderButton').click()`);
    await wait(300);
    const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-result-desktop.png'),Buffer.from(shot.data,'base64'));

    await evaluate(`document.getElementById('binderButton').click()`);
    await wait(350);
    const binder=await evaluate(`(()=>({
      screen:document.body.dataset.screen,
      sortButtons:[...document.querySelectorAll('#binderSort button')].map(b=>b.textContent.trim()),
      count:document.getElementById('binderCount')?.textContent,
      cards:document.querySelectorAll('#binderList .binder-card').length,
      help:Boolean(document.getElementById('binderHelpButton')),
      oldNotes:document.querySelectorAll('.source-credit').length
    }))()`);
    assert(binder.screen==='binder',`binder navigation landed on ${binder.screen}`);
    assert(binder.sortButtons.some(text=>text.includes('知名度')),'fame sort control is missing');
    assert(binder.cards>0,'binder has no collected card');
    assert(binder.help&&binder.oldNotes===0,`binder help was not moved into its question mark: ${JSON.stringify(binder)}`);
    await evaluate(`document.getElementById('binderHelpButton').click()`);
    await wait(150);
    const binderHelp=await evaluate(`(()=>({
      open:document.getElementById('dialog').open,
      title:document.getElementById('dialogTitle')?.textContent,
      text:document.getElementById('dialogBody')?.innerText||''
    }))()`);
    assert(binderHelp.open&&binderHelp.title==='图鉴与指标说明',`binder help dialog did not open: ${JSON.stringify(binderHelp)}`);
    for(const phrase of ['知名度怎样估算','不是实际网页检索量','催化力','调控力','连接度','分子功能核心度','结构复杂度','功能显著度','不冒充表达丰度']){
      assert(binderHelp.text.includes(phrase),`binder help is missing "${phrase}"`);
    }
    const binderHelpShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-binder-help-desktop.png'),Buffer.from(binderHelpShot.data,'base64'));
    await evaluate(`document.getElementById('dialog').close()`);

    await send('Emulation.setDeviceMetricsOverride',{width:320,height:568,deviceScaleFactor:1,mobile:true});
    await evaluate(clearCeremony);
    await evaluate(`document.getElementById('homeButton').click()`);
    await wait(500);
    await evaluate(clearCeremony);
    await wait(120);
    const mobile=await evaluate(`(()=>({
      screen:document.body.dataset.screen,
      scrollWidth:document.documentElement.scrollWidth,
      clientWidth:document.documentElement.clientWidth,
      viewport:innerWidth,
      levelDialogHidden:document.getElementById('levelDialog')?.hidden,
      levelBlock:Boolean(document.getElementById('levelBlock'))
    }))()`);
    assert(mobile.scrollWidth<=mobile.clientWidth,`320px page overflows: ${mobile.scrollWidth} > ${mobile.clientWidth}`);
    assert(mobile.levelDialogHidden&&mobile.levelBlock,
      `320px home is covered by the level-up layer: ${JSON.stringify(mobile)}`);
    const mobileShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-home-320.png'),Buffer.from(mobileShot.data,'base64'));
    await evaluate(`document.getElementById('mapButton').click()`);
    for(let i=0;i<60;i++){
      if(await evaluate(`document.body.dataset.screen==='map'&&document.querySelectorAll('.atlas-node').length===43`))break;
      await wait(100);
    }
    const mobileAtlas=await evaluate(`(()=>({
      screen:document.body.dataset.screen,
      lanes:document.querySelectorAll('.atlas-lane').length,
      nodes:document.querySelectorAll('.atlas-node').length,
      rows:[...document.querySelectorAll('.atlas-row')].map(row=>({client:row.clientWidth,scroll:row.scrollWidth})),
      help:Boolean(document.getElementById('mapHelpButton')),
      scrollWidth:document.documentElement.scrollWidth,
      clientWidth:document.documentElement.clientWidth
    }))()`);
    assert(mobileAtlas.screen==='map'&&mobileAtlas.lanes===6&&mobileAtlas.nodes===43,
      `320px atlas is incomplete: ${JSON.stringify(mobileAtlas)}`);
    assert(mobileAtlas.scrollWidth<=mobileAtlas.clientWidth,
      `320px atlas overflows the page: ${mobileAtlas.scrollWidth} > ${mobileAtlas.clientWidth}`);
    assert(mobileAtlas.rows.some(row=>row.scroll>row.client),
      `320px atlas rows do not scroll internally: ${JSON.stringify(mobileAtlas.rows)}`);
    assert(mobileAtlas.help,'320px atlas lost its help button');
    await evaluate(`document.getElementById('mapHelpButton').click()`);
    await wait(150);
    const mobileAtlasHelp=await evaluate(`(()=>{
      const dialog=document.getElementById('dialog'),body=document.getElementById('dialogBody');
      return {
        open:dialog.open,
        bodyWidth:body.getBoundingClientRect().width,
        bodyScrollWidth:body.scrollWidth,
        bodyOverflow:getComputedStyle(body).overflowX,
        pageScrollWidth:document.documentElement.scrollWidth,
        pageClientWidth:document.documentElement.clientWidth
      };
    })()`);
    assert(mobileAtlasHelp.open&&mobileAtlasHelp.bodyOverflow==='hidden',
      `320px atlas help has no internal vertical-text overflow guard: ${JSON.stringify(mobileAtlasHelp)}`);
    assert(mobileAtlasHelp.pageScrollWidth<=mobileAtlasHelp.pageClientWidth,
      `320px atlas help causes page overflow: ${JSON.stringify(mobileAtlasHelp)}`);
    const mobileAtlasHelpShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-atlas-help-320.png'),Buffer.from(mobileAtlasHelpShot.data,'base64'));
    await evaluate(`document.getElementById('dialog').close()`);
    const mobileAtlasShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-atlas-320.png'),Buffer.from(mobileAtlasShot.data,'base64'));
    await evaluate(`document.getElementById('homeButton').click()`);
    await wait(250);

    // Open a real SR structure card and a real UR poster through the binder UI. Seeding the isolated
    // browser save keeps the test on the same load -> click -> render path a player uses.
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await evaluate(`(()=>{
      const key='anime-archive-1';
      const raw=JSON.parse(localStorage.getItem(key)||'{}');
      raw.keys=[...new Set([...(raw.keys||[]),'755','3357','4143','2699','720','2370','4200'])];
      raw.packs={...(raw.packs||{}),'warrior:3':Math.max(1,Number(raw.packs?.['warrior:3'])||0)};
      raw.currentPack='warrior:3';
      localStorage.setItem(key,JSON.stringify(raw));
    })()`);
    await send('Page.navigate',{url:BASE});
    for(let i=0;i<100;i++){
      if(await evaluate(`Boolean(window.ANIME&&document.getElementById('binderButton'))`).catch(()=>false))break;
      await wait(100);
    }
    await evaluate(`document.getElementById('binderButton').click()`);
    for(let i=0;i<60;i++){
      if(await evaluate(`document.body.dataset.screen==='binder'&&Boolean(document.querySelector('[data-person="755"]'))`))break;
      await wait(100);
    }

    await evaluate(`document.querySelector('[data-person="755"]').click()`);
    await wait(500);
    const sr=await evaluate(`(()=>{
      const img=document.querySelector('#personCard .portrait img.card-art');
      return new Promise(resolve=>{
        const done=()=>resolve({
          name:document.getElementById('personName')?.textContent,
          grade:document.querySelector('.name-grade')?.textContent,
          src:img?.getAttribute('src')||'',
          loaded:Boolean(img?.naturalWidth),
          width:img?.naturalWidth||0,
          height:img?.naturalHeight||0,
          radar:document.querySelector('.radar')?.innerText.includes('分子功能核心度')||false,
          geometry:(()=>{
            const portrait=document.querySelector('#personCard .portrait');
            const record=document.querySelector('#personCard .record');
            const image=document.querySelector('#personCard .portrait img.card-art');
            const blur=document.querySelector('#personCard .portrait img.card-art-blur');
            const box=el=>el?(()=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height,z:getComputedStyle(el).zIndex,isolation:getComputedStyle(el).isolation,contain:getComputedStyle(el).contain,overflow:getComputedStyle(el).overflow};})():null;
            return {portrait:box(portrait),record:box(record),image:box(image),blur:box(blur)};
          })()
        });
        if(!img)return done();
        if(img.complete)return done();
        img.addEventListener('load',done,{once:true});
        img.addEventListener('error',done,{once:true});
        setTimeout(done,3000);
      });
    })()`);
    assert(sr.name==='gpmA'&&sr.grade==='SSR',`gpmA card mismatch: ${JSON.stringify(sr)}`);
    assert(sr.src.includes('structures/1E58-755.webp'),`gpmA card uses wrong art: ${JSON.stringify(sr)}`);
    assert(sr.loaded&&sr.width===960&&sr.height===1280,`gpmA art did not load: ${JSON.stringify(sr)}`);
    assert(sr.radar,'radar metric label is missing');
    assert(sr.geometry.portrait&&sr.geometry.record,'card layers are missing');
    assert(sr.geometry.portrait.bottom<=sr.geometry.record.top+1,
      `structure layer overlaps the name panel: ${JSON.stringify(sr.geometry)}`);
    assert(Number(sr.geometry.record.z)>Number(sr.geometry.portrait.z),
      `name panel is not above the structure layer: ${JSON.stringify(sr.geometry)}`);
    await evaluate(clearCeremony);
    const srShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-sr-gpma-desktop.png'),Buffer.from(srShot.data,'base64'));

    await evaluate(`document.getElementById('resultBack').click()`);
    for(let i=0;i<60;i++){
      if(await evaluate(`document.body.dataset.screen==='binder'&&Boolean(document.querySelector('[data-person="3357"]'))`))break;
      await wait(100);
    }
    const high=await evaluate(`(()=>{
      document.querySelector('[data-person="3357"]').click();
      const img=document.querySelector('#personCard img.card-art');
      return new Promise(resolve=>{
        const done=()=>resolve({
          name:document.getElementById('personName')?.textContent,
          grade:document.querySelector('.name-grade')?.textContent,
          src:img?.getAttribute('src')||'',
          loaded:Boolean(img?.naturalWidth),
          width:img?.naturalWidth||0,
          height:img?.naturalHeight||0
        });
        if(!img)return done();
        if(img.complete)return done();
        img.addEventListener('load',done,{once:true});
        img.addEventListener('error',done,{once:true});
        setTimeout(done,3000);
      });
    })()`);
    assert(high.name==='crp'&&high.grade==='UR',`high-rarity card mismatch: ${JSON.stringify(high)}`);
    assert(high.src.includes('assets/protein-cards/structures/1G6N-3357.webp'),`UR card uses wrong structure poster: ${high.src}`);
    assert(high.loaded&&high.width===960&&high.height===1280,`UR art did not load: ${JSON.stringify(high)}`);
    const highShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-ur-desktop.png'),Buffer.from(highShot.data,'base64'));

    const urPalettes=[];
    for(const tc of [
      {id:'4143',name:'groL'},
      {id:'2699',name:'recA'},
      {id:'720',name:'gltA'},
    ]){
      await evaluate(`document.getElementById('resultBack').click()`);
      for(let i=0;i<60;i++){
        if(await evaluate(`document.body.dataset.screen==='binder'&&Boolean(document.querySelector('[data-person="${tc.id}"]'))`))break;
        await wait(100);
      }
      const urCard=await evaluate(`(()=>{
        document.querySelector('[data-person="${tc.id}"]').click();
        const img=document.querySelector('#personCard img.card-art');
        return new Promise(resolve=>{
        const box=document.querySelector('#personCard .ur-card-art');
        const canvas=box?.querySelector('.card-placeholder');
        const fx=document.querySelector('#personCard .ur-art-fx');
          const done=()=>{
            const boxRect=box?.getBoundingClientRect();
            const imgRect=img?.getBoundingClientRect();
            const margins=boxRect&&imgRect?{
              left:(imgRect.left-boxRect.left)/boxRect.width,
              right:(boxRect.right-imgRect.right)/boxRect.width,
              top:(imgRect.top-boxRect.top)/boxRect.height,
              bottom:(boxRect.bottom-imgRect.bottom)/boxRect.height
            }:null;
            resolve({
              name:document.getElementById('personName')?.textContent,
              grade:document.querySelector('.name-grade')?.textContent,
              src:img?.getAttribute('src')||'',
              loaded:Boolean(img?.naturalWidth),
              width:img?.naturalWidth||0,
              height:img?.naturalHeight||0,
              ready:box?.classList.contains('art-ready')||false,
              imageZ:img?getComputedStyle(img).zIndex:'',
              imageBlend:img?getComputedStyle(img).mixBlendMode:'',
              canvasZ:canvas?getComputedStyle(canvas).zIndex:'',
              canvasDisplay:canvas?getComputedStyle(canvas).display:'',
              canvasOpacity:canvas?getComputedStyle(canvas).opacity:'',
              canvasVisibility:canvas?getComputedStyle(canvas).visibility:'',
              fx:Boolean(fx),fxZ:fx?getComputedStyle(fx).zIndex:'',
              beforeZ:box?getComputedStyle(box,'::before').zIndex:'',
              afterZ:box?getComputedStyle(box,'::after').zIndex:'',
              hue:box?.style.getPropertyValue('--ur-hue')||'',
              hue2:box?.style.getPropertyValue('--ur-hue-2')||'',
              hue3:box?.style.getPropertyValue('--ur-hue-3')||'',
              margins
            });
          };
          if(!img)return done();
          const started=Date.now();
          const settle=()=>{
            if((box?.classList.contains('art-ready')||Date.now()-started>3000)&&img.complete&&img.naturalWidth){
              return requestAnimationFrame(()=>requestAnimationFrame(done));
            }
            return setTimeout(settle,50);
          };
          if(img.complete&&img.naturalWidth)return settle();
          img.addEventListener('load',settle,{once:true});
          img.addEventListener('error',done,{once:true});
          setTimeout(done,3000);
        });
      })()`);
      assert(urCard.name===tc.name&&urCard.grade==='UR',`UR regression mismatch for ${tc.name}: ${JSON.stringify(urCard)}`);
      assert(urCard.loaded&&urCard.width===960&&urCard.height===1280,`UR art did not load for ${tc.name}: ${JSON.stringify(urCard)}`);
      assert(urCard.src.includes(`structures/`)||urCard.src.includes(`/protein-cards/`),`UR card ${tc.name} has no protein artwork: ${urCard.src}`);
      assert(urCard.ready&&urCard.canvasDisplay==='none',
        `UR placeholder still covers the protein for ${tc.name}: ${JSON.stringify(urCard)}`);
      assert(urCard.imageBlend==='normal',`UR protein is recoloured by a blend mode for ${tc.name}: ${JSON.stringify(urCard)}`);
      assert(urCard.fx&&[urCard.fxZ,urCard.canvasZ,urCard.beforeZ,urCard.afterZ].every(z=>Number(urCard.imageZ)>Number(z)),
        `UR atmosphere is not fully behind the protein for ${tc.name}: ${JSON.stringify(urCard)}`);
      assert(urCard.margins&&Object.values(urCard.margins).every(value=>value>=.09),
        `UR protein does not keep a safe margin for ${tc.name}: ${JSON.stringify(urCard.margins)}`);
      assert(urCard.hue&&urCard.hue2&&urCard.hue3,`UR palette is incomplete for ${tc.name}: ${JSON.stringify(urCard)}`);
      urPalettes.push(`${urCard.hue}/${urCard.hue2}/${urCard.hue3}`);
      const urShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      await fs.writeFile(path.join(ART,`smoke-ur-${tc.name}.png`),Buffer.from(urShot.data,'base64'));
    }
    assert(new Set(urPalettes).size===urPalettes.length,`UR cards share the same background palette: ${urPalettes.join(' | ')}`);

    await evaluate(`document.getElementById('resultBack').click()`);
    for(let i=0;i<60;i++){
      if(await evaluate(`document.body.dataset.screen==='binder'&&Boolean(document.querySelector('[data-person="2370"]'))`))break;
      await wait(100);
    }
    const rCard=await evaluate(`(()=>{
      document.querySelector('[data-person="2370"]').click();
      const img=document.querySelector('#personCard img.card-art');
      return new Promise(resolve=>{
        const done=()=>resolve({
          name:document.getElementById('personName')?.textContent,
          grade:document.querySelector('.name-grade')?.textContent,
          src:img?.getAttribute('src')||'',
          loaded:Boolean(img?.naturalWidth),
          width:img?.naturalWidth||0,
          height:img?.naturalHeight||0
        });
        if(!img)return done();
        if(img.complete)return done();
        img.addEventListener('load',done,{once:true});
        img.addEventListener('error',done,{once:true});
        setTimeout(done,3000);
      });
    })()`);
    assert(rCard.name==='evgS'&&rCard.grade==='SR',`evgS card mismatch: ${JSON.stringify(rCard)}`);
    assert(rCard.src.includes('structures/AF-P30855-F1.webp'),`R card is not using its exact AlphaFold model: ${JSON.stringify(rCard)}`);
    assert(rCard.loaded&&rCard.width===960&&rCard.height===1280,`R card art did not load: ${JSON.stringify(rCard)}`);
    const rShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-r-evgS-desktop.png'),Buffer.from(rShot.data,'base64'));

    await evaluate(clearCeremony);
    await wait(600);
    const pageErrors=await evaluate(`window.__smokeErrors||[]`);
    assert(!pageErrors.length,`page errors while loading structures: ${pageErrors.join(' | ')}`);
    await evaluate(`document.getElementById('binderButton').click()`);
    for(let i=0;i<60;i++){
      if(await evaluate(`document.body.dataset.screen==='binder'&&Boolean(document.getElementById('tierFilter'))`))break;
      await wait(100);
    }
    const nTile=await evaluate(`(()=>{
      const allTab=document.getElementById('allTab');
      if(allTab)allTab.click();
      const tierButton=document.querySelector('#tierFilter [data-tier="0"]');
      if(tierButton&&tierButton.getAttribute('aria-pressed')!=='true')tierButton.click();
      const tile=document.querySelector('[data-person="4200"]');
      return {
        found:Boolean(tile),
        screen:document.body.dataset.screen,
        tierPressed:tierButton?.getAttribute('aria-pressed'),
        tierCount:document.querySelectorAll('#binderList .binder-card').length,
        pager:document.getElementById('binderPager')?.innerText
      };
    })()`);
    if(!nTile.found)throw new Error('N card rpsF is not present in the binder: '+JSON.stringify(nTile));
    const nCard=await evaluate(`(()=>{
      const tile=document.querySelector('[data-person="4200"]');
      if(!tile)return Promise.resolve({present:false});
      tile.click();
      const img=document.querySelector('#personCard img.card-art');
      return new Promise(resolve=>{
        const done=()=>resolve({
          present:true,
          name:document.getElementById('personName')?.textContent,
          grade:document.querySelector('.name-grade')?.textContent,
          src:img?.getAttribute('src')||'',
          loaded:Boolean(img?.naturalWidth),
          width:img?.naturalWidth||0,
          height:img?.naturalHeight||0,
          generic:img?.dataset.generic==='true'
        });
        if(!img)return done();
        if(img.complete)return done();
        img.addEventListener('load',done,{once:true});
        img.addEventListener('error',done,{once:true});
        setTimeout(done,3000);
      });
    })()`);
    assert(nCard.present&&nCard.name==='rpsF'&&nCard.grade==='N',`N card mismatch: ${JSON.stringify(nCard)}`);
    assert(nCard.src.includes('structures/AF-P02358-F1.webp'),`N card is not using its own AlphaFold model: ${JSON.stringify(nCard)}`);
    assert(nCard.loaded&&nCard.width===960&&nCard.height===1280,`N card art did not load: ${JSON.stringify(nCard)}`);
    assert(!nCard.generic,'N card still uses the shared generic art');
    await wait(700);
    const nShot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await fs.writeFile(path.join(ART,'smoke-n-rpsF-desktop.png'),Buffer.from(nShot.data,'base64'));

    assert(!browserConsole.length,`console errors: ${browserConsole.join(' | ')}`);
    assert(!failedRequests.length,`failed network requests: ${failedRequests.map(item=>item.errorText).join(' | ')}`);
    console.log(JSON.stringify({home,atlas,mobileAtlas,draw:result,binder,mobile,srStructure:sr,highRarity:high,rStructure:rCard,nStructure:nCard,consoleErrors:browserConsole,failedRequests:failedRequests.length},null,2));
  }finally{
    cdp.close();
    child.kill('SIGTERM');
    await Promise.race([once(child,'exit').catch(()=>{}),wait(2000)]);
  }
}

await main();
