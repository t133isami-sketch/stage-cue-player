/* ブラウザE2Eテスト（Playwright + Chromium）レイアウト: 横にはみ出さない・枠内スクロールを作らない・一般的なウィンドウサイズで収まる・スマホ幅が壊れない
 * 実行: node tests/e2e-layout.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const {chromium}=H;

async function boot(base,viewport,opt={}){
  // 本物のブラウザ同様、縦スクロールバーを出す（ヘッドレス既定は非表示で、横幅の見積りが甘くなる）
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport,hasTouch:!!opt.touch,isMobile:!!opt.touch});
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  await H.newProject(page,st,'配置検証班');await H.openProject(page,st,'配置検証班');
  const files=[];for(let i=0;i<12;i++)files.push({...FILES.png1,name:'IMG'+i+'.png'});
  files.push({...FILES.wav,name:'W1.wav'},{...FILES.wav,name:'W2.wav'},{...FILES.wav,name:'W3.wav'});
  await page.setInputFiles('#fileIn',files);
  await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length>=12&&document.querySelectorAll('#list-a .item').length>=3,null,{timeout:20000}).catch(()=>{});
  await page.waitForTimeout(400);
  return {ctx,page,st};
}
// 横にはみ出している要素（表示中・位置固定でないもの）と、横にスクロールできるか
const measure=page=>page.evaluate(()=>{
  const de=document.documentElement,cw=de.clientWidth;
  const out=[...document.querySelectorAll('body *')].filter(e=>{
    if(!e.offsetParent&&getComputedStyle(e).position!=='fixed')return false;
    if(e.closest('#stage,#liveFrame,#toasts,#mdl'))return false;
    const r=e.getBoundingClientRect();return r.width>0&&r.right>cw+1;
  }).slice(0,6).map(e=>(e.id||e.className||e.tagName)+':'+Math.round(e.getBoundingClientRect().right));
  window.scrollTo(300,0);const sx=window.scrollX;window.scrollTo(0,0);
  const inner=[...document.querySelectorAll('.list,.left,.right,main,section,header')].filter(e=>e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).overflowX!=='visible').map(e=>e.id||e.className||e.tagName);
  const R=s=>{const e=document.querySelector(s);if(!e||!e.offsetParent)return null;const b=e.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom}};
  const lists=['#list-s','#list-a'].map(s=>{const e=document.querySelector(s),cs=getComputedStyle(e);return {id:s,clipped:e.scrollHeight>e.clientHeight+1,ov:cs.overflowY,h:Math.round(e.getBoundingClientRect().height),n:e.children.length}});
  const inputMin=Math.min(...[...document.querySelectorAll('#list-s .item input')].map(i=>i.getBoundingClientRect().width));
  const right=document.querySelector('.right');
  return {docW:de.scrollWidth,cw,iw:innerWidth,ih:innerHeight,sx,out,inner,lists,inputMin,
    rightInner:right.scrollHeight>right.clientHeight+1,rightB:R('.right').b,
    ctl:Object.fromEntries(['#go','#goA','#prev','#black','#aToggle','#vToggle','#startBtn','#openOut','#stageBtn','#fadeSel','#pvBox','#curName'].map(s=>[s,R(s)]))};
});

async function main(base){
  head('レイアウト（PC）: 横スクロールなし・枠内スクロールなし・主要サイズで収まる');
  const sizes=[[1920,1080],[1536,864],[1366,768],[1280,720],[1100,700],[1000,700],[920,700],[800,600]];
  const {ctx,page,st}=await boot(base,{width:1366,height:768});
  for(const [w,h] of sizes){
    await page.setViewportSize({width:w,height:h});await page.waitForTimeout(250);
    const m=await measure(page);const tag=`${w}×${h}`;
    check(`${tag}: ページが横にはみ出さない（横スクロール幅=表示幅、右端の切れなし）`,m.docW<=m.cw&&m.out.length===0,JSON.stringify({docW:m.docW,cw:m.cw,out:m.out}));
    check(`${tag}: 横にスクロール・スライドできない`,m.sx===0&&m.inner.length===0,JSON.stringify({sx:m.sx,inner:m.inner}));
    check(`${tag}: キュー一覧は枠内スクロールにならず、全キューが一気に見える（画面12件・音声3件）`,m.lists.every(l=>!l.clipped&&l.ov==='visible')&&m.lists[0].n===12&&m.lists[1].n===3,JSON.stringify(m.lists));
    check(`${tag}: キュー名の入力欄が潰れない（幅80px以上）`,m.inputMin>=80,String(m.inputMin));
    if(w>900){
      check(`${tag}: スタート・出力画面・ステージ表示のボタンが右端で切れずに見える`,['#startBtn','#openOut','#stageBtn'].every(s=>m.ctl[s]&&m.ctl[s].r<=m.cw&&m.ctl[s].l>=0),JSON.stringify([m.ctl['#startBtn'],m.ctl['#openOut']]));
      check(`${tag}: 右カラム（本番操作）が右端で切れない`,m.out.length===0);
    }
  }
  // 一般的なウィンドウサイズでは、本番操作がスクロールなしで全部見える
  for(const [w,h] of [[1920,1080],[1536,864],[1366,768]]){
    await page.setViewportSize({width:w,height:h});await page.waitForTimeout(250);
    await page.evaluate(()=>window.scrollTo(0,0));
    const m=await measure(page);const tag=`${w}×${h}`;
    check(`${tag}: 本番操作（次へ・音声・前へ・暗転・音声停止・プレビュー・今の画面）が、スクロールなしで画面内に収まる`,
      !m.rightInner&&['#go','#goA','#prev','#black','#aToggle','#vToggle','#pvBox','#curName'].every(s=>m.ctl[s]&&m.ctl[s].b<=m.ih&&m.ctl[s].t>=0),JSON.stringify({ih:m.ih,rightB:m.rightB,aToggle:m.ctl['#aToggle']}));
    check(`${tag}: 本番操作の欄の中でスクロールしない（枠内スクロールなし）`,!m.rightInner);
  }
  // 一覧が長くなったら欄が縦に伸び、ページ全体が縦に伸びる（本番操作は画面に付いてくる）
  await page.setViewportSize({width:1366,height:768});await page.waitForTimeout(250);
  const g=await page.evaluate(()=>{const l=document.getElementById('list-s');return {h:l.getBoundingClientRect().height,sh:l.scrollHeight,doc:document.documentElement.scrollHeight,ih:innerHeight}});
  check('キューが増えると一覧の欄そのものが縦に伸び（12件で画面の高さを超える）、ページ全体で縦スクロールする',g.h>=g.sh-1&&g.h>g.ih&&g.doc>g.ih,JSON.stringify(g));
  await page.evaluate(()=>window.scrollTo(0,600));await page.waitForTimeout(200);
  const sticky=await page.evaluate(()=>{const b=document.querySelector('.right').getBoundingClientRect();return {t:b.top,b:b.bottom,ih:innerHeight}});
  check('縦にスクロールしても、右の本番操作は画面内に残る（付いてくる）',sticky.t>=0&&sticky.t<=40,JSON.stringify(sticky));
  // 本番モード（赤いバーあり）でも、主要サイズで本番操作・シークバー・停止ボタンがスクロールなしで画面内に収まる
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.click('#startBtn');await page.waitForTimeout(300);
  for(const [w,h] of [[1920,1080],[1536,864],[1366,768]]){
    await page.setViewportSize({width:w,height:h});await page.waitForTimeout(250);
    const q=await page.evaluate(()=>{const r=s=>{const b=document.querySelector(s).getBoundingClientRect();return {t:b.top,b:b.bottom}};const right=document.querySelector('.right');return {ih:innerHeight,rightInner:right.scrollHeight>right.clientHeight+1,ids:['#go','#goA','#aToggle','#vToggle','#prev','#black','#pvBox','#vSeek','#aSeek','#curName'].map(s=>[s,r(s)])}});
    check(`本番モード中 ${w}×${h}: 本番操作・停止ボタン・シークバー・今の画面がスクロールなしで画面内に収まる`,!q.rightInner&&q.ids.every(([s,r])=>r.t>=0&&r.b<=q.ih),JSON.stringify({ih:q.ih,over:q.ids.filter(([s,r])=>r.b>q.ih||r.t<0)}));
  }
  await page.setViewportSize({width:1366,height:768});await page.waitForTimeout(200);
  // 本番モード中も横にはみ出さない
  await page.evaluate(()=>window.scrollTo(0,0));await page.waitForTimeout(300);
  const live=await measure(page);
  check('本番モード中も横にはみ出さない・横スクロールできない',live.docW<=live.cw&&live.out.length===0&&live.sx===0,JSON.stringify({docW:live.docW,cw:live.cw,out:live.out}));
  check('ページエラー・コンソールエラーが無い（PC）',st.errors.length===0,st.errors.join(' | '));
  await ctx.close();

  head('レイアウト（スマホ幅・タッチ端末）: 崩れない・3ボタンは出さない');
  for(const [w,h] of [[390,844],[360,740],[600,900]]){
    const t=await boot(base,{width:w,height:h},{touch:true});
    await t.page.waitForTimeout(300);
    const m=await measure(t.page);const tag=`${w}×${h}（タッチ）`;
    check(`${tag}: 横にはみ出さない・横スクロールできない`,m.docW<=m.cw&&m.out.length===0&&m.sx===0,JSON.stringify({docW:m.docW,cw:m.cw,out:m.out,sx:m.sx}));
    check(`${tag}: キュー一覧は枠内スクロールにならず全件並ぶ`,m.lists.every(l=>!l.clipped&&l.ov==='visible')&&m.lists[0].n===12,JSON.stringify(m.lists));
    check(`${tag}: 出力画面・ステージ表示・スタートの3ボタンを出さない`,m.ctl['#openOut']===null&&m.ctl['#stageBtn']===null&&m.ctl['#startBtn']===null);
    check(`${tag}: 次へ・前へ・暗転のボタンが幅に収まる`,['#go','#prev','#black'].every(s=>m.ctl[s]&&m.ctl[s].l>=0&&m.ctl[s].r<=m.cw),JSON.stringify(m.ctl['#go']));
    check(`${tag}: ページエラーが無い`,t.st.errors.length===0,t.st.errors.join(' | '));
    await t.ctx.close();
  }
  // PC版でも幅の狭いウィンドウ（スマホ幅）で崩れない
  const n=await boot(base,{width:420,height:800});
  const mn=await measure(n.page);
  check('420px幅（PCブラウザの狭いウィンドウ）: 横にはみ出さない・横スクロールできない',mn.docW<=mn.cw&&mn.out.length===0&&mn.sx===0,JSON.stringify({docW:mn.docW,cw:mn.cw,out:mn.out}));
  await n.ctx.close();
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
