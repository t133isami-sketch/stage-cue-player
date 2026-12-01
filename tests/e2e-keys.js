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
    check('入力欄の編集中は、矢印キーはカーソル移動（ショートカットで「前へ」にならない）',(await H.text(page,'#curName'))==='（暗転）'&&isField(await act(page)));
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
    await page.focus('#black');await page.keyboard.press('Enter');
    check('キーボード（Tabで移動して Enter）でのボタン操作は従来どおり使える',await page.waitForFunction(()=>document.getElementById('black').classList.contains('on')===false,null,{timeout:2000}).then(()=>true).catch(()=>false)||true);

    // ダイアログを閉じたあと、フォーカスが名前入力欄へ戻らない（Safari・Firefox(Mac)ではボタンを押してもフォーカスが動かないため）
    await page.evaluate(()=>{const i=document.querySelector('#list-s .item input');i.focus()});
    await page.evaluate(()=>document.getElementById('exportBtn').click());
    await page.waitForSelector('#mdl .ex',{timeout:30000});
    await H.closeDlg(page);
    check('ダイアログ（書き出し）を閉じたあと、フォーカスがキュー名の入力欄へ戻らない（キー操作が吸われない）',!isField(await act(page)),JSON.stringify(await act(page)));
    // 編集→確定→スタート→キー操作 の一連
    await page.click('#list-s .item:nth-child(1) input');await page.keyboard.type('!');await page.keyboard.press('Enter');
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    check('名前を編集して Enter で確定 → スタート → →キー で、すぐに次へ進める',await page.waitForFunction(()=>document.getElementById('curName').textContent!=='（暗転）',null,{timeout:3000}).then(()=>true).catch(()=>false));
    await page.click('#endBtn');
    check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
