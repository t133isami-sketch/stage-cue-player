/* ブラウザE2Eテスト: タッチ端末（スマホ・タブレット）でのボタンの感度
 * 全ボタンのタップ領域（44px四方以上）／ボタンの上に重なる透明な要素が無い／1回のタップで確実に1回だけ反応（二重発火なし）／触れた瞬間の押下フィードバック。
 * 実行: node tests/e2e-touch.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const {chromium}=H;

async function mk(base,viewport,{files=[],project='タッチ班',cues=12}={}){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport,hasTouch:true,isMobile:true,acceptDownloads:true});
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  return {ctx,page,st,project};
}
async function open(t,n=12){
  await H.newProject(t.page,t.st,t.project);await H.openProject(t.page,t.st,t.project);
  const files=[];for(let i=0;i<n;i++)files.push({...FILES.png1,name:'IMG'+i+'.png'});
  files.push({...FILES.wav,name:'W1.wav'},{...FILES.wav,name:'W2.wav'});
  await t.page.setInputFiles('#fileIn',files);
  await t.page.waitForFunction(k=>document.querySelectorAll('#list-s .item').length>=k&&document.querySelectorAll('#list-a .item').length>=2,n,{timeout:20000});
  await t.page.waitForTimeout(300);
}
// 画面に出ている操作部品の大きさ（タップ領域）と、上に重なる要素
const SCAN=root=>{
  const out=[],seen=new Set();
  const bar=document.querySelector('.mainops'),barR=bar&&getComputedStyle(bar).position==='fixed'?bar.getBoundingClientRect():null;
  const sel='button,select,input:not([type=hidden]):not([type=file]),a[href],summary,[role=button]';
  const rootEl=root?document.querySelector(root):document;if(!rootEl)return [{name:'ROOT-MISSING:'+root,w:0,h:0}];
  for(const e of rootEl.querySelectorAll(sel)){
    if(seen.has(e))continue;seen.add(e);
    const cs=getComputedStyle(e);
    if(cs.display==='none'||cs.visibility==='hidden'||e.closest('[hidden]')||e.closest('#stage'))continue;
    if(!e.offsetParent&&cs.position!=='fixed')continue;
    let r=e.getBoundingClientRect();
    // チェックボックス等はラベル全体がタップ領域
    let target=e;
    if(e.type==='checkbox'||e.type==='radio'){const l=e.closest('label');if(l){target=l;r=l.getBoundingClientRect()}}
    if(r.width===0||r.height===0)continue;
    const name=(e.id?'#'+e.id:'')||(e.className&&typeof e.className==='string'?'.'+e.className.split(' ')[0]:'')||e.tagName;
    const label=(e.textContent||e.getAttribute('aria-label')||e.value||'').trim().slice(0,14);
    // 画面内に完全に入っていて、固定バーとも重ならないものは、中心の最前面が自分自身（か子孫）であること
    const cx=r.left+r.width/2,cy=r.top+r.height/2;
    const inView=r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;
    const underBar=barR&&!bar.contains(e)&&r.bottom>barR.top&&r.top<barR.bottom;
    let covered=null;
    if(inView&&!underBar){const top=document.elementFromPoint(cx,cy);if(!(top&&(target.contains(top)||top.contains(target)||(target.tagName==='LABEL'&&top.closest('label')===target))))covered=(top&&(top.id?'#'+top.id:top.tagName+'.'+String(top.className).split(' ')[0]))||'none'}
    out.push({name,label,w:Math.round(r.width),h:Math.round(r.height),disabled:!!e.disabled,covered,inView});
  }
  return out;
};
const small=(list,min=44)=>list.filter(x=>x.w<min||x.h<min);
const cov=list=>list.filter(x=>x.covered);

async function main(base){
  head('タッチ端末: すべてのボタンのタップ領域（44px四方以上）');
  for(const [w,h,nm] of [[390,844,'スマホ 390×844'],[360,740,'スマホ 360×740'],[768,1024,'タブレット縦 768×1024'],[1024,768,'タブレット横 1024×768']]){
    const t=await mk(base,{width:w,height:h});
    // ホーム画面
    await H.newProject(t.page,t.st,t.project); // 同名なので「同じ名前」の通知が出る。通知を閉じてから確認する
    await t.page.evaluate(()=>document.querySelectorAll('#toasts .toast button').forEach(b=>b.click()));
    let list=await t.page.evaluate(SCAN);
    check(`${nm}: ホーム画面の全ボタンが44px四方以上`,small(list).length===0,JSON.stringify(small(list)));
    await open(t);
    // 先頭・途中・末尾のスクロール位置すべてで
    for(const [pos,label] of [[0,'先頭'],[0.5,'途中'],[1,'末尾']]){
      await t.page.evaluate(p=>window.scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*p),pos);await t.page.evaluate(()=>document.querySelectorAll('#toasts .toast button').forEach(b=>b.click()));await t.page.waitForTimeout(250);
      list=await t.page.evaluate(SCAN);
      check(`${nm}: プロジェクト画面（${label}）の全ボタン・選択欄・スライダーが44px四方以上`,small(list).length===0,JSON.stringify(small(list)));
      check(`${nm}: プロジェクト画面（${label}）で、ボタンの上に透明な要素などが重なってタップを妨げていない`,cov(list).length===0,JSON.stringify(cov(list)));
    }
    check(`${nm}: 本番操作の主要ボタン（前へ／次へ）は「大きめ」（高さ52px以上）、メディア操作ボタン（動画2・音声3）は44px四方以上`,await t.page.evaluate(()=>['prev','go'].every(id=>document.getElementById(id).getBoundingClientRect().height>=52)&&['vRestart','vToggle','goA','aRestart','aToggle'].every(id=>{const r=document.getElementById(id).getBoundingClientRect();return r.height>=44&&r.width>=44})));
    // ダイアログ
    await t.page.evaluate(()=>window.scrollTo(0,0));
    await t.page.click('#exportBtn');await t.page.waitForSelector('#mdl .ex',{timeout:30000});await t.page.waitForTimeout(400);
    list=await t.page.evaluate(SCAN,'#mdl');
    check(`${nm}: 書き出しダイアログのボタンが44px四方以上で、重なりが無い`,small(list.filter(x=>true)).length===0&&cov(list).length===0,JSON.stringify(small(list).concat(cov(list))));
    await H.closeDlg(t.page);
    await t.page.setInputFiles('#fileIn',[{name:'x.txt',mimeType:'text/plain',buffer:Buffer.from('x')}]);
    await t.page.waitForSelector('#mdl .mc',{timeout:8000});await t.page.waitForTimeout(300);
    list=await t.page.evaluate(SCAN,'#mdl');
    check(`${nm}: お知らせダイアログのボタンが44px四方以上`,list.length>0&&small(list).length===0,JSON.stringify(small(list)));
    await t.page.click('#mdl .mc');
    await t.ctx.close();
  }
  head('タッチ端末: 1回のタップで確実に1回だけ反応する（二重発火・取りこぼしなし）');
  {
    const t=await mk(base,{width:390,height:844});await open(t,12);
    const p=t.page;
    const tap=async sel=>{const b=await p.evaluate(s=>{const e=document.querySelector(s);e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}},sel);await p.waitForTimeout(60);const r=await p.evaluate(s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}},sel);await p.touchscreen.tap(r.x,r.y)};
    const cur=()=>H.text(p,'#curName');
    const names=await p.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value));
    // 次へ（固定バー）: 10回タップ → ちょうど10進む
    let ok=true;const seen=[];
    for(let i=0;i<10;i++){await p.touchscreen.tap(...await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}));await p.waitForTimeout(140);seen.push(await cur())}
    check('「次へ」を10回タップすると、1回ごとにちょうど1つずつ進む（二重発火・取りこぼしなし）',seen.every((c,i)=>c===names[i]),seen.join(',')+' / 期待 '+names.slice(0,10).join(','));
    for(let i=0;i<4;i++){await p.touchscreen.tap(...await p.evaluate(()=>{const r=document.getElementById('prev').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}));await p.waitForTimeout(140)}
    check('「前へ」を4回タップすると、ちょうど4つ戻る',(await cur())===names[5],await cur());
    // 暗転トグル
    await tap('#black');await p.waitForTimeout(150);
    const b1=await p.evaluate(()=>document.getElementById('black').classList.contains('on'));
    await tap('#black');await p.waitForTimeout(150);
    const b2=await p.evaluate(()=>document.getElementById('black').classList.contains('on'));
    check('「暗転」ボタン: 1タップで暗転、もう1タップで解除（二重に切り替わらない）',b1&&!b2);
    // 音声: 再生→停止
    await p.touchscreen.tap(...await p.evaluate(()=>{const r=document.getElementById('goA').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}));
    await p.waitForTimeout(500);
    check('「音声を再生」を1タップで1番目の音声（W1）が選ばれる（二重に進んで2番目にならない）',(await H.text(p,'#aCurName'))==='W1'&&(await H.text(p,'#aNextName'))==='W2',await H.text(p,'#aCurName')+'/'+await H.text(p,'#aNextName'));
    await p.touchscreen.tap(...await p.evaluate(()=>{const r=document.getElementById('aToggle').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}));
    await p.waitForTimeout(300);
    // 一覧のボタン: ▶（ジャンプ）・↓（並べ替え）・特殊キュー追加
    await tap('#list-s .item:nth-child(3) .ops button:nth-of-type(1)');await p.waitForTimeout(300);
    check('キュー行の「▶」を1タップで、そのキューへジャンプする',(await cur())===names[2],await cur());
    await tap('#list-s .item:nth-child(1) .ops button:nth-of-type(3)');await p.waitForTimeout(500);
    check('キュー行の「↓」を1タップで、1つだけ下へ移動する',(await p.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].slice(0,3).map(i=>i.value))).join()===[names[1],names[0],names[2]].join());
    const n0=await H.itemCount(p,'s');
    await tap('[data-sp=none]');await p.waitForTimeout(400);
    check('「＋ 無表示」を1タップで、1件だけ追加される',(await H.itemCount(p,'s'))===n0+1);
    // 「ファイルを追加」: 1タップでファイル選択が1回だけ開く
    let choosers=0;p.on('filechooser',fc=>{choosers++;fc.setFiles([])});
    await tap('[data-add="s"]');await p.waitForTimeout(500);
    check('「ファイルを追加」を1タップで、ファイル選択が1回だけ開く',choosers===1,String(choosers));
    // 空の選択は案内ダイアログで知らせる（無反応にしない）。閉じてから続ける
    check('空の選択: 案内ダイアログが出る',await p.waitForFunction(()=>/ファイルを受け取れませんでした/.test((document.getElementById('mdl')||{}).textContent||''),null,{timeout:5000}).then(()=>true).catch(()=>false));
    await p.click('#mdl button:has-text("閉じる")');await p.waitForTimeout(300);
    // 削除: 1タップで1件だけ削除される（確認ダイアログはテストでは自動で「OK」される）
    await tap('#list-s .item:nth-child(1) .ops button:nth-of-type(4)');await p.waitForTimeout(800);
    check('「削除」を1タップで、確認のうえ1件だけ削除される（二重に開かない・複数削除されない）',(await H.itemCount(p,'s'))===n0&&(await p.evaluate(()=>!document.getElementById('mdl'))),String(await H.itemCount(p,'s')));
    // フェード選択（select）
    await p.evaluate(()=>window.scrollTo(0,0));
    check('ページエラー・コンソールエラーが無い（タップ）',t.st.errors.length===0,t.st.errors.join(' | '));
    await t.ctx.close();
  }

  head('タッチ端末: 触れた瞬間の押下フィードバック（指が触れた時点で即時に表示）');
  {
    const t=await mk(base,{width:390,height:844});await open(t,3);
    const p=t.page,cdp=await t.ctx.newCDPSession(p);
    const centerOf=async sel=>p.evaluate(s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}},sel);
    const probe=sel=>p.evaluate(s=>{const e=document.querySelector(s),cs=getComputedStyle(e);return {tr:cs.transform,f:cs.filter,sh:cs.boxShadow,cls:e.className}},sel);
    for(const [sel,nm] of [['#go','次へ'],['#prev','前へ'],['#goA','音声を再生'],['#list-s .item:nth-child(1) .ops button:nth-of-type(1)','▶'],['[data-sp=black]','＋ 黒画面'],['#exportBtn','書き出し']]){
      await p.evaluate(s=>document.querySelector(s).scrollIntoView({block:'center'}),sel);await p.waitForTimeout(150);
      const before=await probe(sel);
      const c=await centerOf(sel);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:c.x,y:c.y}]});
      await p.waitForTimeout(40); // 指が触れて40ms後（クリックはまだ発火していない）
      const during=await probe(sel);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await p.waitForTimeout(400);
      if(await p.$('#mdl .mc'))await H.closeDlg(p);
      const changed=during.tr!==before.tr||during.f!==before.f||during.sh!==before.sh;
      check(`「${nm}」: 指が触れた時点（40ms後）で、押された見た目（沈む・明るくなる）に即時に変わる`,changed,JSON.stringify({before:{tr:before.tr,f:before.f},during:{tr:during.tr,f:during.f}}));
    }
    check('触れている間に、ボタンの表示が消えたり動きすぎたりしない（沈み込みは数px以内）',await (async()=>{
      await p.evaluate(()=>document.getElementById('go').scrollIntoView({block:'center'}));await p.waitForTimeout(150);
      const c=await centerOf('#go'),r0=await p.evaluate(()=>document.getElementById('go').getBoundingClientRect().top);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:c.x,y:c.y}]});await p.waitForTimeout(150);
      const r1=await p.evaluate(()=>document.getElementById('go').getBoundingClientRect().top);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.waitForTimeout(300);
      return Math.abs(r1-r0)<=8;
    })());
    // 指がボタンの外へずれたら反応しない（誤タップ防止）。離して戻る
    check('ページエラー・コンソールエラーが無い（フィードバック）',t.st.errors.length===0,t.st.errors.join(' | '));
    await t.ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
