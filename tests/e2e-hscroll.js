/* ブラウザE2Eテスト: 横スクロール・横スライド（オーバースクロール）が一切起きない
 * 「はみ出しを隠して」ではなく、はみ出す要素そのものが無いことを、クリップを外した状態で確認する（長いプロジェクト名・長いファイル名・ダイアログ・通知を含む）。
 * 実行: node tests/e2e-hscroll.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const {chromium}=H;

const LONG='とても長いプロジェクト名とても長いプロジェクト名とても長い'+'A'.repeat(60);
async function mk(base,w,h,touch){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport:{width:w,height:h},hasTouch:touch,isMobile:touch,acceptDownloads:true});
  await ctx.addInitScript(()=>{try{window.showSaveFilePicker=undefined}catch(e){}});
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  return {ctx,page,st};
}
// クリップ（overflow の切り取り）を外した状態で、画面幅の外へはみ出している要素を探す
const SCAN=()=>{
  const st=document.createElement('style');st.id='__ov';st.textContent='html,body,#app{overflow:visible!important}';document.head.appendChild(st);
  const de=document.documentElement,cw=de.clientWidth;
  const bad=[...document.querySelectorAll('body *')].filter(e=>{
    const cs=getComputedStyle(e);if(cs.display==='none'||cs.visibility==='hidden')return false;
    if(e.closest('#stage'))return false; // 隠れた全画面表示（縮小して待機。下で別途確認）
    const r=e.getBoundingClientRect();return r.width>0&&(r.right>cw+0.5||r.left<-0.5);
  }).slice(0,6).map(e=>(e.id||String(e.className).split(' ')[0]||e.tagName)+':'+Math.round(e.getBoundingClientRect().left)+'..'+Math.round(e.getBoundingClientRect().right));
  const r={sw:de.scrollWidth,cw,bad,bsw:document.body.scrollWidth};
  st.remove();return r;
};
const slide=page=>page.evaluate(()=>{window.scrollTo(400,0);document.documentElement.scrollLeft=400;document.body.scrollLeft=400;const r={x:scrollX,dl:document.documentElement.scrollLeft,bl:document.body.scrollLeft,vx:window.visualViewport?Math.round(visualViewport.pageLeft):0};window.scrollTo(0,0);return r});

async function main(base){
  head('横にはみ出す要素が無い（クリップを外して確認）・横スライドできない');
  const sizes=[[320,640,true],[360,740,true],[390,844,true],[430,932,true],[600,900,true],[768,1024,true],[1024,768,true],[1366,768,false],[1920,1080,false]];
  for(const [w,h,touch] of sizes){
    const tag=`${w}×${h}${touch?'（タッチ）':''}`;
    const {ctx,page,st}=await mk(base,w,h,touch);
    await H.newProject(page,st,LONG);await H.newProject(page,st,'短い班');
    let r=await page.evaluate(SCAN);
    check(`${tag}: ホーム画面（長いプロジェクト名あり）: はみ出す要素が無い`,r.sw<=r.cw&&r.bad.length===0,JSON.stringify(r));
    // ホームでのドロップ通知
    await page.evaluate(()=>{const dt=new DataTransfer();dt.items.add(new File(['x'],'a.txt',{type:'text/plain'}));document.body.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}))});
    await page.waitForTimeout(250);
    r=await page.evaluate(SCAN);
    check(`${tag}: 通知（トースト）が出ていても、はみ出さない`,r.sw<=r.cw&&r.bad.length===0,JSON.stringify(r));
    await H.openProject(page,st,LONG);
    const files=[{...FILES.png1,name:'とても長いファイル名とても長いファイル名とても長い'+'x'.repeat(50)+'.png'},FILES.png2,{...FILES.wav,name:'LONGAUDIO'+'y'.repeat(70)+'.wav'}];
    await page.setInputFiles('#fileIn',files);await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length>=2,null,{timeout:15000}).catch(()=>{});await page.waitForTimeout(500);
    r=await page.evaluate(SCAN);
    check(`${tag}: プロジェクト画面（長いプロジェクト名・長いファイル名）: はみ出す要素が無い`,r.sw<=r.cw&&r.bad.length===0,JSON.stringify(r));
    // ダイアログ（書き出し完了。長い名前）
    await page.click('#exportBtn');await page.waitForSelector('#mdl .ex',{timeout:30000});await page.waitForTimeout(300);
    r=await page.evaluate(SCAN);
    check(`${tag}: ダイアログ（書き出し完了・長い名前）が開いていても、はみ出さない`,r.sw<=r.cw&&r.bad.length===0,JSON.stringify(r));
    await H.closeDlg(page);
    await page.setInputFiles('#fileIn',[{name:'未対応'+'z'.repeat(80)+'.txt',mimeType:'text/plain',buffer:Buffer.from('x')}]);
    await page.waitForSelector('#mdl .mc',{timeout:8000}).catch(()=>{});await page.waitForTimeout(300);
    r=await page.evaluate(SCAN);
    check(`${tag}: お知らせダイアログ（長いファイル名）が開いていても、はみ出さない`,r.sw<=r.cw&&r.bad.length===0,JSON.stringify(r));
    if(await page.$('#mdl .mc'))await H.closeDlg(page);
    if(!touch){
      await page.click('#startBtn');await page.waitForTimeout(300);
      r=await page.evaluate(SCAN);
      check(`${tag}: 本番モード中もはみ出さない`,r.sw<=r.cw&&r.bad.length===0,JSON.stringify(r));
      await page.evaluate(()=>document.querySelector('[data-add="a"]').click());await page.waitForTimeout(250);
      r=await page.evaluate(SCAN);
      check(`${tag}: 本番モード中に通知が出ていても、はみ出さない`,r.sw<=r.cw&&r.bad.length===0,JSON.stringify(r));
      await page.click('#endBtn');
    }
    // 横へスクロール・スライドできない
    const sl=await slide(page);
    check(`${tag}: 横へスクロールしようとしても位置が動かない（scrollTo／scrollLeft／ビジュアルビューポート）`,sl.x===0&&sl.dl===0&&sl.bl===0&&sl.vx===0,JSON.stringify(sl));
    const css=await page.evaluate(()=>({ox:getComputedStyle(document.documentElement).overscrollBehaviorX,ta:getComputedStyle(document.documentElement).touchAction,hov:getComputedStyle(document.documentElement).overflowX,bta:getComputedStyle(document.body).touchAction}));
    check(`${tag}: 横方向のオーバースクロール（引っ張り）を禁止し、タッチは縦のみ（overscroll-behavior-x:none／touch-action:pan-y）`,css.ox==='none'&&/pan-y/.test(css.ta)&&css.hov==='hidden',JSON.stringify(css));
    check(`${tag}: 待機中の全画面表示（ステージ）が画面より大きくならない（縮小して待機）`,await page.evaluate(()=>{const s=document.getElementById('stage').getBoundingClientRect();return s.width<=innerWidth+0.5&&s.left>=-0.5&&s.right<=innerWidth+0.5}));
    if(touch){
      // 実際の横スワイプ（タッチ）でも動かない
      const cdp=await ctx.newCDPSession(page);
      await page.evaluate(()=>window.scrollTo(0,0));
      await cdp.send('Input.synthesizeScrollGesture',{x:Math.round(w/2),y:Math.round(h/2),xDistance:-Math.round(w*0.6),yDistance:0,gestureSourceType:'touch',speed:1200}).catch(()=>{});
      await page.waitForTimeout(400);
      const sw=await page.evaluate(()=>({x:scrollX,vx:window.visualViewport?Math.round(visualViewport.pageLeft):0}));
      check(`${tag}: 横方向のスワイプ（タッチ）をしても、ページが横へ動かない`,sw.x===0&&sw.vx===0,JSON.stringify(sw));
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
