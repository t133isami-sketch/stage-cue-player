/* ブラウザE2Eテスト: 実地確認（第3弾）の再現テスト
 * 終了暗転・B暗転での音声の扱い／ドラッグでは次へ・前へにならない（左右・操作画面と出力画面）／音声の再生先を1か所に統一（出力画面接続時は出力のみ・
 * 出力画面が複数あっても1つだけ・出力の開始が遅くても操作側で重ねて鳴らさない）／同名プロジェクトの区別／現状の仕様の記録（フェードの共有範囲・開始位置）。
 * 実行: node tests/e2e-field3.js */
'use strict';
const H=require('./helpers.js');
const {check,head}=H;
const {chromium}=H;
const fs=H.fs;

async function newCtx(opt={}){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport:opt.viewport||{width:1366,height:768},acceptDownloads:true});
  await ctx.addInitScript(([slow])=>{
    try{window.showSaveFilePicker=undefined}catch(e){}
    window.__plays=[];
    const op=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      window.__plays.push({tag:this.tagName,at:Math.round(performance.now())});
      // 出力画面の音声の開始が遅い環境の再現（window.__slowAudio ミリ秒）
      if(window.__slowAudio&&this.tagName==='AUDIO'&&/output=1/.test(location.search)){const a=arguments,me=this,ms=window.__slowAudio;return new Promise((res,rej)=>setTimeout(()=>op.apply(me,a).then(res,rej),ms))}
      return op.apply(this,arguments);
    };
    const oc=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)window.__dlName=this.download;return oc.apply(this,arguments)};
  },[0]);
  return ctx;
}
async function mk(base,{files=[],project='第3弾班',ctx,fade='0'}={}){
  ctx=ctx||await newCtx();
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  await H.newProject(page,st,project);await H.openProject(page,st,project);
  if(files.length){await page.setInputFiles('#fileIn',files);await page.waitForFunction(n=>document.querySelectorAll('#list-s .item,#list-a .item').length>=n,files.length,{timeout:20000}).catch(()=>{})}
  await page.selectOption('#fadeSel',fade);
  return {ctx,page,st};
}
const cur=p=>H.text(p,'#curName');
const nameVals=(p,k='s')=>p.evaluate(k=>[...document.querySelectorAll('#list-'+k+' .item input')].map(i=>i.value),k);
const waitCur=(p,n,t=4000)=>p.waitForFunction(x=>document.getElementById('curName').textContent===x,n,{timeout:t}).then(()=>true).catch(()=>false);
const pngs=n=>Array.from({length:n},(_,i)=>({name:'P'+(i+1)+'.png',mimeType:'image/png',buffer:H.makePng('F3-'+i,[40*i%256,200-30*i,90+20*i])}));
const aState=p=>p.evaluate(()=>({lbl:document.getElementById('aCurLbl').textContent,time:document.getElementById('aTime').textContent}));
const aSec=async p=>{const t=await p.evaluate(()=>document.getElementById('aTime').textContent);const m=t.match(/^(\d+):(\d+)/);return m?(+m[1])*60+(+m[2]):0};
const audPlays=p=>p.evaluate(()=>window.__plays.filter(x=>x.tag==='AUDIO').length);
const outState=pop=>pop.evaluate(()=>{const l=document.getElementById('layer');return {n:l.children.length,op:+getComputedStyle(l).opacity}});

