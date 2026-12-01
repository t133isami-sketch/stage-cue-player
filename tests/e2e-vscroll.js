/* ブラウザE2Eテスト: ページがコンテンツの範囲を超えてスクロール・スライド（オーバースクロール）できない（縦も横も）
 * 余分な余白側へ動かないこと（コンテンツの下に余白が残らない／コンテンツが画面に収まるときはスクロールしない）を、PC幅・スマホ幅で確認する。
 * 実行: node tests/e2e-vscroll.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const {chromium}=H;

async function mk(base,w,h,touch){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport:{width:w,height:h},hasTouch:touch,isMobile:touch});
  await ctx.addInitScript(()=>{try{window.showSaveFilePicker=undefined}catch(e){}});
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  return {ctx,page,st};
}
// 最後までスクロールしたときの、コンテンツ下端と文書の高さの差（余白）。固定表示の要素・その中身は除く
const MEASURE=()=>{
  const de=document.documentElement;
  window.scrollTo(0,1e7);window.scrollTo(1e7,0);
  const out={sx:scrollX,sy:Math.round(scrollY),sh:de.scrollHeight,sw:de.scrollWidth,ih:innerHeight,iw:innerWidth,cw:de.clientWidth};
  window.scrollTo(0,1e7);
  out.maxY=Math.round(scrollY);
  let mb=0;
  for(const e of document.querySelectorAll('.hwrap,.pcard,.pnew,header,#liveBar,.left>section,main>.right,.left')){
    const cs=getComputedStyle(e);if(cs.display==='none'||cs.visibility==='hidden')continue;
    if(e.closest('.mainops')||getComputedStyle(e).position==='fixed')continue;
    const r=e.getBoundingClientRect();if(r.height===0)continue;
    // 縦スクロール中の sticky の右欄は、本来の位置ではなく文書内の高さで測る
    const b=getComputedStyle(e).position==='sticky'?(e.offsetTop+e.offsetHeight+(e.offsetParent?e.offsetParent.getBoundingClientRect().top+scrollY:0)):r.bottom+scrollY;
    if(b>mb)mb=b;
  }
  out.contentBottom=Math.round(mb);out.blank=Math.round(de.scrollHeight-mb);
  const bar=document.querySelector('.mainops');out.bar=bar&&getComputedStyle(bar).position==='fixed'?Math.round(bar.getBoundingClientRect().height):0;
  window.scrollTo(0,0);
  return out;
};

async function main(base){
  head('ページがコンテンツの範囲を超えてスクロール・スライドできない（縦・横）');
  const sizes=[[1920,1080,false],[1366,768,false],[1024,768,true],[390,844,true],[360,740,true]];
  for(const [w,h,touch] of sizes){
    const tag=`${w}×${h}${touch?'（タッチ）':''}`;
    const {ctx,page,st}=await mk(base,w,h,touch);
    // 1) ホーム（プロジェクトなし）: コンテンツは画面に収まる → 一切スクロールできない（表示直後のアニメーション中も）
    let m=await page.evaluate(MEASURE);
    check(`${tag}: ホーム（空）: 画面に収まるので縦にも横にもスクロールできない（表示直後）`,m.maxY===0&&m.sx===0&&m.sh<=m.ih&&m.sw<=m.cw,JSON.stringify(m));
    await page.waitForTimeout(600);
    m=await page.evaluate(MEASURE);
    check(`${tag}: ホーム（空）: アニメーションが終わった後もスクロールできない`,m.maxY===0&&m.sh<=m.ih,JSON.stringify(m));
    await H.newProject(page,st,'班A');
    m=await page.evaluate(MEASURE);
    check(`${tag}: ホーム（1班）: 表示直後もスクロールできない（画面外の余白側へ動かない）`,m.maxY===0&&m.sx===0&&m.sh<=m.ih,JSON.stringify(m));
    await H.openProject(page,st,'班A');
    // 2) プロジェクト画面（キュー少）
    m=await page.evaluate(MEASURE);
    const allow=m.bar?m.bar+30:26; // 固定バーがあるときは、バーに隠れない分の余白（80px）＋メイン領域の余白まで // 下の余白（メイン領域の余白＋固定バーの高さ）まで
    check(`${tag}: プロジェクト画面（空）: 画面に収まるときはスクロールできず、スクロールできるときも下に余分な余白が無い（余白${m.blank}px・許容${allow}px）`,(m.maxY===0||m.blank<=allow)&&m.sx===0,JSON.stringify(m));
    if(!(m.sh>m.ih)||true)check(`${tag}: プロジェクト画面（空）: 横へは動かない`,m.sx===0&&m.sw<=m.cw,JSON.stringify(m));
    const files=Array.from({length:14},(_,i)=>({...FILES.png1,name:'IMG'+i+'.png'})).concat([FILES.wav,{...FILES.wav,name:'W2.wav'}]);
    await page.setInputFiles('#fileIn',files);await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length>=14,null,{timeout:20000}).catch(()=>{});await page.waitForTimeout(700);
    m=await page.evaluate(MEASURE);
    check(`${tag}: プロジェクト画面（キュー14件）: 最後までスクロールしても、コンテンツの下に余分な余白が無い（余白${m.blank}px・許容${allow}px）`,m.blank<=allow&&m.sh>m.ih,JSON.stringify(m));
    check(`${tag}: プロジェクト画面（キュー14件）: スクロール量は文書の高さを超えない（最大 ${m.sh-m.ih}px）`,m.maxY<=m.sh-m.ih&&m.maxY>=m.sh-m.ih-1,JSON.stringify(m));
    // 3) 本番モード中（PC）
    if(!touch){
      await page.click('#startBtn');await page.waitForTimeout(400);
      m=await page.evaluate(MEASURE);
      check(`${tag}: 本番モード中: 最後までスクロールしても余分な余白が無い（余白${m.blank}px）`,m.blank<=allow&&m.sx===0,JSON.stringify(m));
      await page.click('#endBtn');
    }
    // 4) ダイアログを開閉したあとも、余白が増えない
    await page.click('#exportBtn');await page.waitForSelector('#mdl .ex',{timeout:30000});await H.closeDlg(page);await page.waitForTimeout(300);
    m=await page.evaluate(MEASURE);
    check(`${tag}: ダイアログを開閉したあとも、余分な余白が無い`,m.blank<=allow&&m.sx===0,JSON.stringify(m));
    // 5) 設定
    const css=await page.evaluate(()=>({h:getComputedStyle(document.documentElement).overscrollBehavior,b:getComputedStyle(document.body).overscrollBehavior}));
    check(`${tag}: 縦・横どちらのオーバースクロール（端を超える引っ張り・連鎖）も禁止（overscroll-behavior: none）`,/none/.test(css.h)&&/none/.test(css.b),JSON.stringify(css));
    if(touch){
      // 実際のスワイプ（下端を超えて上へ引く／上端を超えて下へ引く／横）でも、範囲を超えない
      const cdp=await ctx.newCDPSession(page);
      const info=async()=>page.evaluate(()=>({y:Math.round(scrollY),x:scrollX,max:document.documentElement.scrollHeight-innerHeight,vy:Math.round(visualViewport.pageTop),vx:Math.round(visualViewport.pageLeft),sc:visualViewport.scale}));
      for(const [dy,nm] of [[-6000,'下へ（下端を超えて）'],[6000,'上へ（上端を超えて）']]){
        await cdp.send('Input.synthesizeScrollGesture',{x:Math.round(w/2),y:Math.round(h/2),xDistance:0,yDistance:dy,gestureSourceType:'touch',speed:4000}).catch(()=>{});
        await page.waitForTimeout(500);
        const i=await info();
        check(`${tag}: スワイプで${nm}スクロールしても、範囲（0〜${i.max}px）を超えない・横へも動かない`,i.y>=0&&i.y<=i.max&&i.x===0&&i.vx===0&&i.vy>=0&&i.vy<=i.max+1,JSON.stringify(i));
      }
      await cdp.send('Input.synthesizeScrollGesture',{x:Math.round(w/2),y:Math.round(h/2),xDistance:-Math.round(w*0.8),yDistance:-Math.round(h*0.3),gestureSourceType:'touch',speed:1500}).catch(()=>{});
      await page.waitForTimeout(400);
      const j=await info();
      check(`${tag}: 斜めにスワイプしても、横へは動かない`,j.x===0&&j.vx===0,JSON.stringify(j));
    }
    check(`${tag}: ページエラー・コンソールエラーが無い`,st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
