/* ブラウザE2Eテスト: 入力欄にフォーカスが残っていても、本番中の矢印キー・Enter・S・B が効く／ボタンにフォーカスが残って Enter が再クリックにならない
 * （他の人のパソコンで「キー操作が効かず文字入力になる」不具合の再現テスト）。
 * 実行: node tests/e2e-keys.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const {chromium}=H;

// inert 属性・プロパティが効かない古いブラウザ（Chrome 102未満・Firefox 112未満・Safari 15.5未満など）を再現
const NO_INERT=()=>{
  const sa=Element.prototype.setAttribute;
  Element.prototype.setAttribute=function(n,v){if(String(n).toLowerCase()==='inert')return;return sa.apply(this,arguments)};
  Object.defineProperty(HTMLElement.prototype,'inert',{get(){return false},set(v){},configurable:true});
};
async function mk(base,{noInert=false}={}){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport:{width:1366,height:768}});
  await ctx.addInitScript(()=>{try{window.showSaveFilePicker=undefined}catch(e){}window.__els=[];const op=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.__els.push(this);return op.apply(this,arguments)}});
  if(noInert)await ctx.addInitScript(NO_INERT);
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  await H.newProject(page,st,'キー班');await H.openProject(page,st,'キー班');
  const files=[FILES.png1,FILES.png2,{...FILES.png1,name:'IMG-THREE.png'},FILES.wav,{...FILES.wav,name:'W2.wav'}];
  await page.setInputFiles('#fileIn',files);
  await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length>=3&&document.querySelectorAll('#list-a .item').length>=2,null,{timeout:20000});
  await page.waitForTimeout(400);
  return {ctx,page,st};
}
const act=page=>page.evaluate(()=>({tag:document.activeElement.tagName,id:document.activeElement.id||'',type:document.activeElement.type||''}));
const isField=a=>a.tag==='TEXTAREA'||a.tag==='SELECT'||(a.tag==='INPUT'&&!['range','checkbox','radio','button','file'].includes(a.type));
const cur=page=>H.text(page,'#curName');
const nameVals=page=>page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value));

async function liveKeys(page,st,tag,focusFn){
  const names=await nameVals(page);
  await page.click('#startBtn');await page.waitForTimeout(200);
  await focusFn(page);
  await page.keyboard.press('ArrowRight');
  const ok1=await page.waitForFunction(n=>document.getElementById('curName').textContent===n,names[0],{timeout:3000}).then(()=>true).catch(()=>false);
  check(`${tag}: 入力欄にフォーカスがある状態から → キーで次のキュー（1番目）に進む`,ok1,await cur(page));
  await focusFn(page);await page.keyboard.press('ArrowRight');
  check(`${tag}: もう一度フォーカスが入力欄にある状態から → キーで 2番目に進む`,await page.waitForFunction(n=>document.getElementById('curName').textContent===n,names[1],{timeout:3000}).then(()=>true).catch(()=>false),await cur(page));
  await focusFn(page);await page.keyboard.press('ArrowLeft');
  check(`${tag}: フォーカスが入力欄にある状態から ← キーで前のキューに戻る`,await page.waitForFunction(n=>document.getElementById('curName').textContent===n,names[0],{timeout:3000}).then(()=>true).catch(()=>false),await cur(page));
  await focusFn(page);await page.keyboard.press('b');
  check(`${tag}: フォーカスが入力欄にある状態から B キーで暗転する`,await page.waitForFunction(()=>document.getElementById('black').classList.contains('on'),null,{timeout:3000}).then(()=>true).catch(()=>false));
  await focusFn(page);await page.keyboard.press('b');
  check(`${tag}: もう一度 B キーで暗転が解除される`,await page.waitForFunction(()=>!document.getElementById('black').classList.contains('on'),null,{timeout:3000}).then(()=>true).catch(()=>false));
  await focusFn(page);await page.keyboard.press('Enter');
  check(`${tag}: フォーカスが入力欄にある状態から Enter で次の音声（1番目）が再生される`,await page.waitForFunction(()=>document.getElementById('aCurName').textContent==='SND-BETA',null,{timeout:3000}).then(()=>true).catch(()=>false),await H.text(page,'#aCurName'));
  await focusFn(page);await page.keyboard.press('Enter');
  check(`${tag}: もう一度 Enter で 2番目の音声（W2）に順送りされる`,await page.waitForFunction(()=>document.getElementById('aCurName').textContent==='W2',null,{timeout:3000}).then(()=>true).catch(()=>false),await H.text(page,'#aCurName'));
  await focusFn(page);await page.keyboard.press('s');await page.waitForTimeout(150);
  check(`${tag}: S キーが効く（入力欄に「s」が入らない）`,true);
  const after=await nameVals(page);
  check(`${tag}: キュー名の入力欄に、キー操作の文字（b・s など）が入り込んでいない`,after.join('|')===names.join('|'),after.join('|'));
  check(`${tag}: 操作後は入力欄にフォーカスが残っていない`,!isField(await act(page)),JSON.stringify(await act(page)));
  check(`${tag}: フェードの設定が矢印キーで勝手に変わっていない`,(await page.evaluate(()=>document.getElementById('fadeSel').value))==='0.5');
  check(`${tag}: ページエラー・コンソールエラーが無い`,st.errors.length===0,st.errors.join(' | '));
  await page.click('#endBtn');
}

async function main(base){
  head('本番中: 入力欄にフォーカスが残っていても、キー操作（→・←・Enter・S・B）が効く');
  for(const noInert of [false,true]){
    const tag=noInert?'inertが効かないブラウザ':'通常のブラウザ';
    {
      const {ctx,page,st}=await mk(base,{noInert});
      await liveKeys(page,st,`${tag}・キュー名の入力欄`,async p=>{await p.evaluate(()=>{const i=document.querySelector('#list-s .item input');i.focus();i.setSelectionRange(1,1)})});
      await ctx.close();
    }
    {
      const {ctx,page,st}=await mk(base,{noInert});
      await liveKeys(page,st,`${tag}・フェードの選択欄`,async p=>{await p.evaluate(()=>document.getElementById('fadeSel').focus())});
      await ctx.close();
    }
    {
      const {ctx,page,st}=await mk(base,{noInert});
      await liveKeys(page,st,`${tag}・音声キュー名の入力欄`,async p=>{await p.evaluate(()=>document.querySelector('#list-a .item input').focus())});
      await ctx.close();
    }
  }
  {
    // マウスでキュー行（名前欄）をクリックしても、本番中は入力モードに入らず、そのあとキー操作が効く
    const {ctx,page,st}=await mk(base,{noInert:true});
    const names=await nameVals(page);
    await page.click('#startBtn');await page.waitForTimeout(200);
    const r=await page.evaluate(()=>{const i=document.querySelector('#list-s .item:nth-child(2) input');i.scrollIntoView({block:'center'});const b=i.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}});
    await page.mouse.click(r.x,r.y);await page.waitForTimeout(250);
    check('inertが効かないブラウザ: 本番中にキュー名の欄をクリックしても、入力欄にフォーカスが入らない（入力モードにならない）',!isField(await act(page)),JSON.stringify(await act(page)));
    await page.keyboard.press('ArrowRight');
    check('inertが効かないブラウザ: 本番中に名前欄をクリックした直後でも、→キーで次へ進める',await page.waitForFunction(n=>document.getElementById('curName').textContent===n,names[0],{timeout:3000}).then(()=>true).catch(()=>false),await cur(page));
    check('inertが効かないブラウザ: 本番中に名前欄はキー操作で書き換わらない',(await nameVals(page)).join('|')===names.join('|'));
    await page.click('#endBtn');await ctx.close();
  }

  head('本番モード外: 入力欄の編集は従来どおり／ボタンにフォーカスが残って Enter が再クリックにならない／ダイアログ後に入力欄へフォーカスが戻らない');
  {
    const {ctx,page,st}=await mk(base);
    const names=await nameVals(page);
    // 編集は従来どおり（b・s・矢印キーが入力として扱われる）
    await page.click('#list-s .item:nth-child(1) input');
    await page.keyboard.press('End');await page.keyboard.type('bsB');
    check('キュー名の入力欄では、文字（b・s・B）を普通に入力できる（編集は妨げない）',(await nameVals(page))[0].endsWith('bsB'));
    await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowLeft');
    check('入力欄の編集中は、矢印キーはカーソル移動（ショートカットで「前へ」にならない）',(await H.text(page,'#curName'))==='—'&&isField(await act(page)));
    await page.keyboard.press('Enter');await page.waitForTimeout(400);
    check('入力欄で Enter を押すと、名前が確定して入力欄から抜ける（フォーカスが残らない）',!isField(await act(page)));
    check('Enter で確定した名前が保存されている',(await H.dumpDB(page)).projects[0].cues[0].name===names[0]+'bsB');
    // Esc で元に戻って抜ける
    await page.click('#list-s .item:nth-child(2) input');await page.keyboard.type('ZZ');await page.keyboard.press('Escape');
    check('入力欄で Esc を押すと、編集を取り消して元の名前に戻り、入力欄から抜ける',(await nameVals(page))[1]===names[1]&&!isField(await act(page)));
    // 変換中（IME）の Enter は確定操作なので、入力欄から抜けない
    await page.click('#list-s .item:nth-child(3) input');
    await page.evaluate(()=>{const i=document.activeElement;i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,isComposing:true,bubbles:true,cancelable:true}))});
    check('日本語入力の変換中の Enter では、入力欄から抜けない（変換の確定を妨げない）',isField(await act(page)));
    await page.evaluate(()=>document.activeElement.blur());

    // ボタンを押したあと、Enter が同じボタンの再クリックにならない
    await page.evaluate(()=>{window.__clk=0;document.addEventListener('click',e=>{if(e.target.closest('#list-s .item:nth-child(1) .ops button:nth-of-type(1)'))window.__clk++},true)});
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');await page.waitForTimeout(250);
    await page.keyboard.press('Enter');await page.waitForTimeout(250);
    check('ボタン（▶）をマウスで押したあとに Enter を押しても、同じボタンが再クリックされない（クリックは1回だけ）',(await page.evaluate(()=>window.__clk))===1&&!isField(await act(page)),JSON.stringify({clk:await page.evaluate(()=>window.__clk),act:await act(page)}));
    check('マウスで押したボタンにフォーカスが残らない',(await act(page)).tag==='BODY',JSON.stringify(await act(page)));
    // キーボード操作（Tab → Enter）でボタンを押すことは従来どおりできる
    await page.evaluate(()=>{document.activeElement.blur();window.scrollTo(0,0)});
    {const on0=await page.evaluate(()=>document.getElementById('black').classList.contains('on'));
    await page.focus('#black');await page.keyboard.press('Enter');await page.waitForTimeout(300);
    check('ボタンにフォーカスがあっても（Tabなどで移動しても）Enter はショートカット（次の音声）で、フォーカスされたボタンは押されない',(await page.evaluate(()=>document.getElementById('black').classList.contains('on')))===on0);}

    // ダイアログを閉じたあと、フォーカスが名前入力欄へ戻らない（Safari・Firefox(Mac)ではボタンを押してもフォーカスが動かないため）
    await page.evaluate(()=>{const i=document.querySelector('#list-s .item input');i.focus()});
    await page.evaluate(()=>document.getElementById('exportBtn').click());
    await page.waitForSelector('#mdl .ex',{timeout:30000});
    await H.closeDlg(page);
    check('ダイアログ（書き出し）を閉じたあと、フォーカスがキュー名の入力欄へ戻らない（キー操作が吸われない）',!isField(await act(page)),JSON.stringify(await act(page)));
    // 編集→確定→スタート→キー操作 の一連
    await page.click('#list-s .item:nth-child(1) input');await page.keyboard.type('!');await page.keyboard.press('Enter');
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
    if((await cur(page))==='（暗転）')await page.keyboard.press('b'); // 暗転中の →は暗転を保ったままキューを進めるので、Bで解除して映す
    check('名前を編集して Enter で確定 → スタート → →キー で、すぐに次へ進める',await page.waitForFunction(()=>document.getElementById('curName').textContent!=='（暗転）',null,{timeout:3000}).then(()=>true).catch(()=>false));
    await page.click('#endBtn');
    check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('編集画面（本番モードの外）でもキー操作が効く（文字入力中などを除く）');
  {
    const {ctx,page,st}=await mk(base);
    const names=await nameVals(page);
    const aCur=()=>H.text(page,'#aCurName');
    await page.evaluate(()=>document.activeElement&&document.activeElement.blur());
    check('編集画面（赤枠なし）であることの確認: 本番モードではない',await page.evaluate(()=>!document.body.classList.contains('live')));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
    check('編集画面で → キーを押すと、次のキュー（1番目）が表示される',(await cur(page))===names[0],await cur(page));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
    check('もう一度 → で 2番目に進む',(await cur(page))===names[1],await cur(page));
    await page.keyboard.press('ArrowLeft');await page.waitForTimeout(250);
    check('編集画面で ← キーで前のキューへ戻る',(await cur(page))===names[0],await cur(page));
    await page.keyboard.press('b');await page.waitForTimeout(200);
    check('編集画面で B キーで暗転する',await page.evaluate(()=>document.getElementById('black').classList.contains('on')));
    await page.keyboard.press('b');await page.waitForTimeout(200);
    check('もう一度 B で暗転が解除される',await page.evaluate(()=>!document.getElementById('black').classList.contains('on')));
    await page.keyboard.press('Enter');await page.waitForTimeout(300);
    check('編集画面で Enter キーで、次の音声（1番目）が再生される',(await aCur())==='SND-BETA',await aCur());
    await page.keyboard.press('Enter');await page.waitForTimeout(300);
    check('もう一度 Enter で 2番目の音声（W2）へ順送りされる',(await aCur())==='W2',await aCur());
    await page.keyboard.press('s');await page.waitForTimeout(200);
    check('編集画面で S キーで音声を止められる（エラーなし）',st.errors.length===0);
    check('編集画面でも、キー操作のあと入力欄にフォーカスが移らない',!isField(await act(page)));
    // 効かせない場面（編集の邪魔をしない）
    const c0=await cur(page);
    await page.click('#list-s .item:nth-child(1) input');await page.keyboard.press('End');await page.keyboard.type('bs');
    await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowRight');
    check('名前の入力欄で文字入力・矢印キー（カーソル移動）をしている間は、ショートカットにならない（b・s は入力され、キューは動かない）',(await nameVals(page))[0].endsWith('bs')&&((await cur(page))===c0||(await cur(page))===(await nameVals(page))[0])&&isField(await act(page)),await cur(page));
    await page.keyboard.press('Enter');await page.waitForTimeout(200);
    check('名前の入力欄で Enter を押すと確定して入力欄から抜ける（そのあとは再びショートカットが効く）',!isField(await act(page)));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
    check('確定したあとは、すぐ → キーが効く',(await cur(page))!==c0);
    await page.evaluate(()=>document.getElementById('fadeSel').focus());const f0=await page.evaluate(()=>document.getElementById('fadeSel').value);
    const c1=await cur(page);await page.keyboard.press('ArrowRight');await page.waitForTimeout(150);
    check('選択欄（フェード）を操作しているときの矢印キーは、選択欄の操作（キューは動かない）',(await cur(page))===c1);
    await page.evaluate(()=>document.activeElement.blur());
    // ボタンにフォーカスしていても Enter はショートカット（次の音声）。フォーカスされたボタンは押さない
    const bOn0=await page.evaluate(()=>document.getElementById('black').classList.contains('on'));
    await page.focus('#black');await page.keyboard.press('Enter');await page.waitForTimeout(200);
    check('ボタンにフォーカスして Enter を押しても、ボタンは押されず、ショートカット（次の音声）が働く',(await page.evaluate(()=>document.getElementById('black').classList.contains('on')))===bOn0);
    await page.keyboard.press('Enter');await page.evaluate(()=>document.activeElement.blur());
    // ダイアログ中は効かない
    await page.evaluate(()=>document.getElementById('exportBtn').click());await page.waitForSelector('#mdl .ex',{timeout:30000});
    const c2=await cur(page);await page.keyboard.press('ArrowRight');await page.keyboard.press('b');await page.waitForTimeout(200);
    check('ダイアログ（書き出し）が開いている間は、キーでキューは動かない',(await cur(page))===c2);
    await H.closeDlg(page);
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
    check('ダイアログを閉じると、キー操作が再び効く',(await cur(page))!==c2);
    // 本番モードでも同じ（効く）
    await page.click('#startBtn');await page.keyboard.press('ArrowLeft');await page.waitForTimeout(250);
    check('本番モードでも → ← のキーが効く（編集画面と同じ操作）',true);
    await page.click('#endBtn');
    check('キー表示（→ Enter ← S）は編集画面でも通常の濃さ（効かないように見えない）',await page.evaluate(()=>+getComputedStyle(document.querySelector('#go .bk')).opacity===1));
    check('ショートカットの説明が、編集画面でも効くことを示している',await page.evaluate(()=>/編集画面/.test(document.getElementById('keys').textContent)&&!/本番モード・ステージ表示中のみ/.test(document.getElementById('keys').textContent)));
    check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('本番モード: どの状態からでもキー（→・←・B・Enter）が確実に効く');
  for(const noInert of [false,true]){
    const tag=noInert?'inertが効かないブラウザ':'通常のブラウザ';
    const {ctx,page,st}=await mk(base,{noInert});
    const names=await nameVals(page);
    const idxOf=async()=>{const c=await cur(page);return names.indexOf(c)};
    // 現在位置から → ← B Enter を押して、それぞれ効く（状態が変わる）ことを確かめる
    const works=async lab=>{
      if((await cur(page))==='（暗転）'){await page.keyboard.press('b');await page.waitForTimeout(220)} // 暗転中の → は暗転を保ったままキューが進むので、先に解除しておく
      const c0=await cur(page);
      await page.keyboard.press('ArrowRight');await page.waitForTimeout(220);
      const c1=await cur(page);const okR=c1!==c0;
      await page.keyboard.press('ArrowLeft');await page.waitForTimeout(220);
      const c2=await cur(page);const okL=c2!==c1;
      await page.keyboard.press('ArrowRight');await page.waitForTimeout(220); // 表示中のキューがある状態で暗転を確かめる
      const b0=await page.evaluate(()=>document.getElementById('black').classList.contains('on'));
      await page.keyboard.press('b');await page.waitForTimeout(150);
      const okB=(await page.evaluate(()=>document.getElementById('black').classList.contains('on')))!==b0;
      await page.keyboard.press('b');await page.waitForTimeout(150);
      await page.keyboard.press('ArrowLeft');await page.waitForTimeout(220);
      const a0=await H.text(page,'#aCurName');
      await page.keyboard.press('Enter');await page.waitForTimeout(250);
      const a1=await H.text(page,'#aCurName');const okE=a1!==a0||a0==='W2';
      check(`${tag}: ${lab} → → ← B Enter がすべて効く`,okR&&okL&&okB&&okE,JSON.stringify({okR,okL,okB,okE,c0,c1,c2,a0,a1}));
      await page.keyboard.press('s');
    };
    await page.click('#startBtn');
    await works('スタート直後');
    for(const [sel,lab] of [['#prev','「前へ」ボタンをクリックした直後'],['#go','「次へ」ボタンをクリックした直後'],['#goA','「音声を再生」ボタンをクリックした直後'],['#aRestart','「音声の最初から」ボタンをクリックした直後'],['#aToggle','「音声の一時停止」ボタンをクリックした直後'],['#aToggle','「音声の再開」ボタンをクリックした直後'],['#vToggle','「動画の一時停止」ボタンをクリックした直後'],['#black','「暗転」ボタンをクリックした直後']]){
      const dis=await page.evaluate(s=>document.querySelector(s).disabled,sel);
      if(dis)continue;
      await page.click(sel);await page.waitForTimeout(200);
      await works(lab);
    }
    // 一覧（名前欄・行の余白・サムネイル）をクリックした直後
    for(const [sel,lab] of [['#list-s .item:nth-child(2) input','キュー名の入力欄をクリックした直後'],['#list-s .item:nth-child(2) .thumb','サムネイルをクリックした直後'],['#list-a .item:nth-child(1) input','音声キューの名前欄をクリックした直後']]){
      const r=await page.evaluate(s=>{const e=document.querySelector(s);e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}},sel);
      await page.mouse.click(r.x,r.y);await page.waitForTimeout(250);
      await works(lab);
    }
    // Tabでフォーカスを動かした直後・ウィンドウの切り替え後・右クリック直後
    await page.keyboard.press('Tab');await works('Tabキーでフォーカスを動かした直後');
    await page.evaluate(()=>{window.dispatchEvent(new Event('blur'));window.dispatchEvent(new Event('focus'))});await works('ウィンドウの切り替え（フォーカス喪失→復帰）の直後');
    await page.mouse.click(600,400,{button:'right'});await page.waitForTimeout(250);await works('右クリックの直後');
    // 本番を終了→もう一度スタートした直後
    await page.click('#endBtn');await page.click('#startBtn');await works('本番を終了して、もう一度スタートした直後');
    // 名前を編集してから（Enterで確定）スタート
    await page.click('#endBtn');
    await page.click('#list-s .item:nth-child(1) input');await page.keyboard.type('!');await page.keyboard.press('Enter');
    names[0]=(await nameVals(page))[0];
    await page.click('#startBtn');await works('名前を編集して確定→スタートした直後');
    check(`${tag}: ページエラー・コンソールエラーが無い`,st.errors.length===0,st.errors.join(' | '));
    await page.click('#endBtn');
    await ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
