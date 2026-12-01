/* ブラウザE2Eテスト: 特殊キュー「無表示」（黒画面・白画面も）は、スクリーンに何も映さないという違いだけで、通常のキューと同じに扱われる
 * （位置として数える／次へ・前へで必ず止まる／前・今・次に出る／並べ替え・名前変更・削除・保存・書き出し・取り込み）。再現テスト。
 * 実行: node tests/e2e-none.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const fs=require('fs');

// キュー: 1 IMG-ALPHA / 2 無表示 / 3 PLAINPNG-two / 4 無表示 / 5 無表示 / 6 白画面 / 7 無表示（最後）
const SEQ=['IMG-ALPHA','無表示','PLAINPNG-two','無表示','無表示','白画面','無表示'];
async function build(base,opt={}){
  const ctx=await H.launch(H.tmpProfile(),{downloads:true,...(opt.launch||{})});
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await ctx.addInitScript(()=>{const oc=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)window.__dlName=this.download;return oc.apply(this,arguments)}});
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  await H.newProject(page,st,'無表示班');await H.openProject(page,st,'無表示班');
  await page.setInputFiles('#fileIn',[FILES.png1]);await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===1);
  for(const k of ['none']){await page.click(`[data-sp=${k}]`);await page.waitForFunction(n=>document.querySelectorAll('#list-s .item').length===n,2)}
  await page.setInputFiles('#fileIn',[FILES.png2]);await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===3);
  for(const [k,n] of [['none',4],['none',5],['white',6],['none',7]]){await page.click(`[data-sp=${k}]`);await page.waitForFunction(n=>document.querySelectorAll('#list-s .item').length===n,n)}
  return {ctx,page,st};
}
const state=page=>page.evaluate(()=>({cur:document.getElementById('curName').textContent,prev:document.getElementById('prevName').textContent,next:document.getElementById('nextName').textContent,
  marks:[...document.querySelectorAll('#list-s .item')].map(e=>e.classList.contains('current')).indexOf(true),nexts:[...document.querySelectorAll('#list-s .item')].map(e=>e.classList.contains('next')).indexOf(true),
  nums:[...document.querySelectorAll('#list-s .item .no')].map(e=>e.textContent).join(',')}));
const names=page=>page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value));
const out=pop=>pop.evaluate(()=>{const l=document.getElementById('layer'),m=l.querySelector('img,video'),d=l.querySelector(':scope>div');return {op:+getComputedStyle(l).opacity,n:l.children.length,tag:m?m.tagName:(d?'DIV':''),w:m?m.naturalWidth:0,bg:d?getComputedStyle(d).backgroundColor:''}});
// 出力画面の期待表示
const expectOut=(name,o)=>name==='IMG-ALPHA'?o.tag==='IMG'&&o.w===2&&o.op===1:name==='PLAINPNG-two'?o.tag==='IMG'&&o.op===1:name==='白画面'?o.bg==='rgb(255, 255, 255)'&&o.op===1:name==='無表示'?o.n===0&&o.op===1:name==='（暗転）'?o.n===0&&o.op===0:false;
const settle=(pop,name)=>pop.waitForFunction(n=>{const l=document.getElementById('layer'),op=+getComputedStyle(l).opacity,m=l.querySelector('img,video'),d=l.querySelector(':scope>div');
  if(n==='IMG-ALPHA'||n==='PLAINPNG-two')return m&&m.complete&&op===1;if(n==='白画面')return d&&getComputedStyle(d).backgroundColor==='rgb(255, 255, 255)'&&op===1;if(n==='無表示')return l.children.length===0&&op===1;return l.children.length===0&&op===0},name,{timeout:6000}).then(()=>true).catch(()=>false);

async function main(base){
  head('無表示: 通常キューと同じ扱い（次へ・前へで必ず止まる／位置として数える／前・今・次に出る）');
  for(const fade of ['0','0.5']){
    const {ctx,page,st}=await build(base);
    await page.selectOption('#fadeSel',fade);
    const pop=await H.openOutput(ctx,page);await pop.bringToFront();
    await page.bringToFront();await page.click('#startBtn');
    const tag=`フェード${fade==='0'?'なし':fade+'秒'}`;
    check(`${tag}: キュー一覧に無表示も1件ずつ数えられ、番号が連番（1〜7）`,(await state(page)).nums==='1,2,3,4,5,6,7'&&(await names(page)).join('|')===SEQ.join('|'));
    // 次へ（キー）: 全キューに必ず止まる
    let okAll=true;const lg=[];
    for(let i=0;i<SEQ.length;i++){
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(n=>document.getElementById('curName').textContent===n&&true,SEQ[i],{timeout:4000}).catch(()=>{});
      const s=await state(page);
      const ok=s.cur===SEQ[i]&&s.marks===i&&s.prev===(i>0?SEQ[i-1]:'（なし）')&&s.next===(i<SEQ.length-1?SEQ[i+1]:'（なし）');
      const o=await settle(pop,SEQ[i]);const so=await out(pop);
      const okOut=o&&expectOut(SEQ[i],so);
      lg.push(`${i+1}:${s.cur}${ok&&okOut?'✓':'✗'}`);okAll=okAll&&ok&&okOut;
      check(`${tag}: →キー ${i+1}回目で ${i+1}番目（${SEQ[i]}）に止まり、前・今・次の表示と出力画面も正しい`,ok&&okOut,JSON.stringify({s,so}));
    }
    // 前へ（キー）: 逆順にすべて止まる
    for(let i=SEQ.length-2;i>=0;i--){
      await page.keyboard.press('ArrowLeft');
      await page.waitForFunction(n=>document.getElementById('curName').textContent===n,SEQ[i],{timeout:4000}).catch(()=>{});
      const s=await state(page);const o=await settle(pop,SEQ[i]);const so=await out(pop);
      // 末尾の次で暗転(7回目の次)は別途。ここは最後(7)から戻る
      check(`${tag}: ←キーで ${i+1}番目（${SEQ[i]}）に止まる（飛ばさない）`,s.cur===SEQ[i]&&s.marks===i&&o&&expectOut(SEQ[i],so),JSON.stringify({s,so}));
    }
    await page.keyboard.press('ArrowLeft');
    check(`${tag}: 1番目から←で開始前（暗転）へ戻る`,(await state(page)).cur==='（暗転）'&&await settle(pop,'（暗転）'));
    // ボタン・出力画面の操作でも同じ
    await page.click('#go');await page.click('#go');
    check(`${tag}: 「次へ」ボタンで 1→2（無表示）に止まる`,(await state(page)).cur==='無表示'&&await settle(pop,'無表示'));
    await pop.bringToFront();await pop.mouse.click(300,300);
    check(`${tag}: 出力画面のクリックで 3番目（PLAINPNG-two）へ進む（無表示の次）`,await page.waitForFunction(()=>document.getElementById('curName').textContent==='PLAINPNG-two',null,{timeout:4000}).then(()=>true).catch(()=>false));
    await pop.mouse.click(300,300);
    check(`${tag}: 出力画面のクリックで 4番目（無表示）に止まる`,await page.waitForFunction(()=>document.getElementById('curName').textContent==='無表示',null,{timeout:4000}).then(()=>true).catch(()=>false));
    await pop.mouse.click(300,300,{button:'right'});
    check(`${tag}: 出力画面の右クリック（前へ）で 3番目へ戻る`,await page.waitForFunction(()=>document.getElementById('curName').textContent==='PLAINPNG-two',null,{timeout:4000}).then(()=>true).catch(()=>false));
    await page.bringToFront();await page.click('#prev');
    check(`${tag}: 「前へ」ボタンで 2番目（無表示）に止まる`,(await state(page)).cur==='無表示'&&(await state(page)).marks===1);
    // 連続した無表示（4番目→5番目）も1つずつ止まる
    await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');await page.waitForTimeout(150);
    await page.waitForFunction(()=>document.getElementById('curName').textContent==='無表示'&&[...document.querySelectorAll('#list-s .item')].findIndex(e=>e.classList.contains('current'))===3,null,{timeout:4000}).catch(()=>{});
    const a4=(await state(page)).marks;
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(200);
    const a5=(await state(page)).marks;
    check(`${tag}: 無表示が連続していても（4番目→5番目）1つずつ止まる`,a4===3&&a5===4,`${a4}→${a5}`);
    // 暗転→解除 は同じ無表示に戻る
    await page.keyboard.press('b');await page.waitForTimeout(300);await page.keyboard.press('b');await page.waitForTimeout(300);
    check(`${tag}: 無表示の表示中に暗転（B）→解除しても、同じ無表示（5番目）に戻る`,(await state(page)).marks===4&&await settle(pop,'無表示'));
    check(`${tag}: ページエラー・コンソールエラーが無い`,st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('無表示: 通常キューと同じ扱い（保存・再読み込み・並べ替え・名前変更・削除・書き出し／取り込み）');
  {
    const {ctx,page,st}=await build(base);
    // 保存・再読み込み
    await page.reload();await page.waitForSelector('#pgrid',{state:'attached'});
    await H.openProject(page,st,'無表示班');await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===7,null,{timeout:8000}).catch(()=>{});
    check('保存: 再読み込みしても無表示を含む7件が同じ順で残る',(await names(page)).join('|')===SEQ.join('|'),(await names(page)).join('|'));
    // 名前変更
    await page.fill('#list-s .item:nth-child(2) input','休憩（何も映さない）');await page.dispatchEvent('#list-s .item:nth-child(2) input','change');
    await page.waitForTimeout(300);
    await page.reload();await page.waitForSelector('#pgrid',{state:'attached'});await H.openProject(page,st,'無表示班');
    await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===7,null,{timeout:8000}).catch(()=>{});
    check('名前変更: 無表示キューの名前を変えられ、保存される',(await names(page))[1]==='休憩（何も映さない）',(await names(page)).join('|'));
    const pop=await H.openOutput(ctx,page);await pop.bringToFront();
    await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>document.getElementById('curName').textContent==='休憩（何も映さない）',null,{timeout:4000}).catch(()=>{});
    check('名前変更後の無表示が、今のキューとして名前つきで表示され、出力画面は何も映さない',(await state(page)).cur==='休憩（何も映さない）'&&await settle(pop,'無表示'));
    check('無表示のキュー表示中: プレビューに「無表示」と小さく表示される（映像は何も映さない）。暗転中とは区別される',await page.evaluate(()=>{const b=document.getElementById('pvBox');return b.classList.contains('none')&&!b.classList.contains('dark')&&getComputedStyle(document.getElementById('pvNone')).display!=='none'&&getComputedStyle(document.getElementById('pvDark')).display==='none'&&!document.querySelector('#pvLayer img,#pvLayer video')}));
    await page.click('#endBtn');
    // 並べ替え（↓）
    await page.click('#list-s .item:nth-child(2) .ops button:nth-of-type(3)');
    await page.waitForFunction(()=>document.querySelectorAll('#list-s .item input')[2].value==='休憩（何も映さない）',null,{timeout:4000}).catch(()=>{});
    check('並べ替え: 無表示キューも↓で動かせる（2→3番目）',(await names(page))[2]==='休憩（何も映さない）'&&(await names(page))[1]==='PLAINPNG-two');
    // 並べ替え後の移動
    await page.click('#startBtn');
    // 本番を終えると開始前に戻るので、再スタート後は1番目から数える（→2回で2番目 PLAINPNG-two）
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
    await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>document.getElementById('curName').textContent==='PLAINPNG-two',null,{timeout:4000}).catch(()=>{});
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>document.getElementById('curName').textContent==='休憩（何も映さない）',null,{timeout:4000}).catch(()=>{});
    check('並べ替え後も、3番目の無表示に必ず止まる',(await state(page)).cur==='休憩（何も映さない）'&&(await state(page)).marks===2);
    await page.click('#endBtn');
    // 削除
    await page.evaluate(()=>{});
    await page.click('#list-s .item:nth-child(3) .ops button:nth-of-type(4)');
    // 確認ダイアログは、テストの共通処理（H.wire）が自動で「OK」する
    await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===6,null,{timeout:6000}).catch(()=>{});
    check('削除: 無表示キューも通常キューと同じ手順で削除できる（7→6件）',(await H.itemCount(page,'s'))===6&&!(await names(page)).includes('休憩（何も映さない）'));
    // 書き出し → 取り込み（別の環境へ）
    await page.click('#exportBtn');await page.waitForSelector('#mdl .ex.keep',{timeout:60000});
    const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#mdl .ex[data-i="0"]')]);
    const buf=fs.readFileSync(await dl.path());
    check('書き出し: 無表示を含むプロジェクトを提出ファイルに書き出せる',buf.length>100&&(await H.dlgText(page)).includes('画面キュー 6件'),(await H.dlgText(page)).slice(0,200));
    await H.closeDlg(page);
    const expected=await names(page);
    await ctx.close();
    const B=await H.launch(H.tmpProfile(),{downloads:true});
    const pb=await B.newPage();const sb={};H.wire(pb,sb);
    await pb.goto(H.appUrl(base));await pb.waitForSelector('#pgrid',{state:'attached'});
    await pb.setInputFiles('#pkgIn',{name:'無表示班.zip',mimeType:'application/zip',buffer:buf});
    await pb.waitForFunction(()=>document.querySelectorAll('.pcard').length>=1,null,{timeout:30000}).catch(()=>{});
    if(await pb.$('#mdl .mc'))await H.closeDlg(pb).catch(()=>{});
    await pb.waitForFunction(()=>!document.getElementById('mdl'),null,{timeout:10000}).catch(()=>{});
    await H.openProject(pb,sb,'無表示班');
    await pb.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===6,null,{timeout:10000}).catch(()=>{});
    check('取り込み: 無表示を含む全キューが同じ順・同じ名前で取り込まれる',(await names(pb)).join('|')===expected.join('|'),(await names(pb)).join('|'));
    const pop2=await H.openOutput(B,pb);await pop2.bringToFront();
    await pb.bringToFront();await pb.click('#startBtn');
    let okI=true;const seen=[];
    for(let i=0;i<expected.length;i++){await pb.keyboard.press('ArrowRight');await pb.waitForFunction(n=>document.getElementById('curName').textContent===n,expected[i],{timeout:4000}).catch(()=>{});const c=await H.text(pb,'#curName');seen.push(c);okI=okI&&c===expected[i]}
    check('取り込み後も、無表示を含めて全キューに順番に止まる',okI,seen.join(' > '));
    check('ページエラー・コンソールエラーが無い（保存・書き出し・取り込み）',sb.errors.length===0&&st.errors.length===0,sb.errors.concat(st.errors).join(' | '));
    await B.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
