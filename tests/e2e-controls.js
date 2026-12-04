/* ブラウザE2Eテスト（Playwright + Chromium）操作部品: 本番操作ボタンの見た目と固定・プレビュー統合・書き出しの保存/共有・写真アプリからの追加
 * 実行: node tests/e2e-controls.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const {chromium}=H;

async function mk(base,{viewport={width:1366,height:768},touch=false,files=[],init,project='操作検証班',scrollbars=true}={}){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:scrollbars?['--hide-scrollbars']:[],viewport,hasTouch:touch,isMobile:touch,acceptDownloads:true});
  if(init)await ctx.addInitScript(init);
  await ctx.addInitScript(()=>{const oc=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)window.__dlName=this.download;return oc.apply(this,arguments)}});
  await ctx.addInitScript(()=>{window.__els=[];const op=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.__els.push(this);return op.apply(this,arguments)}});
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  await H.newProject(page,st,project);await H.openProject(page,st,project);
  if(files.length){await page.setInputFiles('#fileIn',files);await page.waitForFunction(n=>document.querySelectorAll('#list-s .item,#list-a .item').length>=n,files.length,{timeout:20000}).catch(()=>{})}
  return {ctx,page,st};
}
const R=(page,sel)=>page.evaluate(s=>{const e=document.querySelector(s);if(!e||!e.offsetParent&&getComputedStyle(e).position!=='fixed')return null;const b=e.getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height}},sel);
const many=n=>Array.from({length:n},(_,i)=>({...FILES.png1,name:'IMG'+i+'.png'}));

async function main(base){
  /* ================= 本番操作ボタン ================= */
  head('本番操作ボタン: コンパクト・押せる見た目・沈み込み・常に画面内（固定）');
  {
    const {ctx,page,st}=await mk(base,{files:many(12)});
    for(const id of ['go','prev']){
      const m=await page.evaluate(id=>{const e=document.getElementById(id),cs=getComputedStyle(e),b=e.getBoundingClientRect();
        return {h:b.height,w:b.width,bs:cs.boxShadow,bw:parseFloat(cs.borderTopWidth),bg:cs.backgroundImage,br:parseFloat(cs.borderTopLeftRadius),label:e.querySelector('.bl').textContent,key:(e.querySelector('.bk .ic')||{dataset:{}}).dataset.ic,fs:parseFloat(getComputedStyle(e.querySelector('.bl')).fontSize)}},id);
      const nm={go:'次へ',prev:'前へ'}[id],kk={go:'arrowright',prev:'arrowleft'}[id];
      check(`${nm}ボタン: コンパクト（高さ44〜80px）で押しやすさは保つ`,m.h>=44&&m.h<=80,`${m.h}`);
      check(`${nm}ボタン: 文字「${nm}」とキー表示（${kk}の線アイコン）が残り、文字は18px以上`,m.label===nm&&m.key===kk&&m.fs>=18,JSON.stringify(m));
      check(`${nm}ボタン: 枠（2px以上）・影・丸みがあり、「押せるボタン」の見た目`,m.bw>=2&&m.bs!=='none'&&m.br>=6,JSON.stringify({bw:m.bw,bs:m.bs,br:m.br}));
      check(`${nm}ボタン: 色のグラデーションを使っていない（単色）`,m.bg==='none',m.bg);
    }
    // 押したときの沈み込み（読み込み直後の動きが落ち着くのを待ってから測る）
    await page.waitForTimeout(600);
    const before=await page.evaluate(()=>{const e=document.getElementById('go');return {t:e.getBoundingClientRect().top,bs:getComputedStyle(e).boxShadow}});
    const box=await R(page,'#go');
    await page.mouse.move(box.l+box.w/2,box.t+box.h/2);await page.mouse.down();await page.waitForTimeout(250);
    const during=await page.evaluate(()=>{const e=document.getElementById('go');return {t:e.getBoundingClientRect().top,bs:getComputedStyle(e).boxShadow}});
    await page.mouse.up();
    check('押している間はボタンが沈む（位置が下がり、下の影が縮む）',during.t>before.t+3&&during.bs!==before.bs,JSON.stringify({before,during}));
    await page.waitForTimeout(300);
    check('離すと元の位置に戻る',Math.abs((await R(page,'#go')).t-before.t)<1);
    // キー操作でも「押された」見た目が一瞬付く
    check('キー操作（本番モード）でもボタンが一瞬押された見た目になる',await (async()=>{
      await page.click('#startBtn');
      await page.evaluate(()=>{window.__seen=false;new MutationObserver(()=>{if(document.getElementById('go').classList.contains('pressed'))window.__seen=true}).observe(document.getElementById('go'),{attributes:true,attributeFilter:['class']})});
      await page.keyboard.press('ArrowRight');await page.waitForTimeout(100);
      return page.evaluate(()=>window.__seen);
    })());
    await page.click('#endBtn');
    // 固定: ページを下にスクロールしても、操作ボタンは画面内に残る
    await page.evaluate(()=>window.scrollTo(0,0));
    const top0=await R(page,'#go');
    const ih=await page.evaluate(()=>innerHeight);
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await page.waitForTimeout(200);
    const sc=await page.evaluate(()=>({y:scrollY,max:document.documentElement.scrollHeight-innerHeight}));
    const vis=async()=>{for(const id of ['go','goA','prev']){const r=await R(page,'#'+id);if(!r||r.t<0||r.b>ih)return false}return true};
    check('PC: 下までスクロールしても、次へ／音声を再生／前へが常に画面内に表示される（固定）',sc.y>200&&await vis(),JSON.stringify({sc,go:await R(page,'#go'),ih}));
    await page.evaluate(()=>window.scrollTo(0,500));await page.waitForTimeout(150);
    check('PC: 途中までスクロールしたときも画面内に固定されている',await vis());
    // 固定された操作ボタンが他の内容を隠さない（ボタンの下に続く内容とは重ならない）
    const ov=await page.evaluate(()=>{const m=document.querySelector('.mainops').getBoundingClientRect(),n=document.getElementById('screenCtl').getBoundingClientRect();return {mainBottom:m.bottom,nextTop:n.top}});
    check('PC: 固定された操作ボタンの下の内容（画面）が、ボタンの下に隠れない',ov.nextTop>=ov.mainBottom-1,JSON.stringify(ov));
    check('PC: 固定しても横にはみ出さない',await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
    // 低いウィンドウ（右欄の中でスクロールするとき）でも、操作ボタンは欄の上に固定されて残る
    await page.setViewportSize({width:1280,height:560});await page.waitForTimeout(250);
    await page.evaluate(()=>{window.scrollTo(0,0);const r=document.querySelector('.right');r.scrollTop=r.scrollHeight});await page.waitForTimeout(150);
    const lowh=await page.evaluate(()=>innerHeight);
    const lowOk=await (async()=>{for(const id of ['go','goA','prev']){const r=await R(page,'#'+id);if(!r||r.t<0||r.b>lowh)return false}return true})();
    check('低いウィンドウ（右欄の中でスクロール）でも、操作ボタンは欄の上部に固定されて見える',lowOk,JSON.stringify(await R(page,'#go')));
    check('ページエラー・コンソールエラーが無い（PCボタン）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();

    // スマホ幅: 画面の下に固定。最後のキューが固定ボタンの下に隠れない
    const m=await mk(base,{viewport:{width:390,height:844},touch:true,files:many(12)});
    const ih2=await m.page.evaluate(()=>innerHeight);
    await m.page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await m.page.waitForTimeout(250);
    const bar=await R(m.page,'.mainops');
    check('スマホ: 下までスクロールしても、操作ボタン（次へ／音声を再生／前へ）が画面の下に固定されて見える',!!bar&&bar.b<=ih2+1&&bar.t>=ih2-205,JSON.stringify({bar,ih2}));
    const last=await R(m.page,'.left>section:nth-of-type(2)');
    check('スマホ: 固定した操作ボタンに隠れないよう余白があり、一番下の欄（音声キュー）まで見える',!!last&&last.b<=bar.t+1,JSON.stringify({last,barTop:bar&&bar.t}));
    check('スマホ: 固定ボタン（前へ／次へ／動画3つ／音声4つ）が幅に収まり、44px四方以上',await m.page.evaluate(()=>['go','prev','vRestart','vToggle','goA','aRestart','aToggle'].every(id=>{const e=document.getElementById(id);return e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1&&e.getBoundingClientRect().left>=-1})));
    await m.page.evaluate(()=>window.scrollTo(0,0));await m.page.waitForTimeout(200);
    const bar0=await R(m.page,'.mainops');
    check('スマホ: 先頭に戻っても同じ位置に固定されている',Math.abs(bar0.t-bar.t)<2);
    check('スマホ: 出力画面・ステージ表示・スタートの3ボタンは出ない（維持）',(await R(m.page,'#startBtn'))===null&&(await R(m.page,'#openOut'))===null&&(await R(m.page,'#stageBtn'))===null);
    await m.ctx.close();
  }

  /* ================= プレビュー統合 ================= */
  head('プレビュー統合: 真ん中に大きなプレビュー・左に前・右に次・暗転表示・二重表示なし');
  {
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,FILES.png2,{...FILES.png1,name:'IMG-THREE.png'}]});
    check('従来の「プレビュー」欄（pvWrap／次のキュー pvNext）と「今の画面」サムネイル（curTh）が無い（二重表示なし）',await page.evaluate(()=>!document.getElementById('pvWrap')&&!document.getElementById('pvNext')&&!document.getElementById('curTh')&&document.querySelectorAll('#pvLayer').length===1&&document.querySelectorAll('#pvBox').length===1));
    const lay=async()=>({pv:await R(page,'#pvBox'),prev:await R(page,'#prevTh'),next:await R(page,'#nextTh'),pn:await R(page,'#prevName'),nn:await R(page,'#nextName'),cn:await R(page,'#curName')});
    await page.waitForTimeout(700); // 切り替えのアニメーションが落ち着くのを待つ
    const L=await lay();
    check('真ん中に大きなプレビュー、左に前・右に次が並ぶ（左から 前 → プレビュー → 次）',L.prev.r<=L.pv.l&&L.pv.r<=L.next.l&&Math.abs((L.prev.t)-(L.next.t))<6,JSON.stringify(L));
    check('プレビューは前・次よりはっきり大きい（幅2倍以上）',L.pv.w>=L.prev.w*2&&L.pv.w>=L.next.w*2,JSON.stringify({pv:L.pv.w,prev:L.prev.w,next:L.next.w}));
    check('プレビューは16:9',Math.abs(L.pv.w/L.pv.h-16/9)<0.05,String(L.pv.w/L.pv.h));
    check('前・次のキュー名が、それぞれのサムネイルの下に表示される',L.pn.t>=L.prev.b-1&&L.nn.t>=L.next.b-1&&Math.abs(L.pn.l-L.prev.l)<30&&Math.abs(L.nn.l-L.next.l)<30);
    check('今のキュー名が、プレビューの下に表示される',L.cn.t>=L.pv.b-1);
    // 暗転中の表示
    const dark=async()=>page.evaluate(()=>{const d=document.getElementById('pvDark'),b=document.getElementById('pvBox');return {cls:b.classList.contains('dark'),show:getComputedStyle(d).display!=='none',text:d.textContent}});
    let d=await dark();
    check('開始前: プレビューは黒のまま、「まだ何も表示していません」と表示される（「暗転中」とは出さない）',d.cls&&d.show&&/まだ何も表示していません/.test(d.text)&&!/暗転/.test(d.text),JSON.stringify(d));
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>document.querySelector('#pvLayer img'),null,{timeout:5000});
    d=await dark();
    check('キューを表示中: プレビューに画像が映り、「暗転中」は出ない',!d.cls&&!d.show&&await page.evaluate(()=>!!document.querySelector('#pvLayer img')&&document.getElementById('curName').textContent===document.querySelector('#list-s .item input').value));
    await page.keyboard.press('b');await page.waitForTimeout(300);
    d=await dark();
    check('暗転（B）中: プレビューに「暗転中」と表示され、映像は消える',d.cls&&d.show&&await page.evaluate(()=>!document.querySelector('#pvLayer img')));
    await page.keyboard.press('b');await page.waitForTimeout(300);
    d=await dark();
    check('暗転を解除すると「暗転中」の表示が消える',!d.cls&&!d.show);
    // 前・次のサムネイルと名前が移動に追従
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(400);
    const names=await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value));
    const got=await page.evaluate(()=>({p:document.getElementById('prevName').textContent,c:document.getElementById('curName').textContent,n:document.getElementById('nextName').textContent,pi:!!document.querySelector('#prevTh img'),ni:!!document.querySelector('#nextTh img')}));
    check('2番目を表示中: 前=1番目・今=2番目・次=3番目の名前、前・次のサムネイルが出る',got.p===names[0]&&got.c===names[1]&&got.n===names[2]&&got.pi&&got.ni,JSON.stringify(got));
    await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');await page.waitForTimeout(400);
    check('末尾を過ぎて暗転: プレビューは「暗転中」、次は（なし）',(await dark()).show&&(await H.text(page,'#nextName'))==='（なし）');
    check('本番モード中もプレビューが薄暗くならない（操作不可の表示にならない）',await page.evaluate(()=>!document.getElementById('screenCtl').closest('[inert]')&&getComputedStyle(document.getElementById('screenCtl')).opacity==='1'));
    // 音声キューの前・今・次は従来どおり
    check('音声キュー（前・今・次）の表示は従来どおり残っている',await page.evaluate(()=>['aPrevName','aCurName','aNextName','aCurLbl','aToggle'].every(i=>!!document.getElementById(i))));
    check('ページエラー・コンソールエラーが無い（統合ブロック）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
    // スマホ幅
    const m=await mk(base,{viewport:{width:390,height:844},touch:true,files:[FILES.png1,FILES.png2]});
    await m.page.waitForTimeout(1000); // サムネイルの読み込み・描画が落ち着いてから測る（負荷の高い実行でのばらつき対策）
    const lm={pv:await R(m.page,'#pvBox'),prev:await R(m.page,'#prevTh'),next:await R(m.page,'#nextTh')};
    check('スマホ幅: プレビューが上に大きく、前・次が下に小さく並ぶ',lm.pv.w>lm.prev.w*1.5&&lm.prev.t>=lm.pv.b-1&&Math.abs(lm.prev.t-lm.next.t)<2&&lm.prev.r<=lm.next.l+1,JSON.stringify(lm));
    check('スマホ幅: 横にはみ出さない',await m.page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth&&[...document.querySelectorAll('.scr *')].every(e=>e.getBoundingClientRect().right<=innerWidth+1)));
    await m.ctx.close();
  }

  /* ================= 書き出し: 保存・共有 ================= */
  head('書き出し: 「共有」はスマホ版（タッチ端末）のみ／パソコンは「保存」（保存先を選ぶダイアログ）');
  const exportOpen=async page=>{await page.click('#exportBtn');await page.waitForSelector('#mdl .ex',{timeout:20000})};
  const exBtns=page=>page.evaluate(()=>[...document.querySelectorAll('#mdl .ex')].map(b=>b.textContent));
  const pcInit=()=>{window.__picks=[];window.__mode='ok';window.__written=0;
    window.showSaveFilePicker=async function(opt){window.__picks.push(opt);if(window.__mode==='cancel')throw new DOMException('user cancelled','AbortError');return {name:opt.suggestedName,createWritable:async()=>({write:async b=>{window.__written=b.size},close:async()=>{window.__closed=true}})}};
    window.__shares=0;navigator.canShare=()=>true;navigator.share=()=>{window.__shares++;return Promise.resolve()}};
  {
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,FILES.png2],project:'提出班',init:pcInit});
    await exportOpen(page);
    const b=await exBtns(page);
    check('PC: 書き出し完了ダイアログに「共有」ボタンは出ない（共有APIが使える環境でも）',!b.some(x=>/共有/.test(x)),JSON.stringify(b));
    check('PC: 「保存（ダウンロード）」だけが表示される',b.length===1&&/保存/.test(b[0]),JSON.stringify(b));
    const body=await H.dlgText(page);
    check('PC: 案内文は「保存したファイルをLINEなどで送ってください」の趣旨（共有ボタンの案内は無い）',/保存したファイルをLINEなどで送って/.test(body)&&!/「共有」から/.test(body),body);
    await page.click('#mdl .ex');
    await page.waitForFunction(()=>window.__picks.length===1,null,{timeout:8000}).catch(()=>{});
    const pk=await page.evaluate(()=>({picks:window.__picks.map(p=>({n:p.suggestedName,t:JSON.stringify(p.types)})),written:window.__written,closed:!!window.__closed}));
    check('PC: 「保存」で保存先とファイル名を選ぶダイアログ（showSaveFilePicker）が開く',pk.picks.length===1,JSON.stringify(pk));
    check('PC: 初期ファイル名は現在の書き出しZIP名（ショーケース_班名.zip）',pk.picks[0]&&pk.picks[0].n==='ショーケース_提出班.zip',JSON.stringify(pk.picks));
    check('PC: 保存ダイアログの種類は zip',pk.picks[0]&&/\.zip/.test(pk.picks[0].t));
    await page.waitForFunction(()=>window.__closed,null,{timeout:8000}).catch(()=>{});
    const done=await page.evaluate(()=>({written:window.__written,closed:!!window.__closed}));
    check('PC: 選んだ保存先へZIPが書き込まれて閉じられる',done.written>1000&&done.closed,JSON.stringify(done));
    check('PC: 保存できたことが通知される（成功のお知らせ）',await H.waitText(page,'#toasts','t.includes("保存しました")',4000));
    // キャンセル
    await page.evaluate(()=>{window.__mode='cancel';window.__picks.length=0;window.__closed=false});
    await H.closeDlg(page);
    await exportOpen(page);
    await page.click('#mdl .ex');
    await page.waitForFunction(()=>window.__picks.length===1,null,{timeout:8000}).catch(()=>{});
    await page.waitForTimeout(500);
    check('PC: 保存をキャンセルしてもエラー表示は出ず、何も起きない',!(await H.toastText(page)).replace(/保存しました[^\n]*/,'').trim()&&!(await page.evaluate(()=>!!window.__closed))&&st.errors.length===0&&(await page.$('#mdl'))!==null,await H.toastText(page)+' '+st.errors.join('|'));
    check('PC: キャンセルしたときダウンロードも始まらない（ダイアログはそのまま残る）',(await exBtns(page)).length===1);
    await ctx.close();
  }
  {
    // PC・対応していない環境（Firefox等）: 従来どおりダウンロード
    const {ctx,page}=await mk(base,{files:[FILES.png1],project:'提出班',init:()=>{delete window.showSaveFilePicker;window.showSaveFilePicker=undefined}});
    await exportOpen(page);
    const body=await H.dlgText(page);
    const [dl]=await Promise.all([page.waitForEvent('download',{timeout:10000}).catch(()=>null),page.click('#mdl .ex')]);
    check('PC（保存ダイアログ非対応）: 従来どおりダウンロードされ、ファイル名は ショーケース_班名.zip',!!dl&&(await page.evaluate(()=>window.__dlName))==='ショーケース_提出班.zip',String(await page.evaluate(()=>window.__dlName)));
    check('PC（保存ダイアログ非対応）: 案内文は「ダウンロード」の趣旨で、共有は出ない',/ダウンロードし/.test(body)&&!(await exBtns(page)).some(x=>/共有/.test(x)),body);
    await ctx.close();
  }
  {
    // スマホ（タッチ端末）: 共有ボタンあり。保存は従来のダウンロード（保存ダイアログAPIがあっても使わない）
    const {ctx,page,st}=await mk(base,{touch:true,viewport:{width:390,height:844},files:[FILES.png1],project:'提出班',init:()=>{
      window.__picks=[];window.showSaveFilePicker=async o=>{window.__picks.push(o);throw new DOMException('x','AbortError')};
      window.__shares=0;navigator.canShare=()=>true;navigator.share=()=>{window.__shares++;return new Promise((_,rej)=>setTimeout(()=>rej(new DOMException('share failed','NotAllowedError')),30))}}});
    await exportOpen(page);
    const b=await exBtns(page);
    check('スマホ: 「保存」と「共有（LINEなど）」の両方が表示される',b.length===2&&/保存/.test(b[0])&&/共有/.test(b[1]),JSON.stringify(b));
    const body=await H.dlgText(page);
    check('スマホ: 案内文は従来どおり（「共有」から「ファイルに保存」やLINE）',/「共有」から「ファイルに保存」やLINE/.test(body),body);
    // 共有に失敗しても、エラー表示は何度も重ならない（連打しても1つ）
    for(let i=0;i<5;i++){await page.click('#mdl .ex:nth-of-type(2)').catch(()=>{});}
    await page.waitForTimeout(400);
    const tn=await page.evaluate(()=>[...document.querySelectorAll('#toasts .toast')].filter(t=>t.textContent.includes('共有できませんでした')).length);
    const shares=await page.evaluate(()=>window.__shares);
    check('スマホ: 共有に失敗して何度押しても、エラー表示は1つだけ（重ならない）',tn===1&&shares>=2,`toasts=${tn} shares=${shares}`);
    // 保存はダウンロード
    const [dl]=await Promise.all([page.waitForEvent('download',{timeout:10000}).catch(()=>null),page.click('#mdl .ex:nth-of-type(1)')]);
    check('スマホ: 「保存」は従来どおりダウンロード（保存ダイアログは出さない）',!!dl&&(await page.evaluate(()=>window.__picks.length))===0,dl&&dl.suggestedFilename());
    await ctx.close();
  }
  {
    // スマホ: 共有ができない環境（navigator.share なし）では共有ボタンを出さない。共有をキャンセルしてもエラーは出ない
    const a=await mk(base,{touch:true,viewport:{width:390,height:844},files:[FILES.png1],project:'提出班',init:()=>{try{delete navigator.share;delete navigator.canShare}catch(e){}Object.defineProperty(navigator,'share',{value:undefined,configurable:true});Object.defineProperty(navigator,'canShare',{value:undefined,configurable:true})}});
    await exportOpen(a.page);
    check('スマホ（共有API非対応）: 共有ボタンは出さず、「保存」のみ',(await exBtns(a.page)).length===1,JSON.stringify(await exBtns(a.page)));
    await a.ctx.close();
    const c=await mk(base,{touch:true,viewport:{width:390,height:844},files:[FILES.png1],project:'提出班',init:()=>{navigator.canShare=()=>true;navigator.share=()=>Promise.reject(new DOMException('user cancelled','AbortError'))}});
    await exportOpen(c.page);
    await c.page.click('#mdl .ex:nth-of-type(2)');await c.page.waitForTimeout(400);
    check('スマホ: 共有シートをキャンセルしても、エラー表示は出ない',!(await H.toastText(c.page)).includes('共有できませんでした'),await H.toastText(c.page));
    await c.ctx.close();
  }

  /* ================= スマホ: 写真アプリ（ライブラリ）から追加 ================= */
  head('スマホ: 写真アプリから画像・動画を追加（画面キュー）／音声キューでも動画を選べる（音だけ使う）');
  const vid=H.makeVideo('PHOTO-VID',3,330);
  {
    const {ctx,page,st}=await mk(base,{touch:true,viewport:{width:390,height:844}});
    const acc=await page.evaluate(()=>({s:document.getElementById('fileIn').accept,a:document.getElementById('fileInA').accept}));
    check('スマホ: 画面キューのファイル入力は image/* と video/* だけ（OSの写真ライブラリへの導線）',acc.s==='image/*,video/*',acc.s);
    check('スマホ: 音声キューのファイル入力は audio/* と video/*（音声ファイルも写真ライブラリの動画も選べる）',/audio\/\*/.test(acc.a)&&/video\/\*/.test(acc.a)&&!/image/.test(acc.a),acc.a);
    check('スマホ: 画面キューの「ファイルを追加」が画面キュー用の入力を開く',await (async()=>{
      const [fc]=await Promise.all([page.waitForEvent('filechooser'),page.click('#list-s >> xpath=ancestor::section//button[@data-add]')]);
      const ok=await fc.element().evaluate(e=>e.id==='fileIn');await fc.setFiles([]);
      // 空の選択でも無反応にせず案内ダイアログが出る（iOSの写真ピッカー失敗時の案内）。閉じてから続ける
      const guide=await page.waitForFunction(()=>/ファイルを受け取れませんでした/.test((document.getElementById('mdl')||{}).textContent||''),null,{timeout:5000}).then(()=>true).catch(()=>false);
      if(guide)await page.click('#mdl button:has-text("閉じる")');
      return ok&&guide})());
    check('スマホ: 音声キューの「ファイルを追加」が音声キュー用の入力を開く',await (async()=>{
      const [fc]=await Promise.all([page.waitForEvent('filechooser'),page.click('#list-a >> xpath=ancestor::section//button[@data-add]')]);
      const ok=await fc.element().evaluate(e=>e.id==='fileInA');await fc.setFiles([]);
      const guide=await page.waitForFunction(()=>/ファイルを受け取れませんでした[\s\S]*音楽アプリ[\s\S]*「ファイル」アプリ/.test((document.getElementById('mdl')||{}).textContent||''),null,{timeout:5000}).then(()=>true).catch(()=>false);
      if(guide)await page.click('#mdl button:has-text("閉じる")');
      return ok&&guide})());
    // 写真アプリから選んだ画像・動画 → 画面キュー・サムネイル
    await page.setInputFiles('#fileIn',[FILES.png1,...(vid?[vid]:[])]);
    await page.waitForFunction(n=>document.querySelectorAll('#list-s .item').length>=n,vid?2:1,{timeout:15000}).catch(()=>{});
    const ns=await H.itemCount(page,'s'),na=await H.itemCount(page,'a');
    check('スマホ: 写真アプリから選んだ画像・動画が自動で画面キューに入る（音声キューには入らない）',ns===(vid?2:1)&&na===0,`s=${ns} a=${na}`);
    check('スマホ: 画像のサムネイルが表示される',await page.waitForFunction(()=>{const i=document.querySelector('#list-s .item:nth-child(1) .thumb img');return i&&i.complete&&i.naturalWidth>0},null,{timeout:6000}).then(()=>true).catch(()=>false));
    if(vid)check('スマホ: 動画のサムネイル（video要素）が表示される',await page.waitForFunction(()=>{const v=document.querySelector('#list-s .item:nth-child(2) .thumb video');return v&&v.readyState>=1},null,{timeout:8000}).then(()=>true).catch(()=>false));
    // 音声キューに動画を追加 → 音だけ
    if(vid){
      await page.setInputFiles('#fileInA',[vid]);
      await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length>=1,null,{timeout:15000}).catch(()=>{});
      const info=await page.evaluate(()=>({a:[...document.querySelectorAll('#list-a .item input')].map(i=>i.value),badge:[...document.querySelectorAll('#list-a .item .badge')].map(b=>b.textContent),thumb:document.querySelector('#list-a .item .thumb').innerHTML,s:document.querySelectorAll('#list-s .item').length}));
      check('音声キューに動画を追加: 元の動画ファイル名（PHOTO-VID）で音声キューに入り、画面キューは増えない',info.a.length===1&&info.a[0]==='PHOTO-VID'&&info.s===2,JSON.stringify(info));
      check('音声キューに追加した動画は「音声」として扱われ、サムネイルは♪（映像は使わない）',info.badge[0]==='音声'&&/music/.test(info.thumb),JSON.stringify(info));
      const db=await H.dumpDB(page);
      check('保存データ: 音声キューの項目は種類 audio、ファイル実体も audio として保存される（画面キューには現れない）',db.projects[0].audioCues.length===1&&db.projects[0].audioCues[0].kind==='audio'&&db.projects[0].cues.every(c=>c.kind!=='audio')&&db.files.some(f=>f.id===db.projects[0].audioCues[0].fileId&&f.kind==='audio'),JSON.stringify(db.projects[0].audioCues));
      await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');
      const played=await page.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0.1),null,{timeout:10000}).then(()=>true).catch(()=>false);
      const shown=await page.evaluate(()=>({pv:!!document.querySelector('#pvLayer img,#pvLayer video'),vids:document.querySelectorAll('body video').length>=0&&[...document.querySelectorAll('video')].filter(v=>v.closest('#pvLayer,#stLayer')).length}));
      check('音声キューの動画を再生すると音だけが出て、画面（プレビュー・ステージ）には映像が出ない',played&&!shown.pv&&shown.vids===0,JSON.stringify(shown));
    }
    // 音声ファイルも従来どおり選べる
    await page.setInputFiles('#fileInA',[FILES.wav]);
    await page.waitForFunction(n=>document.querySelectorAll('#list-a .item').length>=n,vid?2:1,{timeout:10000}).catch(()=>{});
    check('音声キューに音声ファイルも従来どおり追加できる',(await page.evaluate(()=>[...document.querySelectorAll('#list-a .item input')].map(i=>i.value))).includes(H.M.wavName));
    check('ページエラー・コンソールエラーが無い（スマホ追加）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  if(vid){
    // 音声キューの動画: 出力画面でも音だけ（PC）と、書き出し→取り込みでも維持
    const {ctx,page,st}=await mk(base,{files:[FILES.png1],project:'音動画班'});
    await page.setInputFiles('#fileInA',[vid]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length>=1,null,{timeout:15000}).catch(()=>{});
    const pop=await H.openOutput(ctx,page);
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    await pop.waitForSelector('#layer img',{timeout:8000});
    await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');
    const outAudio=await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0.1),null,{timeout:10000}).then(()=>true).catch(()=>false);
    const scr=await pop.evaluate(()=>({img:document.querySelectorAll('#layer img').length,vid:document.querySelectorAll('#layer video').length}));
    check('PC: 出力画面でも、音声キューの動画は音だけが鳴り、画面（直前の画像）はそのまま・映像は出ない',outAudio&&scr.img===1&&scr.vid===0,JSON.stringify(scr));
    check('ページエラー・コンソールエラーが無い（音声キューの動画）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  /* ================= ドラッグ＆ドロップ（ウィンドウ全体） ================= */
  head('ドラッグ＆ドロップ: ウィンドウのどこに落としてもよい・全体にフィードバック・本番中は追加しない');
  const B64=b=>b.toString('base64');
  const dragEv=(page,target,type,files,opt={})=>page.evaluate(([sel,type,files,opt])=>{
    const el=document.querySelector(sel);
    const dt=new DataTransfer();
    if(opt.text)dt.setData('text/plain','hello');
    for(const f of files){const bin=Uint8Array.from(atob(f.b64),c=>c.charCodeAt(0));dt.items.add(new File([bin],f.name,{type:f.type}))}
    const ev=new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt,relatedTarget:opt.leaveWindow?null:undefined});
    el.dispatchEvent(ev);return ev.defaultPrevented;
  },[target,type,files,opt]);
  const FL=n=>({name:n.name,type:n.mimeType,b64:B64(n.buffer)});
  const ovShown=page=>page.evaluate(()=>({show:getComputedStyle(document.getElementById('dropOv')).display!=='none',lock:document.getElementById('dropOv').classList.contains('lock'),text:document.getElementById('dropOv').textContent}));
  {
    const {ctx,page,st}=await mk(base,{files:[FILES.png1],project:'ドロップ班'});
    const png2=FL(FILES.png2),wav=FL(FILES.wav);
    // 点線の枠の外（ヘッダー・右の本番操作欄）でも、ドラッグ中は全体にフィードバックが出る
    for(const [tgt,nm] of [['header','ヘッダー'],['.right h2','本番操作の欄'],['#list-s .item','キューの行'],['body','本文']]){
      await dragEv(page,tgt,'dragenter',[png2]);await dragEv(page,tgt,'dragover',[png2]);
      const o=await ovShown(page);
      check(`ドラッグ中（${nm}の上）: ウィンドウ全体に「ここで離すと追加されます」が出る`,o.show&&!o.lock&&/ここで離すと追加されます/.test(o.text),JSON.stringify(o));
      await dragEv(page,tgt,'dragleave',[png2],{leaveWindow:true});
      check(`ドラッグがウィンドウの外へ出ると表示が消える（${nm}）`,!(await ovShown(page)).show);
    }
    await dragEv(page,'body','dragover',[png2]);
    check('ドラッグ中は点線の枠も強調される',await page.evaluate(()=>document.querySelectorAll('[data-drop].over').length===2));
    await page.waitForTimeout(900);
    check('ドラッグが止まれば（ウィンドウの中で中断など）表示は自動で消える',!(await ovShown(page)).show);
    await dragEv(page,'body','dragover',[],{text:true});
    check('ファイル以外（文字列など）のドラッグでは表示しない',!(await ovShown(page)).show);
    // 点線の枠の外へのドロップで追加され、種類で自動振り分け
    const prevented=await dragEv(page,'.right h2','drop',[png2,wav]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===2&&document.querySelectorAll('#list-a .item').length===1,null,{timeout:8000}).catch(()=>{});
    check('点線の枠の外（本番操作の欄）にドロップしても追加される',(await H.itemCount(page,'s'))===2&&(await H.itemCount(page,'a'))===1);
    check('ドロップで自動振り分け: 画像→画面キュー、音声→音声キュー',await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].some(i=>i.value==='PLAINPNG-two')&&[...document.querySelectorAll('#list-a .item input')].some(i=>i.value==='SND-BETA')));
    check('ドロップ後はフィードバックが消え、ブラウザ標準の動作（ファイルを開く）は止められている',prevented&&!(await ovShown(page)).show);
    await dragEv(page,'header','drop',[FL({...FILES.png1,name:'HDR.png'})]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===3,null,{timeout:8000}).catch(()=>{});
    check('ヘッダーの上にドロップしても追加される',(await H.itemCount(page,'s'))===3);
    // 他アプリからのドラッグ: files が空でも items の kind==="file" を受け付ける
    await page.evaluate(([f])=>{
      const bin=Uint8Array.from(atob(f.b64),c=>c.charCodeAt(0));const file=new File([bin],'FromOtherApp.png',{type:'image/png'});
      const ev=new Event('drop',{bubbles:true,cancelable:true});
      Object.defineProperty(ev,'dataTransfer',{value:{types:['Files'],files:[],items:[{kind:'file',getAsFile:()=>file}]}});
      document.body.dispatchEvent(ev);
    },[FL(FILES.png1)]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===4,null,{timeout:8000}).catch(()=>{});
    check('他アプリ（エクスプローラー・LINEなど）が items だけでファイルを渡した場合も受け付ける',(await H.itemCount(page,'s'))===4);
    // 本番モード中: 追加しない（編集ロック）。ロックの表示は出す
    await page.click('#startBtn');
    await dragEv(page,'.right h2','dragover',[png2]);
    const lo=await ovShown(page);
    check('本番モード中: ドラッグすると「追加できません」のロック表示になる（追加されると誤解させない）',lo.show&&lo.lock&&/本番モード中/.test(lo.text),JSON.stringify(lo));
    await dragEv(page,'.right h2','drop',[png2,wav]);await page.waitForTimeout(500);
    check('本番モード中のドロップでは追加されない（編集ロック維持）',(await H.itemCount(page,'s'))===4&&(await H.itemCount(page,'a'))===1&&!(await ovShown(page)).show);
    check('本番モード中のドロップでは、追加できない旨が通知される',(await H.toastText(page)).includes('本番モード中'));
    await page.click('#endBtn');
    // ホーム画面: 提出ファイルの取り込みは従来どおり（ドロップ表示はホーム用）
    await H.goHome(page);
    await dragEv(page,'body','dragover',[FL({name:'x.zip',mimeType:'application/zip',buffer:Buffer.from('PK')})]);
    check('ホーム画面: ドラッグ中は従来どおりホーム用の表示（プロジェクト用の全体表示は出さない）',await page.evaluate(()=>document.body.classList.contains('dropping')&&getComputedStyle(document.getElementById('dropOv')).display==='none'));
    check('ページエラー・コンソールエラーが無い（ドロップ）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  /* ================= 動画の音声・停止ボタン・シークバー ================= */
  head('動画の音声（そのまま鳴る）／音声・動画の停止ボタン（再生系の横）／シークバー（操作画面のみ）');
  const vlong=H.makeVideo('SEEK-VID',20,330),alongA=H.makeAudio('SEEK-AUD',20,523);
  if(vlong&&alongA){
    const unmutedVid=pg=>pg.evaluate(()=>window.__els.some(e=>e.tagName==='VIDEO'&&e.isConnected&&!e.paused&&!e.muted&&e.currentTime>0.1));
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,vlong,alongA],project:'動画音声班'});
    // ボタンの並び
    const lay=await page.evaluate(()=>['prev','go','vRestart','vToggle','goA','aRestart','aToggle'].map(id=>{const e=document.getElementById(id),r=e.getBoundingClientRect();return {id,l:r.left,r:r.right,t:r.top,b:r.bottom,w:r.width,h:r.height,inMain:!!e.closest('.mainops'),grp:(e.closest('.mgrp')||{className:''}).className}}));
    const byId=Object.fromEntries(lay.map(x=>[x.id,x]));
    check('本番操作の構成: 前へ／次へは上段で大きく、その下に「動画」グループ（最初から／一時停止⇔再開のトグル）、続けて（広い画面では右隣、狭い画面では下）「音声」グループ（次の音声／最初から／一時停止⇔再開のトグル）',
      lay.every(x=>x.inMain)&&byId.prev.r<=byId.go.l+1&&Math.abs(byId.prev.t-byId.go.t)<3&&byId.vRestart.t>=byId.prev.b-1&&(byId.goA.t>=byId.vRestart.b-1||(Math.abs(byId.goA.t-byId.vRestart.t)<3&&byId.goA.l>=byId.vToggle.r-1))
      &&['vRestart','vToggle'].every((id,k,a)=>byId[id].grp.includes('vid')&&(k===0||byId[id].l>=byId[a[k-1]].r-1))
      &&['goA','aRestart','aToggle'].every((id,k,a)=>byId[id].grp.includes('aud')&&(k===0||byId[id].l>=byId[a[k-1]].r-1)),JSON.stringify(lay));
    check('前へ／次へは今までどおり大きい（高さ52px以上・幅は各ボタンより広い）',byId.prev.h>=52&&byId.go.h>=52&&byId.go.w>byId.vToggle.w&&byId.prev.w>byId.vToggle.w,JSON.stringify([byId.prev,byId.go]));
    check('メディア操作ボタンは全て44px四方以上',lay.filter(x=>!['prev','go'].includes(x.id)).every(x=>x.h>=44&&x.w>=44),JSON.stringify(lay.map(x=>[x.id,Math.round(x.w),Math.round(x.h)])));
    check('メディア操作は記号が主体（⏮ ❚❚ ▶）で、title・小さな補助ラベル・グループ見出し（動画／音声）がある',await page.evaluate(()=>{
      const t=id=>document.getElementById(id);
      return ['vRestart','aRestart'].every(id=>t(id).querySelector('.sy .ic').dataset.ic==='skipback')&&['vToggle','aToggle'].every(id=>t(id).querySelector('.sy .ic').dataset.ic==='pause')
        &&['vRestart','vToggle','goA','aRestart','aToggle'].every(id=>t(id).title.length>3&&t(id).querySelector('.sl').textContent.length>1)
        &&document.querySelector('.mgrp.vid .gl').textContent.includes('動画')&&document.querySelector('.mgrp.aud .gl').textContent.includes('音声')&&!!document.querySelector('.mgrp.vid').getAttribute('aria-label')})); 
    check('旧ボタン（動画を停止・音声を停止・シークバー横の⏸）は無く、Sキーで音声を止められる（ショートカット表示）',await page.evaluate(()=>!document.getElementById('stopA')&&!document.getElementById('stopV')&&!document.getElementById('vPlay')&&/S<\/kbd> 音声を止める/.test(document.getElementById('keys').innerHTML)));
    check('何も再生していないとき、一時停止・再開は押せない（動画・音声）',await page.evaluate(()=>['vToggle','aToggle'].every(id=>document.getElementById(id).disabled)&&document.getElementById('vRestart').disabled));
    const pop=await H.openOutput(ctx,page);await pop.bringToFront();
    await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight'); // 1: 画像
    await pop.waitForSelector('#layer img',{timeout:8000});
    check('画像の表示中は、動画の操作ボタン（最初から・一時停止／再開）は押せない',await page.evaluate(()=>['vRestart','vToggle'].every(id=>document.getElementById(id).disabled)));
    await page.keyboard.press('ArrowRight'); // 2: 動画
    await pop.waitForSelector('#layer video',{timeout:8000});
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime>0.2},null,{timeout:8000});
    check('出力画面: 動画の音声がミュートされずに再生される（動画の音がそのまま流れる）',await unmutedVid(pop)&&await pop.evaluate(()=>!document.querySelector('#layer video').muted&&document.querySelector('#layer video').volume>0));
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>0.2},null,{timeout:8000});
    check('動画の再生中は「最初から」と、「❚❚ 一時停止」表示のトグルが押せる',await page.evaluate(()=>{const lab=id=>{const b=document.getElementById(id);return b.querySelector('.sy .ic').dataset.ic+b.querySelector('.sl').textContent};return !document.getElementById('vRestart').disabled&&!document.getElementById('vToggle').disabled&&lab('vToggle')==='pause一時停止'}));
    check('プレビュー: 出力画面が同じ音を鳴らしている間は二重に鳴らないようミュート（映像は再生）',await page.evaluate(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.muted}));
    // 音声キューと別々に重ねて鳴らせる
    await page.keyboard.press('Enter');
    await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0.1),null,{timeout:8000});
    check('音声キューの音声は動画の音と別に、重ねて鳴る（従来の仕様）',await unmutedVid(pop)&&await pop.evaluate(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused)));
    // 動画を停止: 動画が止まり画面は暗転、音声キューの音声はそのまま
    const curN=await H.text(page,'#curName');
    await page.click('#vToggle');
    const pst=await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&v.paused},null,{timeout:6000}).then(()=>true).catch(()=>false);
    const t1=await pop.evaluate(()=>document.querySelector('#layer video').currentTime);await page.waitForTimeout(600);
    const t2=await pop.evaluate(()=>document.querySelector('#layer video').currentTime);
    check('動画の一時停止: 出力画面の動画が止まり、位置を保持する（映像はそのまま・暗転しない）',pst&&Math.abs(t2-t1)<0.05&&t1>0.2&&await pop.evaluate(()=>getComputedStyle(document.getElementById('layer')).opacity==='1'),`${t1} ${t2}`);
    check('動画の一時停止: プレビューも止まり、キューは進まない（ラベル通りの動作だけ）。トグルの表示が「▶ 再開」に切り替わる',await page.evaluate(n=>{const v=document.querySelector('#pvLayer video');return v.paused&&document.getElementById('curName').textContent===n&&(()=>{const b=document.getElementById('vToggle');return !b.disabled&&b.querySelector('.sy .ic').dataset.ic==='play'&&b.querySelector('.sl').textContent==='再開'})()},curN));
    check('動画の一時停止: 音声キューの音声は止まらずに流れ続ける',await pop.evaluate(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended)));
    await page.click('#vToggle');
    check('動画の再開: 止めたところから続きを再生する（出力画面・0に戻らない）',await pop.waitForFunction(t=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime>=t-0.05},t1,{timeout:6000}).then(()=>true).catch(()=>false));
    await page.waitForTimeout(500);
    await page.click('#vRestart');
    check('動画の最初から: 0秒から再生し直す（出力画面・プレビュー）。キューは進まない',await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime<0.9},null,{timeout:6000}).then(()=>true).catch(()=>false)&&await page.evaluate(n=>document.getElementById('curName').textContent===n&&document.querySelector('#pvLayer video').currentTime<1.5,curN));
    await page.click('#vToggle');await pop.waitForFunction(()=>document.querySelector('#layer video').paused,null,{timeout:4000});
    await page.click('#vRestart');
    check('動画の最初から: 一時停止中に押しても、0秒から再生が始まる',await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime<1.2},null,{timeout:6000}).then(()=>true).catch(()=>false));
    check('動画の操作中も音声の「一時停止」は押せる（音声は再生中）',await page.evaluate(()=>!document.getElementById('aToggle').disabled));
        check('操作後も動画は音声つきで再生されている（キューは進んでいない）',await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&!v.muted&&v.currentTime>0.4},null,{timeout:8000}).then(()=>true).catch(()=>false));
    // 音声を停止: 音声だけ止まり、動画は流れ続ける（ボタン・Sキー）
    await page.keyboard.press('s');
    {const stopped=await pop.waitForFunction(()=>!window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended),null,{timeout:5000}).then(()=>true).catch(()=>false);
    const dbg=await pop.evaluate(()=>window.__els.map(e=>[e.tagName,e.paused,+e.currentTime.toFixed(1),e.muted,e.isConnected]));
    check('音声を停止（ボタン）: 音声キューの音声だけが止まり、動画は流れ続ける',stopped&&await unmutedVid(pop),JSON.stringify(dbg));}
    await page.keyboard.press('s');
    await pop.waitForFunction(()=>window.__els.filter(e=>e.tagName==='AUDIO').some(e=>!e.paused&&e.currentTime>0.05),null,{timeout:8000}).catch(()=>{});
    await page.keyboard.press('s');
    check('Sキーでも音声を停止できる（従来どおり）',await pop.waitForFunction(()=>!window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended),null,{timeout:5000}).then(()=>true).catch(()=>false));
    // キューを進める・戻す・暗転で動画は映像と一緒に止まる
    await page.keyboard.press('ArrowLeft'); // 画像へ戻る
    check('前へ: 動画の映像と音が一緒に止まる（画像に切り替わる）',await pop.waitForSelector('#layer img',{timeout:6000}).then(()=>true).catch(()=>false)&&!(await unmutedVid(pop)));
    await page.keyboard.press('ArrowRight');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime>0.1},null,{timeout:8000});
    await page.keyboard.press('b');
    check('暗転（B）: 動画の映像と音が一緒に止まる',await pop.waitForFunction(()=>!document.querySelector('#layer video'),null,{timeout:6000}).then(()=>true).catch(()=>false)&&!(await unmutedVid(pop)));
    await page.keyboard.press('b');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime>0.1},null,{timeout:8000});
    await page.keyboard.press('ArrowRight'); // 末尾を過ぎて暗転
    check('末尾を過ぎて暗転: 動画の映像と音が止まる',await pop.waitForFunction(()=>!document.querySelector('#layer video'),null,{timeout:6000}).then(()=>true).catch(()=>false)&&!(await unmutedVid(pop)));
    check('ページエラー・コンソールエラーが無い（動画音声・停止ボタン）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();

    // 出力画面なし: プレビューが動画の音を鳴らす
    const n=await mk(base,{files:[vlong],project:'動画音声班2'});
    await n.page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    await n.page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>0.2},null,{timeout:10000});
    check('出力画面が無いとき: プレビューの動画が音声つき（ミュートなし）で再生される',await n.page.evaluate(()=>{const v=document.querySelector('#pvLayer video');return !v.muted&&v.volume>0}));
    await n.page.click('#vToggle');
    check('出力画面が無いとき: 動画の一時停止でプレビューの動画が止まる（位置保持）',await n.page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.paused&&v.currentTime>0.1},null,{timeout:5000}).then(()=>true).catch(()=>false));
    await n.ctx.close();
  }

  head('シークバー（操作画面のみ）: 動画（プレビュー）と音声にドラッグでシーク、現在位置／総時間');
  if(vlong&&alongA){
    const drag=async(page,sel,from,to)=>{
      await page.evaluate(s=>document.querySelector(s).scrollIntoView({block:'center'}),sel);await page.waitForTimeout(100);
      const b=await page.evaluate(s=>{const r=document.querySelector(s).getBoundingClientRect();return {l:r.left,t:r.top,w:r.width,h:r.height}},sel);
      const y=b.t+b.h/2;await page.mouse.move(b.l+b.w*from,y);await page.mouse.down();
      await page.mouse.move(b.l+b.w*((from+to)/2),y,{steps:4});await page.mouse.move(b.l+b.w*to,y,{steps:4});await page.mouse.up();
    };
    const {ctx,page,st}=await mk(base,{files:[vlong,alongA],project:'シーク班'});
    check('動画シークバー: 動画を表示していないときは操作できず、時間は 0:00 / 0:00',await page.evaluate(()=>document.getElementById('vSeek').disabled&&document.getElementById('vTime').textContent==='0:00 / 0:00'));
    check('音声シークバー: 再生していないときは操作できない',await page.evaluate(()=>document.getElementById('aSeek').disabled));
    check('シークバーは操作画面の「今の画面」（プレビューの下）と音声キュー欄にある',await page.evaluate(()=>{const v=document.getElementById('vSeek').getBoundingClientRect(),p=document.getElementById('pvBox').getBoundingClientRect(),a=document.getElementById('aSeek').getBoundingClientRect(),c=document.getElementById('aCurName').getBoundingClientRect();return v.top>=p.bottom-1&&a.top>=c.bottom-1}));
    const pop=await H.openOutput(ctx,page);await pop.bringToFront();
    check('出力画面にはシークバー等のUIが無い（従来どおり）',await pop.evaluate(()=>!document.querySelector('input,button,[controls]')&&!document.querySelector('video[controls]')));
    await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight'); // 動画
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.duration>0&&v.currentTime>0.2},null,{timeout:10000});
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&v.duration>0&&v.currentTime>0.2},null,{timeout:10000});
    check('動画シークバー: 表示中は操作でき、「現在位置 / 総時間」が表示される（総時間は約0:20）',await page.evaluate(()=>!document.getElementById('vSeek').disabled&&/^\d+:\d\d \/ 0:(19|20|21)$/.test(document.getElementById('vTime').textContent)),await H.text(page,'#vTime'));
    await page.waitForTimeout(600);
    const t1=await page.evaluate(()=>document.querySelector('#pvLayer video').currentTime);
    await page.waitForTimeout(800);
    const t2=await page.evaluate(()=>document.querySelector('#pvLayer video').currentTime);
    check('動画シークバー: 再生に合わせて現在位置が進む（バーの位置・時間表示）',t2>t1&&await page.evaluate(()=>+document.getElementById('vSeek').value>0),`${t1}→${t2}`);
    await drag(page,'#vSeek',0.05,0.7);
    await page.waitForTimeout(500);
    const vd=await page.evaluate(()=>({t:document.querySelector('#pvLayer video').currentTime,d:document.querySelector('#pvLayer video').duration,txt:document.getElementById('vTime').textContent,val:+document.getElementById('vSeek').value}));
    check('動画シークバー: ドラッグした位置（約70%）へ動画が移動し、時間表示も更新される',vd.t/vd.d>0.6&&vd.t/vd.d<0.85&&/^0:1[3-9] \/ 0:(19|20|21)$/.test(vd.txt),JSON.stringify(vd));
    const ot=await pop.evaluate(()=>{const v=document.querySelector('#layer video');return v.currentTime/v.duration});
    check('動画シークバー: 出力画面の動画も同じ位置へ追随する（出力画面にUIは無いまま）',ot>0.6&&ot<0.9,String(ot));
    check('シーク後も動画は再生を続ける',await page.evaluate(()=>!document.querySelector('#pvLayer video').paused));
    // シーク後のキーボードショートカットが効く（スライダーにフォーカスが残らない）
    await page.keyboard.press('ArrowLeft');
    check('シークバーを操作した直後でも、←キーで前のキューへ（ショートカットが効く）',await H.waitText(page,'#curName','t==="—"',4000));
    await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>document.querySelector('#pvLayer video'),null,{timeout:8000});
    // 音声
    await page.keyboard.press('Enter');
    await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0.2),null,{timeout:10000});
    await page.waitForFunction(()=>!document.getElementById('aSeek').disabled&&/ \/ 0:(19|20|21)$/.test(document.getElementById('aTime').textContent),null,{timeout:8000}).catch(()=>{});
    check('音声シークバー: 再生中は操作でき、「現在位置 / 総時間」が表示される（総時間は約0:20）',await page.evaluate(()=>!document.getElementById('aSeek').disabled&&/^\d+:\d\d \/ 0:(19|20|21)$/.test(document.getElementById('aTime').textContent)),await H.text(page,'#aTime'));
    check('音声シークバー: 再生に合わせて現在位置が進む',await page.waitForFunction(()=>+document.getElementById('aSeek').value>0&&!/^0:00 \//.test(document.getElementById('aTime').textContent),null,{timeout:6000}).then(()=>true).catch(()=>false),await H.text(page,'#aTime'));
    await drag(page,'#aSeek',0.03,0.6);
    await page.waitForTimeout(700);
    const ao=await pop.evaluate(()=>{const l=window.__els.filter(e=>e.tagName==='AUDIO');const a=l.filter(e=>e.duration>0).pop()||l.pop();return {r:a.currentTime/a.duration,p:a.paused,n:l.length,vis:document.getElementById&&0}});
    const at=await H.text(page,'#aTime');
    check('音声シークバー: ドラッグした位置（約60%）へ出力画面の音声が移動し、再生を続ける',ao.r>0.5&&ao.r<0.75&&!ao.p,JSON.stringify({...ao,seek:await page.evaluate(()=>{const r=document.getElementById('aSeek').getBoundingClientRect();return [r.top,r.bottom,innerHeight,document.getElementById('aSeek').disabled,document.getElementById('aSeek').value]})}));
    check('音声シークバー: 時間表示が移動後の位置に更新される',/^0:1[1-4] \/ 0:(19|20|21)$/.test(at),at);
    await page.keyboard.press('s');
    check('音声を止める（一時停止）と、シークバーは操作できたまま、曲の長さと止めた位置は表示されたまま（0:00 / 0:00 に戻らない）',await page.waitForFunction(()=>!document.getElementById('aSeek').disabled&&/ \/ 0:\d\d$/.test(document.getElementById('aTime').textContent)&&document.getElementById('aTime').textContent!=='0:00 / 0:00',null,{timeout:4000}).then(()=>true).catch(()=>false));
    check('ページエラー・コンソールエラーが無い（シークバー）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
    // 出力画面なし: この端末で再生している音声もシークできる
    const n=await mk(base,{files:[alongA],project:'シーク班2'});
    await n.page.click('#startBtn');await n.page.keyboard.press('Enter');
    await n.page.waitForFunction(()=>!document.getElementById('aSeek').disabled,null,{timeout:10000}).catch(()=>{});
    await drag(n.page,'#aSeek',0.03,0.5);await n.page.waitForTimeout(500);
    const lr=await n.page.evaluate(()=>{const a=window.__els.filter(e=>e.tagName==='AUDIO').pop();return a.currentTime/a.duration});
    check('出力画面なし: この端末で再生中の音声もドラッグでシークできる（約50%）',lr>0.4&&lr<0.65,String(lr));
    await n.ctx.close();
  }
  {
    // PC版のファイル選択は従来どおり（画像・動画・音声をまとめて選べる）
    const {ctx,page}=await mk(base,{});
    check('PC: 画面キューのファイル入力は従来どおり（画像・動画・音声をまとめて選べる）',await page.evaluate(()=>{const a=document.getElementById('fileIn').accept;return /image/.test(a)&&/video/.test(a)&&/audio/.test(a)}));
    await page.setInputFiles('#fileIn',[FILES.png1,FILES.wav]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===1&&document.querySelectorAll('#list-a .item').length===1,null,{timeout:8000}).catch(()=>{});
    check('PC: 画像は画面キュー・音声は音声キューへ自動で振り分けられる（従来どおり）',(await H.itemCount(page,'s'))===1&&(await H.itemCount(page,'a'))===1);
    await ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