async function main(base){
  /* ================= 終了暗転・B暗転での音声 ================= */
  head('音声の扱い: 終了暗転（画面を進める操作）は音声に触らない／B暗転は音声を一時停止（位置保持）して解除で続きから');
  {
    const {ctx,page}=await mk(base,{files:pngs(3),project:'暗転音声班'});
    await page.setInputFiles('#fileInA',[H.makeAudio('LONGA',40,440)]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length===1);
    const names=await nameVals(page);
    const pop=await H.openOutput(ctx,page);await page.bringToFront();
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await waitCur(page,names[0]);
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent)&&/^0:0[1-9]/.test(document.getElementById('aTime').textContent),null,{timeout:8000}).catch(()=>{});
    await page.keyboard.press('ArrowRight');await waitCur(page,names[1]);
    check('画像→画像の「次へ」では音声は続く',(await aState(page)).lbl.includes('再生中')&&!(await aState(page)).lbl.includes('一時停止'));
    await page.keyboard.press('ArrowRight');await waitCur(page,names[2]);
    const t0=await aSec(page);
    await page.keyboard.press('ArrowRight');await waitCur(page,'（暗転）');
    await page.waitForTimeout(1600);
    let s=await aState(page);const t1=await aSec(page);
    check('最後まで進めた先の終了暗転でも、音声は止まらず流れ続ける（一時停止にも、0:00へのリセットにもならない）',s.lbl.includes('再生中')&&!s.lbl.includes('一時停止')&&t1>=t0+1,JSON.stringify({s,t0,t1}));
    const po=await outState(pop);
    check('終了暗転: 出力画面の映像は黒',po.n===0||po.op===0,JSON.stringify(po));
    await page.keyboard.press('ArrowRight');await waitCur(page,names[2]);
    await page.waitForTimeout(500);
    const t2=await aSec(page);
    check('終了暗転を解除しても、音声は続いている（最初から鳴り直さない）',(await aState(page)).lbl.includes('再生中')&&t2>=t1,JSON.stringify({t1,t2}));
    // B暗転: 一時停止（位置保持）→解除で続きから
    await page.keyboard.press('b');await waitCur(page,'（暗転）');
    await page.waitForTimeout(400);
    s=await aState(page);const tb=await aSec(page);
    await page.waitForTimeout(1500);
    const tb2=await aSec(page);
    check('B暗転: 音声は一時停止になり、位置が保持される（進まない・0:00に戻らない）',s.lbl.includes('一時停止')&&tb>=t2&&tb2===tb,JSON.stringify({s,t2,tb,tb2}));
    await page.keyboard.press('b');await waitCur(page,names[2]);
    await page.waitForTimeout(1500);
    const tr=await aSec(page);
    check('Bで暗転を解除すると、音声は止めた位置から続きが再生される',(await aState(page)).lbl.includes('再生中')&&!(await aState(page)).lbl.includes('一時停止')&&tr>=tb+1,JSON.stringify({tb,tr}));
    await ctx.close();
  }

  /* ================= ドラッグでは次へ・前へにならない ================= */
  head('本番中のドラッグ（左・右）は「次へ」「前へ」にならない（操作画面・出力画面）。ふつうのクリックは従来どおり');
  {
    const {ctx,page}=await mk(base,{files:pngs(4),project:'ドラッグ班'});
    const names=await nameVals(page);
    const pop=await H.openOutput(ctx,page);await page.bringToFront();
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');await waitCur(page,names[1]);
    const blank=await page.evaluate(()=>{const e=document.querySelector('.left>section:nth-of-type(1)>h2');const r=e.getBoundingClientRect();return {x:r.left+12,y:r.top+r.height/2}});
    const pv=await page.evaluate(()=>{const r=document.getElementById('pvBox').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}});
    const dragOn=async(pg,pt,button,dx=90,dy=40)=>{await pg.mouse.move(pt.x,pt.y);await pg.mouse.down({button});await pg.mouse.move(pt.x+dx,pt.y+dy,{steps:6});await pg.mouse.up({button});await pg.waitForTimeout(500)};
    await dragOn(page,blank,'left');
    check('操作画面: 余白での左ドラッグでは「次へ」にならない',(await cur(page))===names[1],await cur(page));
    await dragOn(page,pv,'left');
    check('操作画面: プレビュー上での左ドラッグでは「次へ」にならない',(await cur(page))===names[1],await cur(page));
    await dragOn(page,blank,'right');
    check('操作画面: 余白での右ドラッグでは「前へ」にならない',(await cur(page))===names[1],await cur(page));
    await dragOn(page,pv,'right');
    check('操作画面: プレビュー上での右ドラッグでも「前へ」にならない',(await cur(page))===names[1],await cur(page));
    await page.mouse.click(blank.x,blank.y);
    check('操作画面: ふつうの左クリックは「次へ」',await waitCur(page,names[2]));
    await page.mouse.click(blank.x,blank.y,{button:'right'});
    check('操作画面: ふつうの右クリックは「前へ」',await waitCur(page,names[1]));
    // 出力画面
    await pop.bringToFront();
    const pc={x:400,y:300};
    await dragOn(pop,pc,'left',120,60);
    check('出力画面: 左ドラッグ（ウィンドウ端をつかむ操作など）では「次へ」にならない',(await cur(page))===names[1],await cur(page));
    await dragOn(pop,pc,'right',120,60);
    check('出力画面: 右ドラッグでは「前へ」にならない',(await cur(page))===names[1],await cur(page));
    await pop.mouse.click(pc.x,pc.y);
    check('出力画面: ふつうの左クリックは「次へ」',await waitCur(page,names[2]));
    await pop.mouse.click(pc.x,pc.y,{button:'right'});
    check('出力画面: ふつうの右クリックは「前へ」',await waitCur(page,names[1]));
    await ctx.close();
  }

  /* ================= 音声の再生先を1か所に ================= */
  head('音声の再生先: 出力画面が接続中は出力側だけ（操作側は鳴らさない）／出力が複数でも1つだけ／出力の開始が遅くても重ならない／未接続は操作側だけ');
  {
    const {ctx,page}=await mk(base,{project:'再生先班'});
    await page.setInputFiles('#fileInA',[H.makeAudio('DA1',8,440),H.makeAudio('DA2',8,520)]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length===2);
    // 出力未接続: 操作側だけ
    await page.evaluate(()=>{window.__plays=[]});
    await page.click('#list-a .item .ops button:first-child');
    await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent));
    await page.waitForTimeout(800);
    check('出力画面が未接続のときは、操作画面で音声が鳴る（1系統）',(await audPlays(page))===1,String(await audPlays(page)));
    await page.keyboard.press('s');await page.waitForTimeout(300);
    // 出力1つ（通常の速さ）
    const p1=await H.openOutput(ctx,page);await page.bringToFront();
    await page.evaluate(()=>{window.__plays=[]});await p1.evaluate(()=>{window.__plays=[]});
    await page.click('#list-a .item .ops button:first-child');
    await page.waitForTimeout(3800);
    check('出力画面が接続中: 編集画面での試し再生は、出力画面でだけ鳴る（操作側は鳴らさない）',(await audPlays(page))===0&&(await audPlays(p1))===1,`control=${await audPlays(page)} out=${await audPlays(p1)}`);
    await page.keyboard.press('s');await page.waitForTimeout(300);
    // 出力の開始が遅い（読み込みに時間がかかる）
    await p1.evaluate(()=>{window.__slowAudio=3600});
    await page.evaluate(()=>{window.__plays=[]});await p1.evaluate(()=>{window.__plays=[]});
    await page.click('#list-a .item .ops button:first-child');
    await page.waitForTimeout(6500);
    check('出力画面の音の開始が遅くても、操作側が代わりに鳴らして二重にならない',(await audPlays(page))===0&&(await audPlays(p1))>=1,`control=${await audPlays(page)} out=${await audPlays(p1)}`);
    await page.keyboard.press('s');await page.waitForTimeout(300);
    await p1.evaluate(()=>{window.__slowAudio=0});
    // 出力が2つ
    const [p2]=await Promise.all([ctx.waitForEvent('page'),page.click('#openOut')]);await p2.waitForLoadState();
    await page.waitForTimeout(1800);
    await page.bringToFront();
    for(const x of [page,p1,p2])await x.evaluate(()=>{window.__plays=[]});
    await page.click('#startBtn');await page.click('#list-a .item .ops button:first-child');
    await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent));
    await page.waitForTimeout(1500);
    const n=[await audPlays(page),await audPlays(p1),await audPlays(p2)];
    check('出力画面が2つ開いていても、音声は1つの画面だけで鳴る（操作側は鳴らさない）',n[0]===0&&n[1]+n[2]===1,JSON.stringify(n));
    await page.keyboard.press('Enter');await page.waitForTimeout(2500);
    const n2=[await audPlays(page),await audPlays(p1),await audPlays(p2)];
    check('次の音声へ進んでも、再生先は1つの画面だけ（合計2回の再生が同じ画面）',n2[0]===0&&(n2[1]===2||n2[2]===2),JSON.stringify(n2));
    await page.keyboard.press('s');
    await ctx.close();
  }

  /* ================= 同名プロジェクトの区別 ================= */
  head('同名プロジェクト: 作成時の注意・作成日時の表示・取り込みの競合ダイアログで対象を明示');
  {
    const ctx=await newCtx();const page=await ctx.newPage();const st={};H.wire(page,st);
    await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
    await H.newProject(page,st,'同じ班');await H.newProject(page,st,'同じ班').catch(()=>{});
    await page.waitForFunction(()=>document.querySelectorAll('.pcard').length>=2,null,{timeout:8000}).catch(()=>{});
    const toast=await H.toastText(page);
    check('同じ名前のプロジェクトを作ると、注意が表示される（作成はできる）',(await page.$$('.pcard')).length===2&&/同じ名前/.test(toast),toast);
    const pm=await page.evaluate(()=>[...document.querySelectorAll('.pcard .pm')].map(e=>e.textContent));
    check('ホームのカードに、作成日時が表示される（キュー件数が同じでも見分けられる材料）',pm.every(t=>/作成\s*\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}/.test(t))&&pm[0]!==pm[1]&&pm.every(t=>/同名 [12]\/2/.test(t)),JSON.stringify(pm));
    await page.evaluate(()=>document.querySelectorAll('.pcard .open')[0].click());await page.waitForFunction(()=>!document.body.classList.contains('home'));
    const opts=await page.evaluate(()=>[...document.querySelectorAll('#projSel option')].map(o=>o.textContent));
    check('プロジェクト切り替えの選択欄で、同名のものが作成日時つきで区別できる',opts.length===2&&opts[0]!==opts[1]&&opts.every(t=>/作成/.test(t)&&/同名 [12]\/2/.test(t)),JSON.stringify(opts));
    await page.evaluate(()=>document.getElementById('homeBtn').click());await page.waitForFunction(()=>document.body.classList.contains('home'));
    // 書き出して同じプロジェクトを取り込む → 競合ダイアログ
    await page.evaluate(()=>document.querySelectorAll('.pcard .exp')[1].click());
    await page.waitForSelector('#mdl .ex.keep',{timeout:30000});
    const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#mdl .ex[data-i="0"]')]);
    const zp=await dl.path();const buf=fs.readFileSync(zp);const fname=await page.evaluate(()=>window.__dlName);
    await H.closeDlg(page);
    const zf={name:fname||'x.zip',mimeType:'application/zip',buffer:buf};
    await page.setInputFiles('#pkgIn',zf);
    await page.waitForSelector('#mdl',{timeout:15000});
    const t=await H.dlgText(page);
    check('取り込みの競合ダイアログに、上書きされる対象（名前・作成日時・キュー件数）が示される',/同じ班/.test(t)&&/作成\s*\d{4}\/\d{1,2}\/\d{1,2}/.test(t)&&/画面キュー\s*\d+件/.test(t),t.slice(0,300));
    check('競合ダイアログに「同名の別プロジェクトがあるときは作成日時で見分ける」旨がある',/同名|作成日時/.test(t)&&/他の|ほかの|別の/.test(t),t.slice(0,300));
    await H.closeDlg(page).catch(async()=>{await page.click('#mdl .mc')});
    await ctx.close();
  }

  /* ================= 現状の仕様の記録（修正はしない） ================= */
  head('現状の仕様の記録: フェードはアプリ全体で共有の1設定（書き出しZIPには含まれない）／スタートの位置はプレビューの位置と共有');
  {
    const {ctx,page,st}=await mk(base,{files:pngs(3),project:'仕様A',fade:'1'});
    // 2つ目のプロジェクト
    await page.evaluate(()=>document.getElementById('homeBtn').click());await page.waitForFunction(()=>document.body.classList.contains('home'));
    await H.newProject(page,st,'仕様B');
    await page.waitForFunction(()=>document.querySelectorAll('.pcard').length>=2,null,{timeout:8000}).catch(()=>{});
    await page.evaluate(()=>[...document.querySelectorAll('.pcard')].find(c=>c.querySelector('.pn').textContent==='仕様B').querySelector('.open').click());
    await page.waitForFunction(()=>!document.body.classList.contains('home'));
    check('現状: フェードの設定はプロジェクトごとではなく、アプリ全体で共有（Aで1秒にするとBも1秒）',(await page.$eval('#fadeSel',e=>e.value))==='1');
    await page.reload();await page.waitForSelector('#pgrid',{state:'attached'});
    await page.evaluate(()=>[...document.querySelectorAll('.pcard')].find(c=>c.querySelector('.pn').textContent==='仕様A').querySelector('.open').click());
    await page.waitForFunction(()=>!document.body.classList.contains('home'));
    check('現状: フェードの設定は再読み込みしても保持される',(await page.$eval('#fadeSel',e=>e.value))==='1');
    // 書き出し→全体設定を変更→取り込み: ZIPのフェードは復元されない
    await page.evaluate(()=>document.getElementById('homeBtn').click());await page.waitForFunction(()=>document.body.classList.contains('home'));
    await page.evaluate(()=>[...document.querySelectorAll('.pcard')].find(c=>c.querySelector('.pn').textContent==='仕様A').querySelector('.exp').click());
    await page.waitForSelector('#mdl .ex.keep',{timeout:30000});
    const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#mdl .ex[data-i="0"]')]);
    const buf=fs.readFileSync(await dl.path());const fname=await page.evaluate(()=>window.__dlName);
    await H.closeDlg(page);
    await page.evaluate(()=>[...document.querySelectorAll('.pcard')].find(c=>c.querySelector('.pn').textContent==='仕様A').querySelector('.open').click());
    await page.waitForFunction(()=>!document.body.classList.contains('home'));
    await page.selectOption('#fadeSel','0');
    await page.evaluate(()=>document.getElementById('homeBtn').click());await page.waitForFunction(()=>document.body.classList.contains('home'));
    await page.setInputFiles('#pkgIn',{name:fname||'x.zip',mimeType:'application/zip',buffer:buf});
    await page.waitForSelector('#mdl',{timeout:15000});
    await page.click('#mdl [data-v="copy"], #mdl button:has-text("コピーとして追加")').catch(()=>{});
    await page.waitForFunction(()=>!document.getElementById('mdl')||/取り込み/.test(document.body.textContent),null,{timeout:15000}).catch(()=>{});
    await page.waitForTimeout(1200);
    await page.evaluate(()=>[...document.querySelectorAll('.pcard')].filter(c=>c.querySelector('.pn').textContent==='仕様A').pop().querySelector('.open').click());
    await page.waitForFunction(()=>!document.body.classList.contains('home'));
    check('現状: 書き出しZIPにはフェード設定が含まれない（1秒で書き出し→全体を「なし」にして取り込むと「なし」のまま）',(await page.$eval('#fadeSel',e=>e.value))==='0');
    // 開始位置はプレビュー位置と共有
    await page.evaluate(()=>{document.querySelectorAll('#list-s .item .ops button:first-child')[2].click()});
    await page.waitForTimeout(400);
    const names=await nameVals(page);
    await page.click('#startBtn');
    check('現状: プレビューで3番目へジャンプしてからスタートすると、本番は3番目から始まる（スタートで1番目に戻らない）',(await cur(page))===names[2],await cur(page));
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.body.classList.contains('live'));
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    check('現状: 本番を終了すると位置は開始前に戻り、スタートし直すと1番目から',await waitCur(page,names[0]));
    await ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
