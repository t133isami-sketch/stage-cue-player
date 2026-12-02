/* ブラウザE2Eテスト（Playwright + Chromium）その4: 出力画面の表示 全パターン検証
 * 「出力画面に問題なく表示されるか」を、メディア種類・遷移・フェード・開閉・全画面・サイズ・異常系・操作の混在・再現性の各観点で確認する。
 * 表示の確認は DOM の状態に加えて、出力画面のスクリーンショットのピクセル（黒帯の付き方・欠け・はみ出し）で行う。
 * 実行: node tests/e2e-display.js */
'use strict';
const H=require('./helpers.js');
const {check,head,results}=H;
const zlib=require('zlib'),fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process');

/* ================= テスト素材 ================= */
const YEL=[255,255,0],BLK=[0,0,0],WHT=[255,255,255];
const C={L:[200,30,30],P:[30,170,30],S:[40,60,220]};
function chunk(type,data){const t=Buffer.from(type),l=Buffer.alloc(4);l.writeUInt32BE(data.length);const c=Buffer.alloc(4);c.writeUInt32BE(zlib.crc32(Buffer.concat([t,data]))>>>0);return Buffer.concat([l,t,data,c])}
// 黄色い枠つきの単色PNG（枠が見えれば「欠けていない」、枠の外が黒なら「はみ出していない」と判定できる）
function framedPng(w,h,inner,bw=10){
  const row=w*3+1,raw=Buffer.alloc(row*h);
  for(let y=0;y<h;y++){
    for(let x=0;x<w;x++){
      const c=(x<bw||x>=w-bw||y<bw||y>=h-bw)?YEL:inner,o=y*row+1+x*3;raw[o]=c[0];raw[o+1]=c[1];raw[o+2]=c[2];
    }
  }
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w,0);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
// スクリーンショット（PNG, 8bit, 非インターレース）を読む
function decodePng(buf){
  let p=8,w=0,h=0,ct=0;const idat=[];
  while(p<buf.length){
    const len=buf.readUInt32BE(p),type=buf.toString('latin1',p+4,p+8),d=buf.subarray(p+8,p+8+len);
    if(type==='IHDR'){w=d.readUInt32BE(0);h=d.readUInt32BE(4);ct=d[9]}
    else if(type==='IDAT')idat.push(d);
    p+=12+len;
  }
  const bpp=ct===6?4:3,raw=zlib.inflateSync(Buffer.concat(idat)),stride=w*bpp,out=Buffer.alloc(stride*h);
  for(let y=0;y<h;y++){
    const f=raw[y*(stride+1)],src=raw.subarray(y*(stride+1)+1,(y+1)*(stride+1)),dst=out.subarray(y*stride,(y+1)*stride),up=y?out.subarray((y-1)*stride,y*stride):null;
    for(let i=0;i<stride;i++){
      const a=i>=bpp?dst[i-bpp]:0,b=up?up[i]:0,c=up&&i>=bpp?up[i-bpp]:0;
      let v=src[i];
      if(f===1)v+=a;else if(f===2)v+=b;else if(f===3)v+=(a+b)>>1;
      else if(f===4){const pp=a+b-c,pa=Math.abs(pp-a),pb=Math.abs(pp-b),pc=Math.abs(pp-c);v+=(pa<=pb&&pa<=pc)?a:(pb<=pc?b:c)}
      dst[i]=v&255;
    }
  }
  return {w,h,at:(x,y)=>{x=Math.max(0,Math.min(w-1,Math.round(x)));y=Math.max(0,Math.min(h-1,Math.round(y)));const o=(y*w+x)*bpp;return [out[o],out[o+1],out[o+2]]}};
}
const near=(a,b,tol=45)=>a.every((v,i)=>Math.abs(v-b[i])<=tol);
function makeVid(name,w,h,color,secs=40){
  const out=path.join(os.tmpdir(),`scp-disp-${process.pid}-${name}.webm`);
  const r=cp.spawnSync('ffmpeg',['-loglevel','error','-y','-f','lavfi','-i',`color=c=${color}:size=${w}x${h}:rate=10`,'-f','lavfi','-i','sine=frequency=330:sample_rate=22050',
    '-vf','drawbox=x=0:y=0:w=iw:h=ih:color=yellow:t=14','-t',String(secs),'-c:v','libvpx','-b:v','300k','-c:a','libvorbis',out]);
  if(r.status!==0||!fs.existsSync(out))return null;
  const buffer=fs.readFileSync(out);fs.rmSync(out,{force:true});
  return {name:name+'.webm',mimeType:'video/webm',buffer};
}
const F={
  imgL:{name:'IMG-L.png',mimeType:'image/png',buffer:framedPng(800,450,C.L)},   // 横長 16:9
  imgP:{name:'IMG-P.png',mimeType:'image/png',buffer:framedPng(450,800,C.P)},   // 縦長 9:16
  imgS:{name:'IMG-S.png',mimeType:'image/png',buffer:framedPng(600,600,C.S)},   // 正方形
  vidL:makeVid('VID-L',320,180,'red'),
  vidP:makeVid('VID-P',180,320,'green'),
  aud:H.makeAudio('AUD-ONLY',20,523),
  aud2:H.makeAudio('AUD-TWO',20,659),
};
const AR={L:16/9,P:9/16,S:1};
const NW={L:800,P:450,S:600};         // 画像の横幅（どの画像が出ているかの識別に使う）
const VW={L:320,P:180};               // 動画の横幅

/* ================= 共通操作 ================= */
const profiles=[];
// 動画の自動再生ブロックの再現（ユーザー操作があるまで音あり再生を拒否）と、再生要素の記録
const SPY=opt=>{
  window.__els=[];window.__ug=!opt.block;
  window.__bclog=[];{const o=BroadcastChannel.prototype.postMessage;BroadcastChannel.prototype.postMessage=function(m){try{if(m&&['show','black','hb','hbAck','pong','ping','next','prev','audio','audioStop'].includes(m.type))window.__bclog.push([Math.round(performance.now()),m.type,m.fade,m.resync?'R':'',m.shown])}catch(e){}return o.apply(this,arguments)}}
  const op=HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play=function(){
    window.__els.push(this);
    if(opt.block&&!this.muted&&!window.__ug)return Promise.reject(new DOMException('blocked','NotAllowedError'));
    return op.apply(this,arguments);
  };
  if(opt.block)['pointerdown','click','keydown'].forEach(e=>addEventListener(e,()=>{window.__ug=true},true));
};
async function mk(base,files,opt={}){
  const prof=H.tmpProfile();profiles.push(prof);
  const ctx=await H.launch(prof,opt.launch||{});
  await ctx.addInitScript(SPY,{block:!!opt.block});
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(opt.url||H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  await H.newProject(page,st,'表示検証班');await H.openProject(page,st,'表示検証班');
  const nS=files.filter(f=>!/^AUD/.test(f.name)).length,nA=files.length-nS;
  if(files.length){
    if(files.some(f=>f.raw))await H.addRaw(page,files);else await page.setInputFiles('#fileIn',files); // raw: 追加時の検証を通らない壊れたファイル（追加後に壊れた場合の本番警告を検証）
    await page.waitForFunction(([s,a])=>document.querySelectorAll('#list-s .item').length>=s&&document.querySelectorAll('#list-a .item').length>=a,[nS,nA],{timeout:20000}).catch(()=>{});
  }
  for(const k of (opt.specials||[])){await page.click(`[data-sp=${k}]`);await page.waitForTimeout(150)}
  if(opt.fade!==undefined)await page.selectOption('#fadeSel',String(opt.fade));
  return {ctx,page,st,prof};
}
const cur=page=>H.text(page,'#curName');
const names=(page,k)=>page.evaluate(k=>[...document.querySelectorAll('#list-'+k+' .item input')].map(i=>i.value),k);
const jump=async(page,i)=>{await page.click(`#list-s .item:nth-child(${i}) .ops button:nth-of-type(1)`)};
const ctlKey=async(page,k)=>{await page.bringToFront();await page.keyboard.press(k)};
// 出力画面の状態を調べる
const outState=pop=>pop.evaluate(()=>{
  const l=document.getElementById('layer'),m=l.querySelector('img,video'),d=l.querySelector(':scope>div');
  return {op:+getComputedStyle(l).opacity,n:l.children.length,tag:m?m.tagName:(d?'DIV':''),
    w:m?(m.naturalWidth||m.videoWidth||0):0,ready:m?(m.tagName==='VIDEO'?m.readyState>=2&&m.currentTime>0.15:m.complete&&m.naturalWidth>0):false,
    paused:m&&m.tagName==='VIDEO'?m.paused:null,bg:d?getComputedStyle(d).backgroundColor:''};
});
// 期待する状態になるまで待つ（img:横幅 / vid:横幅 / white / blackdiv / none / dark）
async function waitOut(pop,want,timeout=7000){
  return pop.waitForFunction(w=>{
    const l=document.getElementById('layer'),m=l.querySelector('img,video'),d=l.querySelector(':scope>div'),op=+getComputedStyle(l).opacity;
    if('img' in w)return m&&m.tagName==='IMG'&&m.naturalWidth===w.img&&m.complete&&op===1;
    if('vid' in w)return m&&m.tagName==='VIDEO'&&m.videoWidth===w.vid&&m.readyState>=2&&m.currentTime>0.15&&op===1;
    if('white' in w)return d&&getComputedStyle(d).backgroundColor==='rgb(255, 255, 255)'&&op===1;
    if('blackdiv' in w)return d&&getComputedStyle(d).backgroundColor==='rgb(0, 0, 0)'&&op===1;
    if('none' in w)return l.children.length===0&&op===1;
    if('dark' in w)return l.children.length===0&&op===0;
    return false;
  },want,{timeout}).then(()=>true).catch(()=>false);
}
const shot=async pop=>decodePng(await pop.screenshot({type:'png'}));
// メディアが「欠けず・はみ出さず・中央に」収まっているか（黄色い枠の位置と枠の外の黒で判定）
async function fitCheck(pop,W,Hh,ar,inner,tol=60){
  const s=await shot(pop);
  let w,h;if(W/Hh>ar){h=Hh;w=Hh*ar}else{w=W;h=W/ar}
  const x0=(W-w)/2,y0=(Hh-h)/2,x1=x0+w,y1=y0+h,mx=W/2,my=Hh/2,bad=[];
  const t=(nm,px,exp)=>{if(!near(px,exp,tol))bad.push(`${nm}=${px}≠${exp}`)};
  t('中央',s.at(mx,my),inner);
  t('左枠',s.at(x0+4,my),YEL);t('右枠',s.at(x1-5,my),YEL);t('上枠',s.at(mx,y0+4),YEL);t('下枠',s.at(mx,y1-5),YEL);
  t('左上隅',s.at(x0+4,y0+4),YEL);t('右下隅',s.at(x1-5,y1-5),YEL);
  if(x0>=6){t('左外',s.at(x0-4,my),BLK);t('右外',s.at(x1+4,my),BLK)}
  if(y0>=6){t('上外',s.at(mx,y0-4),BLK);t('下外',s.at(mx,y1+4),BLK)}
  return {ok:bad.length===0,bad:bad.join(' / ')+` (rect ${x0.toFixed(0)},${y0.toFixed(0)}-${x1.toFixed(0)},${y1.toFixed(0)} viewport ${s.w}x${s.h})`};
}
const centerIs=async(pop,exp,tol=45)=>{const s=await shot(pop);return near(s.at(s.w/2,s.h/2),exp,tol)};
const setView=async(pop,w,h)=>{await pop.setViewportSize({width:w,height:h});await pop.waitForFunction(([a,b])=>innerWidth===a&&innerHeight===b,[w,h],{timeout:5000}).catch(()=>{});await pop.waitForTimeout(150)};
const isFS=pop=>pop.evaluate(()=>!!document.fullscreenElement);
const clearToasts=page=>page.evaluate(()=>{const t=document.getElementById('toasts');if(t)t.innerHTML=''});
const errs=(st,name)=>check(name,st.errors.length===0,st.errors.join(' | '));

const want=n=>!process.env.ONLY||process.env.ONLY.split(',').includes(String(n));
// 本番中はフェード設定をロックしているので、変えるときは本番を終えてから設定し、本番を始め直す
async function setFade(page,f){const live=await page.evaluate(()=>document.body.classList.contains('live'));if(live)await page.click('#endBtn');await page.selectOption('#fadeSel',f);if(live)await page.click('#startBtn')}
async function main(base){
  const hasVid=!!(F.vidL&&F.vidP),hasAud=!!(F.aud&&F.aud2);
  check('準備: テスト用の動画・音声（ffmpeg）を生成できた',hasVid&&hasAud);
  const ALL=[F.imgL,F.imgP,F.imgS,F.vidL,F.vidP,F.aud].filter(Boolean);
  // 画面キュー: 1 IMG-L / 2 IMG-P / 3 IMG-S / 4 VID-L / 5 VID-P / 6 黒画面 / 7 白画面 / 8 無表示 、音声キュー: AUD-ONLY
  const SPEC=['black','white','none'];

  if(want(1)){
  /* ---------------------------------------------------------------- 1. メディアの種類 */
  head('1. メディアの種類（画像 横長・縦長・正方形／動画 横長・縦長／特殊キュー／音声のみ）');
  {
    const {ctx,page,st}=await mk(base,ALL,{specials:SPEC,fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();
    check('1-0: 画面キュー8件・音声キュー1件が並んだ',(await H.itemCount(page,'s'))===8&&(await H.itemCount(page,'a'))===1);
    for(const [k,i] of [['L',1],['P',2],['S',3]]){
      await jump(page,i);
      const okw=await waitOut(pop,{img:NW[k]});
      const r=await fitCheck(pop,1280,720,AR[k],C[k]);
      check(`1-${i}: 画像（${{L:'横長',P:'縦長',S:'正方形'}[k]}）が出る・欠けず/はみ出さず中央に黒帯つきで収まる`,okw&&r.ok,r.bad);
    }
    if(hasVid)for(const [k,i] of [['L',4],['P',5]]){
      await jump(page,i);
      const okw=await waitOut(pop,{vid:VW[k]});
      await pop.waitForTimeout(500);
      const s1=await outState(pop);await pop.waitForTimeout(400);
      const t0=await pop.evaluate(()=>document.querySelector('#layer video').currentTime);
      await pop.waitForTimeout(500);
      const t1=await pop.evaluate(()=>document.querySelector('#layer video').currentTime);
      const r=await fitCheck(pop,1280,720,AR[k],k==='L'?[255,0,0]:[0,128,0],90);
      check(`1-${i}: 動画（${k==='L'?'横長':'縦長'}）が出て再生が進み、欠けず/はみ出さず収まる`,okw&&!s1.paused&&t1>t0&&r.ok,`paused=${s1.paused} t=${t0}→${t1} ${r.bad}`);
    }
    await jump(page,6);
    check('1-6: 特殊キュー「黒画面」: 全面が黒',await waitOut(pop,{blackdiv:1})&&await centerIs(pop,BLK));
    await jump(page,7);
    check('1-7: 特殊キュー「白画面」: 全面が白（枠・黒帯なし）',await waitOut(pop,{white:1})&&await (async()=>{const s=await shot(pop);return [[2,2],[s.w-3,2],[2,s.h-3],[s.w-3,s.h-3],[s.w/2,s.h/2]].every(([x,y])=>near(s.at(x,y),WHT,10))})());
    await jump(page,1);await waitOut(pop,{img:800});
    await jump(page,8);
    check('1-8: 特殊キュー「無表示」: 直前の画像が消えて何も出ない（黒）',await waitOut(pop,{none:1})&&(await pop.$$('#layer img,#layer video')).length===0&&await centerIs(pop,BLK));
    if(hasAud){
      await jump(page,2);await waitOut(pop,{img:450});
      await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');
      const played=await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0.1),null,{timeout:8000}).then(()=>true).catch(()=>false);
      const st1=await outState(pop);
      check('1-9: 音声のみのキュー: 出力画面で音声が鳴り、画面（直前の画像）は変わらない',played&&st1.tag==='IMG'&&st1.w===450&&(await H.text(page,'#aCurName'))==='AUD-ONLY'&&(await cur(page))===(await page.evaluate(()=>document.querySelectorAll('#list-s .item input')[1].value)),JSON.stringify(st1));
      await page.keyboard.press('s');
      check('1-10: 音声の停止で鳴り止み、画面は変わらない',await pop.waitForFunction(()=>!window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused),null,{timeout:5000}).then(()=>true).catch(()=>false)&&(await outState(pop)).w===450);
    }
    errs(st,'1-11: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }

  }
  if(want(2)){
  /* ---------------------------------------------------------------- 2. 遷移パターン × フェード4種 */
  head('2. 遷移パターン × フェード設定4種（なし／0.2秒／0.5秒／1秒）');
  {
    const {ctx,page,st}=await mk(base,[F.imgL,F.imgP,F.imgS],{fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();
    await page.bringToFront();await page.click('#startBtn');
    check('2-0: 本番モードに入ると出力画面は暗転のまま（開始前）',await waitOut(pop,{dark:1})&&(await cur(page))==='—');
    // フェードの様子は、出力画面の #layer に設定される opacity と transition の変化（スタイル属性の変更）を記録して調べる。
    // （裏のウィンドウはタイマーが間引かれるため、不透明度を一定間隔で測る方法は使えない）
    const sampler=()=>pop.evaluate(()=>{
      window.__ops=[];if(window.__mo)window.__mo.disconnect();const l=document.getElementById('layer');
      window.__mo=new MutationObserver(()=>window.__ops.push({op:l.style.opacity,tr:l.style.transition}));
      window.__mo.observe(l,{attributes:true,attributeFilter:['style']});
    });
    const fadeLog=()=>pop.evaluate(()=>{window.__mo.disconnect();return window.__ops});
    for(const f of ['0','0.2','0.5','1']){
      await page.bringToFront();await setFade(page,f);
      const tag=`フェード${f==='0'?'なし':f+'秒'}`;
      const T=f==='1'?9000:7000;
      await ctlKey(page,'ArrowRight');
      check(`2-${f}-a: ${tag} 開始前の暗転 → 1番目（IMG-L）`,await waitOut(pop,{img:800},T));
      await sampler();await ctlKey(page,'ArrowRight');
      const b=await waitOut(pop,{img:450},T);const lg=await fadeLog();
      check(`2-${f}-b: ${tag} 順送り 1→2（IMG-P）`,b);
      const half=Math.round(parseFloat(f)*500);
      const iOut=lg.findIndex(e=>e.op==='0'),iIn=lg.findIndex((e,i)=>i>iOut&&e.op==='1');
      check(`2-${f}-c: ${tag} 切り替えは${f==='0'?'即時（フェードの時間なし）':`「黒を挟むフェード」（${half}msで黒へ→切り替え→${half}msで戻る）`}`,
        f==='0'?lg.length>0&&lg.every(e=>e.tr==='none'):iOut>=0&&iIn>iOut&&lg[iOut].tr.includes(half+'ms')&&lg[iIn].tr.includes(half+'ms'),JSON.stringify(lg)+' CTL='+JSON.stringify(await page.evaluate(()=>window.__bclog.slice(-10)))+' OUT='+JSON.stringify(await pop.evaluate(()=>window.__bclog.slice(-6))));
      await ctlKey(page,'ArrowRight');
      check(`2-${f}-d: ${tag} 順送り 2→3（IMG-S）`,await waitOut(pop,{img:600},T));
      await ctlKey(page,'ArrowRight');
      check(`2-${f}-e: ${tag} 末尾を過ぎると暗転`,await waitOut(pop,{dark:1},T)&&(await cur(page))==='（暗転）');
      await ctlKey(page,'ArrowRight'); // 終了（暗転中）の「次へ」は何も起きない
      await ctlKey(page,'ArrowLeft');
      check(`2-${f}-f: ${tag} 終了（暗転中）は「前へ」で解除（最後のキューを再表示）`,await waitOut(pop,{img:600},T));
      await ctlKey(page,'b');
      check(`2-${f}-g: ${tag} 暗転（B）を開始`,await waitOut(pop,{dark:1},T));
      await ctlKey(page,'b');
      check(`2-${f}-h: ${tag} 暗転（B）を解除すると同じ画像が戻る`,await waitOut(pop,{img:600},T));
      await ctlKey(page,'ArrowLeft');
      const p1=await waitOut(pop,{img:450},T);
      await ctlKey(page,'ArrowLeft');
      const p2=await waitOut(pop,{img:800},T);
      check(`2-${f}-i: ${tag} 「前へ」で 3→2→1`,p1&&p2);
      await ctlKey(page,'ArrowLeft');
      check(`2-${f}-j: ${tag} 1番目から「前へ」で開始前（暗転）へ戻る`,await waitOut(pop,{dark:1},T)&&(await cur(page))==='—');
    }
    errs(st,'2-z: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }

  }
  if(want(3)){
  /* ---------------------------------------------------------------- 3. 出力画面の開閉 */
  head('3. 出力画面の開閉（本番前に開く／本番中に開く／本番中に閉じて開き直す／出力画面なし）');
  {
    // 3-A: 本番前に開く
    const A=await mk(base,[F.imgL,F.imgP],{fade:0});
    let pop=await H.openOutput(A.ctx,A.page);await pop.bringToFront();
    check('3-1: 本番前に開く: 接続中になり、出力画面は暗転',(await H.text(A.page,'#status')).includes('接続中')&&await waitOut(pop,{dark:1}));
    await A.page.bringToFront();await A.page.click('#startBtn');await ctlKey(A.page,'ArrowRight');
    check('3-2: 本番前に開いた出力画面に、本番開始後の「次へ」で1番目が出る',await waitOut(pop,{img:800}));
    errs(A.st,'3-3: ページエラーが無い（本番前に開く）');
    await A.ctx.close();

    // 3-B: 本番中に開く（本番中はヘッダーが操作不可のため、コードからクリックを送って開く）
    const B=await mk(base,[F.imgL,F.imgP],{fade:0});
    await B.page.click('#startBtn');await ctlKey(B.page,'ArrowRight');await ctlKey(B.page,'ArrowRight');
    const nameBefore=await cur(B.page);
    check('3-4: 出力画面なしで本番を進められる（2番目まで）',nameBefore!=='（暗転）'&&(await H.text(B.page,'#status')).includes('未接続'));
    const [pop2]=await Promise.all([B.ctx.waitForEvent('page'),B.page.evaluate(()=>document.getElementById('openOut').click())]);
    await pop2.waitForLoadState();
    check('3-5: 本番中に開く: 開いた直後に、いま表示中のキュー（2番目）が自動で出る（再同期）',await waitOut(pop2,{img:450},10000));
    check('3-6: 本番中に開いた出力画面が「接続中」になる',await H.waitText(B.page,'#status','t.includes("接続中")',10000));
    await ctlKey(B.page,'ArrowLeft');
    check('3-7: そのまま「前へ」で1番目に戻れる',await waitOut(pop2,{img:800}));

    // 3-C: 本番中に閉じて開き直す
    await pop2.close();
    await B.page.waitForFunction(()=>document.getElementById('status').textContent.includes('未接続'),null,{timeout:10000}).catch(()=>{});
    check('3-8: 本番中に出力画面を閉じると「未接続」になり、本番モードは続く',(await H.text(B.page,'#status')).includes('未接続')&&await B.page.evaluate(()=>document.body.classList.contains('live')));
    await ctlKey(B.page,'ArrowRight'); // 閉じている間に2番目へ進める
    const [pop3]=await Promise.all([B.ctx.waitForEvent('page'),B.page.evaluate(()=>document.getElementById('openOut').click())]);
    await pop3.waitForLoadState();
    check('3-9: 開き直すと、閉じている間に進んだ最新のキュー（2番目）が出る',await waitOut(pop3,{img:450},10000));
    // 実際の運用: 本番を終了→開く→スタート
    await B.page.bringToFront();await B.page.click('#endBtn');
    await pop3.close();
    const pop4=await H.openOutput(B.ctx,B.page);
    await B.page.click('#startBtn');
    check('3-10: 本番終了→出力画面を開く→スタート: 本番終了で開始前に戻っているので、出力画面は暗転のまま（開始前）',await waitOut(pop4,{dark:1},10000));
    await ctlKey(B.page,'ArrowRight');await waitOut(pop4,{img:800},10000);await ctlKey(B.page,'ArrowRight');await waitOut(pop4,{img:450},10000);
    await ctlKey(B.page,'ArrowRight');
    check('3-11: 1番目から「次へ」で進め、末尾を過ぎると暗転',await waitOut(pop4,{dark:1}));
    errs(B.st,'3-12: ページエラー・コンソールエラーが無い（開閉）');
    await B.ctx.close();

    // 3-D: 出力画面なしで本番モード（プレビューのみ）
    const D=await mk(base,[F.imgL,F.imgP,F.aud].filter(Boolean),{specials:['black'],fade:0});
    await D.page.click('#startBtn');
    await ctlKey(D.page,'ArrowRight');
    check('3-13: 出力画面なし: 「次へ」でプレビューに1番目が出る',await D.page.waitForSelector('#pvLayer img',{timeout:5000}).then(()=>true).catch(()=>false)&&(await cur(D.page))==='IMG-L');
    await ctlKey(D.page,'ArrowRight');await ctlKey(D.page,'ArrowRight');
    check('3-14: 出力画面なし: 特殊キュー（黒画面）まで進める',(await cur(D.page))==='黒画面');
    await ctlKey(D.page,'ArrowRight');
    check('3-15: 出力画面なし: 末尾を過ぎると暗転になる',(await cur(D.page))==='（暗転）'&&await D.page.waitForFunction(()=>!document.querySelector('#pvLayer img,#pvLayer video'),null,{timeout:3000}).then(()=>true).catch(()=>false));
    await ctlKey(D.page,'ArrowLeft');await ctlKey(D.page,'ArrowLeft');await ctlKey(D.page,'ArrowLeft');await ctlKey(D.page,'ArrowLeft');
    check('3-16: 出力画面なし: 「前へ」を重ねると1番目から開始前（暗転）へ戻る',(await cur(D.page))==='—'&&await D.page.waitForFunction(()=>!document.querySelector('#pvLayer img'),null,{timeout:3000}).then(()=>true).catch(()=>false));
    if(hasAud){
      await D.page.click('#goA');
      check('3-17: 出力画面なし: 音声キューは操作画面側で再生される',await D.page.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0.1),null,{timeout:8000}).then(()=>true).catch(()=>false));
    }
    errs(D.st,'3-18: ページエラー・コンソールエラーが無い（出力画面なし）');
    await D.ctx.close();
  }

  }
  if(want(4)){
  /* ---------------------------------------------------------------- 4. 全画面 */
  head('4. 全画面（ダブルクリック・Fキー・全画面のまま進行・クリックの進行）');
  {
    const {ctx,page,st}=await mk(base,[F.imgL,F.imgP,F.imgS],{fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);
    await page.click('#startBtn');await ctlKey(page,'ArrowRight');await waitOut(pop,{img:800});
    await pop.bringToFront();
    await pop.keyboard.press('f');await pop.waitForTimeout(400);
    check('4-1: Fキーで全画面に入る（出力ウィンドウ自身）',await isFS(pop));
    check('4-2: 全画面中もメディアが欠けず収まっている',(await fitCheck(pop,(await pop.evaluate(()=>innerWidth)),(await pop.evaluate(()=>innerHeight)),AR.L,C.L)).ok);
    await pop.keyboard.press('f');await pop.waitForTimeout(400);
    check('4-3: もう一度Fキーで全画面を終了',!(await isFS(pop)));
    await pop.keyboard.press('F');await pop.waitForTimeout(400);
    const capsOn=await isFS(pop);await pop.keyboard.press('F');await pop.waitForTimeout(400);
    check('4-4: 大文字（Shift+F / CapsLock）のFでも開始・終了できる',capsOn&&!(await isFS(pop)));
    const c0=await cur(page);
    await pop.mouse.dblclick(400,300);await pop.waitForTimeout(600);
    check('4-5: ダブルクリックで全画面に入る',await isFS(pop));
    check('4-6: ダブルクリックでキューは進まない',(await cur(page))===c0&&(await outState(pop)).w===800,await cur(page));
    await pop.mouse.dblclick(400,300);await pop.waitForTimeout(600);
    check('4-7: もう一度ダブルクリックで全画面を終了',!(await isFS(pop)));
    check('4-8: 全画面の開始・終了のダブルクリックを2往復してもキューは進まない',(await cur(page))===c0&&(await outState(pop)).w===800);
    // シングルクリックは進む（約260ms遅延）
    const t0=Date.now();await pop.mouse.click(400,300);
    check('4-9: シングルクリックで「次へ」が進む',await waitOut(pop,{img:450}));
    const dt=Date.now()-t0;
    check('4-10: シングルクリックの遅延は約0.3秒以内（ダブルクリック判定の待ち）',dt<1500,`${dt}ms`);
    // 全画面のままキューを進める
    await pop.keyboard.press('f');await pop.waitForTimeout(400);
    await pop.keyboard.press('ArrowRight');
    check('4-11: 全画面のまま→キーで次へ進む（全画面は維持）',await waitOut(pop,{img:600})&&await isFS(pop));
    await pop.mouse.click(400,300);
    check('4-12: 全画面のままクリックで次へ進む（末尾を過ぎて暗転・全画面は維持）',await waitOut(pop,{dark:1})&&await isFS(pop));
    await pop.mouse.click(300,300,{button:'right'});
    check('4-13: 全画面のまま右クリックで前へ（暗転解除）',await waitOut(pop,{img:600})&&await isFS(pop));
    await pop.keyboard.press('ArrowLeft');await pop.keyboard.press('ArrowLeft');await pop.keyboard.press('ArrowLeft');
    check('4-14: 全画面のまま←キーで1番目から開始前（暗転）へ戻る',await waitOut(pop,{dark:1})&&await isFS(pop)&&(await cur(page))==='—');
    await pop.keyboard.press('f');await pop.waitForTimeout(400);
    check('4-15: 全画面を終了できる',!(await isFS(pop)));
    errs(st,'4-16: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }

  }
  if(want(5)){
  /* ---------------------------------------------------------------- 5. 表示サイズ */
  head('5. 表示サイズ（1920×1080／1366×768／1280×720／1024×768）× メディア');
  {
    const {ctx,page,st}=await mk(base,[F.imgL,F.imgP,F.imgS,F.vidL,F.vidP].filter(Boolean),{fade:0});
    const pop=await H.openOutput(ctx,page);await pop.bringToFront();
    const sizes=[[1920,1080],[1366,768],[1280,720],[1024,768]];
    let n=0;
    for(const [W,Hh] of sizes){
      await setView(pop,W,Hh);
      for(const [k,i] of [['L',1],['P',2],['S',3]]){
        await jump(page,i);await waitOut(pop,{img:NW[k]});await pop.waitForTimeout(100);
        const r=await fitCheck(pop,W,Hh,AR[k],C[k]);
        check(`5-${++n}: ${W}×${Hh} 画像（${{L:'横長',P:'縦長',S:'正方形'}[k]}）が欠けず・はみ出さず・黒帯が正しい`,r.ok,r.bad);
      }
      if(hasVid)for(const [k,i] of [['L',4],['P',5]]){
        await jump(page,i);await waitOut(pop,{vid:VW[k]});await pop.waitForTimeout(300);
        const r=await fitCheck(pop,W,Hh,AR[k],k==='L'?[255,0,0]:[0,128,0],90);
        check(`5-${++n}: ${W}×${Hh} 動画（${k==='L'?'横長':'縦長'}）が欠けず・はみ出さず・黒帯が正しい`,r.ok,r.bad);
      }
    }
    // 表示中にウィンドウサイズが変わっても追従する
    await jump(page,1);await waitOut(pop,{img:800});
    await setView(pop,1280,720);await setView(pop,1024,768);
    const r=await fitCheck(pop,1024,768,AR.L,C.L);
    check(`5-${++n}: 表示中にウィンドウサイズを変えても、枠・黒帯が新しいサイズに追従する`,r.ok,r.bad);
    errs(st,`5-${++n}: ページエラー・コンソールエラーが無い`);
    await ctx.close();
  }

  }
  if(want(6)){
  /* ---------------------------------------------------------------- 6. 異常系 */
  head('6. 異常系（壊れたメディア・対応外の形式・読み込み失敗・自動再生ブロック）');
  {
    const brokenPng={raw:true,name:'BROKEN.png',mimeType:'image/png',buffer:Buffer.from('これはPNGではありません'+'x'.repeat(300))};
    const brokenWebm={raw:true,name:'BROKEN.webm',mimeType:'video/webm',buffer:Buffer.alloc(4000,7)};
    const {ctx,page,st}=await mk(base,[brokenPng,F.imgL,brokenWebm,F.imgP],{fade:0});
    st.ignoreConsole=/Failed|ERR_|decode|Media|media|ファイル|読み込|NotSupported/;
    const nq=await H.itemCount(page,'s');
    check('6-0: （追加後に壊れた想定）壊れた画像・壊れた動画がキューにあっても、そのまま扱える',nq===4,String(nq));
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();
    await page.bringToFront();await page.click('#startBtn');
    await ctlKey(page,'ArrowRight'); // 1: 壊れたPNG
    await pop.waitForTimeout(1200);
    const s1=await outState(pop);
    check('6-1: 壊れた画像: 壊れた要素（×アイコン）が画面に残らない（真っ黒のまま）',(await pop.$$('#layer img')).length===0&&await centerIs(pop,BLK),JSON.stringify(s1));
    await pop.bringToFront();await pop.mouse.click(400,300);
    check('6-2: 壊れた画像の次のクリックで次のキュー（IMG-L）へ進める（固まらない）',await waitOut(pop,{img:800}));
    await ctlKey(page,'ArrowRight'); // 3: 壊れたWebM
    await pop.waitForTimeout(1500);
    const s3=await outState(pop);
    check('6-3: 壊れた動画: 壊れた要素が画面に残らない',(await pop.$$('#layer video')).length===0&&await centerIs(pop,BLK),JSON.stringify(s3));
    check('6-4: 壊れた動画を、自動再生ブロックと取り違えない（「再生できません」と案内し、誤った「ブロック」警告は出ない）',await H.waitText(page,'#outWarn','/再生できません/.test(t)&&!/自動再生がブロック/.test(t)',4000),await H.text(page,'#outWarn'));
    check('6-5: 壊れた動画を表示中、出力画面のクリックで次のキューへ進める（クリックが「再開専用」で握りつぶされない）',await (async()=>{
      await pop.bringToFront();await pop.mouse.click(400,300);return waitOut(pop,{img:450},6000);
    })());
    check('6-6: 壊れたメディアの後も通常の表示・←キーの前へが動く',await (async()=>{await ctlKey(page,'ArrowLeft');await pop.waitForTimeout(800);return (await pop.$$('#layer video')).length===0})());
    errs(st,'6-7: 想定外のページエラーが無い');
    await ctx.close();
  }
  {
    // 対応外の形式
    const {ctx,page,st}=await mk(base,[F.imgL],{fade:0});
    await H.addFiles(page,[{name:'memo.txt',mimeType:'text/plain',buffer:Buffer.from('x')},{name:'doc.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4')}]);
    await page.waitForSelector('#mdl',{timeout:5000}).catch(()=>{});
    const t=await H.dlgText(page);
    check('6-8: 対応外の形式（.txt/.pdf）は追加されず、理由が案内される',/memo\.txt|doc\.pdf|対応|スキップ/.test(t)&&(await H.itemCount(page,'s'))===1,t);
    if(await page.$('#mdl .mc'))await H.closeDlg(page);
    errs(st,'6-9: ページエラーが無い');
    await ctx.close();
  }
  {
    // メディア読み込み失敗（保存領域からファイルが消えた）
    const {ctx,page,st}=await mk(base,[F.imgL,F.imgP,F.imgS],{fade:0});
    st.ignoreConsole=/.*/;
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();
    await page.bringToFront();await page.click('#startBtn');await ctlKey(page,'ArrowRight');
    await waitOut(pop,{img:800});
    const fid=(await H.dumpDB(page)).projects[0].cues[1].fileId;
    await page.evaluate(id=>new Promise((res,rej)=>{const r=indexedDB.open('stage-cue-player');r.onsuccess=()=>{const db=r.result,tx=db.transaction('files','readwrite');tx.objectStore('files').delete(id);tx.oncomplete=()=>{db.close();res()};tx.onerror=()=>rej(tx.error)}}),fid);
    await ctlKey(page,'ArrowRight'); // 2番目: ファイルが無い
    const warned=await H.waitText(page,'#outWarn','/取得できません/.test(t)',12000);
    check('6-10: ファイルを取得できないとき、操作画面に警告が出る',warned,await H.text(page,'#outWarn'));
    const sm=await outState(pop);
    check('6-11: ファイルを取得できないとき、前の画像が残らず・壊れた要素も出ない（暗い画面）',sm.n===0&&await centerIs(pop,BLK),JSON.stringify(sm));
    await ctlKey(page,'ArrowRight');
    check('6-12: 次のキュー（IMG-S）へ進めば通常どおり表示され、警告が消える',await waitOut(pop,{img:600})&&await H.waitText(page,'#outWarn','!/取得できません/.test(t)',6000));
    await ctx.close();
  }
  if(hasVid){
    // 動画の自動再生ブロック
    const {ctx,page,st}=await mk(base,[F.vidL,F.imgL,F.imgP],{fade:0,block:true});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);
    await page.bringToFront();await page.click('#startBtn');await ctlKey(page,'ArrowRight');
    check('6-13: 動画の自動再生がブロックされたら、操作画面に警告が出る',await H.waitText(page,'#outWarn','/自動再生がブロック/.test(t)',10000),await H.text(page,'#outWarn'));
    check('6-14: ブロック中も映像は（無音で）動いている',await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.muted&&v.currentTime>0.2},null,{timeout:8000}).then(()=>true).catch(()=>false));
    const before=await cur(page);
    await pop.bringToFront();await pop.mouse.click(400,300);
    check('6-15: 出力画面のクリックで音ありの再生が始まる',await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&!v.muted},null,{timeout:6000}).then(()=>true).catch(()=>false));
    await page.waitForTimeout(600);
    check('6-16: その復旧クリックでは次のキューへ進まない',(await cur(page))===before,await cur(page));
    check('6-17: 再生が始まると警告が消える',await H.waitText(page,'#outWarn','!/自動再生がブロック/.test(t)',6000));
    await pop.mouse.click(400,300);
    check('6-18: 復旧後の次のクリックは通常どおり「次へ」',await waitOut(pop,{img:800}));
    errs(st,'6-19: ページエラーが無い');
    await ctx.close();
  }

  if(hasVid){
    // 動画の再生開始前に別のキューへ切り替える（再生の要求が中断されるだけ。自動再生ブロックと取り違えない）
    const {ctx,page,st}=await mk(base,[F.vidL,F.imgL,F.imgP],{fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();
    await page.bringToFront();
    for(let k=0;k<6;k++){
      await jump(page,1);
      await pop.waitForSelector('#layer video',{state:'attached',timeout:5000}).catch(()=>{});
      await jump(page,2);
      await pop.waitForTimeout(150);
    }
    check('6-20: 動画へ切り替えた直後（再生開始前）に別のキューへ切り替えても、画像が正しく出る',await waitOut(pop,{img:800}));
    await pop.waitForTimeout(1500);
    check('6-21: その切り替えを「自動再生ブロック」と取り違えて警告しない',!/自動再生がブロック/.test(await H.text(page,'#outWarn')),await H.text(page,'#outWarn'));
    await page.click('#startBtn');
    await pop.bringToFront();await pop.mouse.click(400,300);
    check('6-22: そのあと出力画面のクリックが「再開専用」で握りつぶされず、次のキューへ進む',await waitOut(pop,{img:450},6000));
    errs(st,'6-23: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }

  }
  if(want(7)){
  /* ---------------------------------------------------------------- 7. 操作の混在 */
  head('7. 操作の混在（早い連続クリック・キーとクリック・Esc・ホームへ戻る）');
  {
    const {ctx,page,st}=await mk(base,[F.imgL,F.imgP,F.imgS],{specials:['white'],fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();
    await page.bringToFront();await page.click('#startBtn');
    // キーとクリックの混在（間隔を空けた操作は1操作=1キュー）
    await pop.bringToFront();
    await pop.keyboard.press('ArrowRight');
    check('7-1: 出力画面のキー（→）で次へ',await waitOut(pop,{img:800}));
    await pop.mouse.click(400,300);
    check('7-2: 出力画面のクリックで次へ',await waitOut(pop,{img:450}));
    await ctlKey(page,'ArrowRight');
    check('7-3: 操作画面のキー（→）で次へ',await waitOut(pop,{img:600}));
    await pop.bringToFront();await pop.mouse.click(400,300,{button:'right'});
    check('7-4: 出力画面の右クリックで前へ',await waitOut(pop,{img:450}));
    await pop.keyboard.press('b');
    check('7-5: 出力画面のBキーで暗転',await waitOut(pop,{dark:1}));
    await pop.keyboard.press('b');
    check('7-6: 出力画面のBキーをもう一度で暗転解除（同じ画像）',await waitOut(pop,{img:450}));
    await page.bringToFront();await page.mouse.click(300,500);await pop.waitForTimeout(100);
    check('7-7: 操作画面の何もない場所のクリックで次へ（本番中）',await waitOut(pop,{img:600}));
    await page.mouse.click(300,500,{button:'right'});
    check('7-8: 操作画面の右クリックで前へ（本番中）',await waitOut(pop,{img:450}));
    // 早い連続操作: 画面の状態を「次へ」の規則どおりに計算し、実際の表示と一致するか確かめる
    const names=await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value));
    const cn0=await cur(page);
    const sim={idx:names.indexOf(cn0),black:false};
    const simNext=()=>{if(sim.black&&sim.idx>=0)return; // 終了（暗転中）の「次へ」は何も起きない
    if(sim.idx+1>=names.length){if(!sim.black&&sim.idx===names.length-1)sim.black=true;return}sim.idx++};
    await page.bringToFront();
    for(let i=0;i<4;i++){await page.keyboard.press('ArrowRight');simNext()} // キーの連打（間隔なし）
    await pop.waitForTimeout(800);
    const expName=sim.black?'（暗転）':names[sim.idx];
    const sA=await outState(pop);
    const wOf=n=>({'IMG-L':800,'IMG-P':450,'IMG-S':600}[n]);
    check('7-9: →キーの連打（4回）で、規則どおりの位置まで取りこぼし・飛ばしなく進む',(await cur(page))===expName,`期待=${expName} 実際=${await cur(page)}`);
    check('7-9b: 連打後の出力画面の表示が、操作画面の現在キューと一致する',expName==='（暗転）'?sA.n===0&&sA.op===0:expName==='白画面'?sA.bg==='rgb(255, 255, 255)':sA.w===wOf(expName),JSON.stringify(sA));
    await ctlKey(page,'ArrowLeft');await ctlKey(page,'ArrowLeft');await ctlKey(page,'ArrowLeft');await ctlKey(page,'ArrowLeft');await ctlKey(page,'ArrowLeft');await ctlKey(page,'ArrowLeft');await ctlKey(page,'ArrowLeft');
    await pop.waitForTimeout(600);
    check('7-10: ←キーの連打で開始前（暗転）まで戻れる（1番目より前へは行かない）',(await cur(page))==='—'&&await waitOut(pop,{dark:1}));
    await ctlKey(page,'ArrowRight');
    check('7-11: 開始前から→で1番目が出る',await waitOut(pop,{img:800}));
    // 出力画面の早い連続クリック: 表示と操作画面の状態が食い違わない
    await pop.bringToFront();
    for(let i=0;i<6;i++)await pop.mouse.click(400,300,{delay:0});
    await pop.waitForTimeout(1200);
    const cn=await cur(page);const idxNow=await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value).indexOf(document.getElementById('curName').textContent));
    const so=await outState(pop);
    const expectW=cn==='（暗転）'?null:({'IMG-L':800,'IMG-P':450,'IMG-S':600}[cn]);
    check('7-12: 出力画面の早い連続クリック（6連打）でも、出力画面の表示と操作画面の現在キューが一致する',cn==='（暗転）'?so.n===0&&so.op===0:cn==='白画面'?so.bg==='rgb(255, 255, 255)':so.w===expectW,`cur=${cn} out=${JSON.stringify(so)}`);
    check('7-13: 早い連続クリックでキューを飛ばしすぎない（最大でクリック数ぶん）',idxNow<=5,`idx=${idxNow}`);
    await pop.mouse.click(400,300,{button:'right'});await pop.waitForTimeout(500);
    // 通常操作が引き続き効く
    await pop.waitForTimeout(400);
    const c1=await cur(page);await pop.mouse.click(400,300);await pop.waitForTimeout(700);
    check('7-14: 連続操作のあとでも、シングルクリックが通常どおり1つ進める',(await cur(page))!==c1||c1==='（暗転）');
    errs(st,'7-15: ページエラー・コンソールエラーが無い（操作の混在）');
    await ctx.close();
  }
  {
    // Esc で本番終了・ホームへ戻ると出力は暗転
    const {ctx,page,st}=await mk(base,[F.imgL,F.imgP],{fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();
    await page.bringToFront();await page.click('#startBtn');await ctlKey(page,'ArrowRight');await waitOut(pop,{img:800});
    await ctlKey(page,'Escape');
    check('7-16: 本番中にEscで本番モードを終了できる',await page.waitForFunction(()=>!document.body.classList.contains('live'),null,{timeout:4000}).then(()=>true).catch(()=>false));
    check('7-17: 本番終了後は出力画面が暗転し、音声も止まる（映像が出たまま残らない）',await waitOut(pop,{dark:1},4000));
    await pop.bringToFront();await pop.keyboard.press('ArrowRight');await pop.waitForTimeout(500);
    check('7-18: 本番終了後は出力画面のキー・クリックでキューが進まない（暗転のまま）',(await cur(page))==='—'&&await waitOut(pop,{dark:1},2000));
    await page.bringToFront();await H.goHome(page);
    check('7-19: ホームへ戻ると出力画面は暗転する（映像・画像が残らない）',await waitOut(pop,{dark:1})&&await centerIs(pop,BLK));
    await H.openProject(page,st,'表示検証班');
    check('7-20: プロジェクトを開き直しても、スタート前の出力画面は暗転のまま',await waitOut(pop,{dark:1}));
    await page.click('#startBtn');await ctlKey(page,'ArrowRight');
    check('7-21: 開き直して本番を始めると1番目から表示される',await waitOut(pop,{img:800}));
    errs(st,'7-22: ページエラーが無い（Esc・ホーム）');
    await ctx.close();
  }

  }
  if(want(8)){
  /* ---------------------------------------------------------------- 8. 状態の再現性 */
  head('8. 状態の再現性（本番中の再読み込み・出力画面の再読み込み・Service Worker更新後）');
  {
    const {ctx,page,st}=await mk(base,[F.imgL,F.imgP,F.imgS],{fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();
    await page.bringToFront();await page.click('#startBtn');await ctlKey(page,'ArrowRight');await ctlKey(page,'ArrowRight');await waitOut(pop,{img:450});
    // 出力画面の再読み込み
    await pop.reload();await pop.waitForLoadState();
    check('8-1: 出力画面を再読み込みしても、いまのキュー（2番目）が自動で復元される',await waitOut(pop,{img:450},12000));
    check('8-2: 再読み込み後の出力画面で続けて「次へ」が効く',await (async()=>{await ctlKey(page,'ArrowRight');return waitOut(pop,{img:600})})());
    // 操作画面の再読み込み（本番中）
    await page.bringToFront();await page.reload();await page.waitForSelector('#pgrid',{state:'attached'});
    check('8-3: 本番中に操作画面を再読み込みするとホームに戻り、出力画面は暗転する',await page.evaluate(()=>document.body.classList.contains('home'))&&await waitOut(pop,{dark:1},12000));
    check('8-4: 再読み込みの後、出力画面が「接続中」に戻る',await H.waitText(page,'#status','t.includes("接続中")',12000));
    await H.openProject(page,st,'表示検証班');
    check('8-5: 再読み込み後は本番モードが解除されている（暗転・開始前の状態）',!(await page.evaluate(()=>document.body.classList.contains('live')))&&(await cur(page))==='—');
    await page.click('#startBtn');await ctlKey(page,'ArrowRight');
    check('8-6: 再読み込み後に本番を始め直すと、同じ出力画面に1番目が出る',await waitOut(pop,{img:800}));
    const c=await H.itemCount(page,'s');
    check('8-7: 再読み込みでキュー・ファイルが失われていない',c===3&&(await page.evaluate(()=>[...document.querySelectorAll('#list-s .item img')].every(i=>i.complete&&i.naturalWidth>0))));
    errs(st,'8-8: ページエラー・コンソールエラーが無い（再読み込み）');
    await ctx.close();
  }
  {
    // Service Worker 更新後の再読み込み: 版（キャッシュ名）が変わった新しいアプリを配信し、更新→再読み込みしても表示が壊れない
    const swRoot=fs.mkdtempSync(path.join(os.tmpdir(),'scp-disp-sw-'));
    for(const f of fs.readdirSync(H.ROOT)){if(['.git','node_modules','tests','scripts'].includes(f))continue;fs.copyFileSync(path.join(H.ROOT,f),path.join(swRoot,f))}
    const sv=await H.serve(swRoot);
    const {ctx,page,st}=await mk(null,[F.imgL,F.imgP],{fade:0,url:H.appUrl(sv.url)});
    await page.evaluate(()=>navigator.serviceWorker.ready);
    const cache1=await page.evaluate(async()=>(await caches.keys()));
    let pop=await H.openOutput(ctx,page);await setView(pop,1280,720);
    await page.bringToFront();await page.click('#startBtn');await ctlKey(page,'ArrowRight');await waitOut(pop,{img:800});
    await page.click('#endBtn');
    // 新しい版を配信（アプリ本体が変わり、キャッシュ名も変わる）
    const appPath=path.join(swRoot,H.APPFILE),swPath=path.join(swRoot,'sw.js');
    fs.appendFileSync(appPath,'\n<!-- 版2 -->\n');
    fs.writeFileSync(swPath,fs.readFileSync(swPath,'utf8').replace(/const CACHE='[^']*'/,"const CACHE='showcase-disptest-v2'"));
    const upd=await page.evaluate(async()=>{
      const reg=await navigator.serviceWorker.getRegistration();await reg.update();
      for(let i=0;i<60;i++){const ks=await caches.keys();if(ks.includes('showcase-disptest-v2')&&!ks.some(k=>k!=='showcase-disptest-v2'))return ks;await new Promise(r=>setTimeout(r,100))}
      return caches.keys();
    });
    check('8-9: Service Worker が新しい版に更新され、古いキャッシュが削除される',upd.length===1&&upd[0]==='showcase-disptest-v2',JSON.stringify({before:cache1,after:upd}));
    await page.reload();await page.waitForSelector('#pgrid',{state:'attached'});
    check('8-10: 更新後の再読み込みで新しい版が配信される',await page.evaluate(()=>document.documentElement.outerHTML.includes('版2')||[...document.childNodes].some(n=>n.nodeType===8&&n.data.includes('版2'))));
    check('8-11: 更新後の再読み込みでも、プロジェクト・キュー・ファイルが残っている',await page.evaluate(()=>document.querySelectorAll('.pcard').length===1));
    await H.openProject(page,st,'表示検証班');
    check('8-12: 更新後のプロジェクトでキュー2件のサムネイルが読める',(await H.itemCount(page,'s'))===2&&await page.waitForFunction(()=>[...document.querySelectorAll('#list-s .item img')].length===2&&[...document.querySelectorAll('#list-s .item img')].every(i=>i.complete&&i.naturalWidth>0),null,{timeout:6000}).then(()=>true).catch(()=>false));
    // 開いていた古い出力画面も、新しいページとの組み合わせで動く（出力画面を再読み込みして最新の版に）
    await pop.reload();await pop.waitForLoadState();
    await page.bringToFront();await page.click('#startBtn');await ctlKey(page,'ArrowRight');
    check('8-13: 更新後の再読み込みのあと、出力画面に正しく表示される（1番目）',await waitOut(pop,{img:800},12000)&&(await fitCheck(pop,await pop.evaluate(()=>innerWidth),await pop.evaluate(()=>innerHeight),AR.L,C.L)).ok);
    await ctlKey(page,'ArrowRight');
    check('8-14: 更新後も「次へ」「前へ」が出力画面で効く',await waitOut(pop,{img:450})&&await (async()=>{await ctlKey(page,'ArrowLeft');return waitOut(pop,{img:800})})());
    errs(st,'8-15: ページエラー・コンソールエラーが無い（SW更新後）');
    await ctx.close();sv.srv.close();fs.rmSync(swRoot,{recursive:true,force:true});
  }
  }

  /* ---------------------------------------------------------------- 9. 同期・新機能との組み合わせ */
  if(want(9)){
  head('9. 同期の安定性・新機能（停止ボタン・無表示・プレビュー統合）との組み合わせ');
  {
    // 9-A: 出力画面とプレビューの一致（全8種のキュー）
    const {ctx,page,st}=await mk(base,ALL,{specials:SPEC,fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();await page.bringToFront();
    const kinds=['img','img','img','vid','vid','blackdiv','white','none'];
    const wants=[{img:800},{img:450},{img:600},{vid:320},{vid:180},{blackdiv:1},{white:1},{none:1}];
    const pv=()=>page.evaluate(()=>{const l=document.getElementById('pvLayer'),m=l.querySelector('img,video'),d=l.querySelector(':scope>div'),b=document.getElementById('pvBox');return {tag:m?m.tagName:(d?'DIV':''),bg:d?getComputedStyle(d).backgroundColor:'',none:b.classList.contains('none'),dark:b.classList.contains('dark')}});
    for(let i=0;i<8;i++){
      await jump(page,i+1);
      const o=await waitOut(pop,wants[i]);
      await page.waitForTimeout(600);
      const p=await pv();
      const okPv=kinds[i]==='img'?p.tag==='IMG'&&!p.none&&!p.dark:kinds[i]==='vid'?p.tag==='VIDEO'&&!p.none&&!p.dark:kinds[i]==='blackdiv'?p.tag==='DIV'&&p.bg==='rgb(0, 0, 0)'&&!p.dark:kinds[i]==='white'?p.tag==='DIV'&&p.bg==='rgb(255, 255, 255)':p.tag===''&&p.none&&!p.dark;
      check(`9-A${i+1}: キュー${i+1}（${['IMG-L','IMG-P','IMG-S','VID-L','VID-P','黒画面','白画面','無表示'][i]}）: 出力画面の表示と、操作画面のプレビューの表示が一致する`,o&&okPv,JSON.stringify(p));
    }
    errs(st,'9-A9: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }
  if(hasVid){
    // 9-B: resync（再送）が再生中の動画を頭から再生し直さない
    const {ctx,page,st}=await mk(base,[F.vidL,F.imgL],{fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();await page.bringToFront();
    await page.click('#startBtn');await ctlKey(page,'ArrowRight');
    await waitOut(pop,{vid:320});
    const times=[];
    for(let i=0;i<30;i++){await pop.waitForTimeout(250);times.push(await pop.evaluate(()=>{const v=document.querySelector('#layer video');return v?v.currentTime:-1}))}
    const back=times.some((t,i)=>i>0&&t<times[i-1]-0.05);
    check('9-B1: 7秒以上の再生中（ハートビート・再同期が何度も走る間）、動画が巻き戻らず頭から再生し直されない',!back&&times[times.length-1]>5,times.map(t=>t.toFixed(1)).join(','));
    check('9-B2: 同じ間、出力画面の動画は音ありで再生され続ける',await pop.evaluate(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&!v.muted}));
    // 9-C: 暗転（B）で動画を止める → 出力画面を閉じて開き直す → 暗転のまま／次へで同じ動画が再表示
    await page.bringToFront();await page.keyboard.press('b');
    check('9-C1: 暗転（B）すると出力画面は暗転になる',await waitOut(pop,{dark:1}));
    await pop.close();
    await page.waitForFunction(()=>document.getElementById('status').textContent.includes('未接続'),null,{timeout:10000}).catch(()=>{});
    const [pop2]=await Promise.all([ctx.waitForEvent('page'),page.evaluate(()=>document.getElementById('openOut').click())]);
    await pop2.waitForLoadState();await setView(pop2,1280,720);
    await page.waitForTimeout(2500);
    check('9-C2: 停止（暗転）のまま出力画面を開き直しても、暗転のまま（動画は再開しない）',await waitOut(pop2,{dark:1},8000));
    await ctlKey(page,'b'); // 暗転の解除はB（→は暗転を保ったままキューを進める）
    check('9-C3: 開き直した出力画面で暗転を解除すると、停止した動画が再表示され、音ありで再生される',await waitOut(pop2,{vid:320},10000)&&await pop2.evaluate(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&!v.muted}));
    errs(st,'9-C4: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }
  {
    // 9-D: 無表示が今のキューのとき、出力画面を閉じて開き直しても「無表示」のまま（暗転と取り違えない）
    const {ctx,page,st}=await mk(base,[F.imgL,F.imgP],{specials:['none'],fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();await page.bringToFront();
    await page.click('#startBtn');await ctlKey(page,'ArrowRight');await ctlKey(page,'ArrowRight');await ctlKey(page,'ArrowRight');
    check('9-D1: 無表示（3番目）: 出力画面は何も映さない（不透明・空）',await waitOut(pop,{none:1})&&(await cur(page))==='無表示');
    await pop.close();
    await page.waitForFunction(()=>document.getElementById('status').textContent.includes('未接続'),null,{timeout:10000}).catch(()=>{});
    const [pop2]=await Promise.all([ctx.waitForEvent('page'),page.evaluate(()=>document.getElementById('openOut').click())]);
    await pop2.waitForLoadState();await setView(pop2,1280,720);
    check('9-D2: 無表示のまま出力画面を開き直すと、無表示の状態が再現される（暗転にならない）',await waitOut(pop2,{none:1},10000));
    await ctlKey(page,'ArrowLeft');
    check('9-D3: 無表示から「前へ」で2番目の画像に戻る（無表示の前後に止まる）',await waitOut(pop2,{img:450},8000));
    errs(st,'9-D4: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }
  {
    // 9-E: 出力画面を開いた直後（800ms以内に走る初回の再同期）に操作しても、切り替えのフェードが打ち切られない
    const {ctx,page,st}=await mk(base,[F.imgL,F.imgP],{fade:1});
    await page.click('#startBtn');
    const [pop]=await Promise.all([ctx.waitForEvent('page'),page.evaluate(()=>document.getElementById('openOut').click())]);
    await pop.waitForLoadState();await setView(pop,1280,720);
    await pop.evaluate(()=>{window.__ops=[];const l=document.getElementById('layer');new MutationObserver(()=>window.__ops.push({op:l.style.opacity,tr:l.style.transition})).observe(l,{attributes:true,attributeFilter:['style']})});
    await ctlKey(page,'ArrowRight');
    check('9-E1: 出力画面を開いた直後に「次へ」: 1番目が1秒フェードで正しく出る',await waitOut(pop,{img:800},12000));
    const lg=await pop.evaluate(()=>window.__ops);
    check('9-E2: 開いた直後の再同期（ping/pong）がフェードを途中で打ち切らない（黒へ→戻る の2段だけ。フェードなしの割り込みが無い）',lg.every(e=>e.tr!=='none')||lg.filter(e=>e.tr==='none').length===0,JSON.stringify(lg));
    errs(st,'9-E3: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }
  }

  /* ---------------------------------------------------------------- 10. 追加観点: 動画の終了・カーソル・メニュー・音声との独立 */
  if(want(10)){
  head('10. 追加観点: 動画の再生終了後の表示・カーソルの自動非表示・右クリックメニュー無し・画面と音声の独立');
  const shortVid=hasVid?H.makeVideo('SHORT-VID',2,330):null;
  if(shortVid){
    const {ctx,page,st}=await mk(base,[shortVid,F.imgL],{fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();await page.bringToFront();
    await page.click('#startBtn');await ctlKey(page,'ArrowRight');
    await waitOut(pop,{vid:160});
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&v.ended},null,{timeout:10000}).catch(()=>{});
    const e=await pop.evaluate(()=>{const v=document.querySelector('#layer video');return v?{ended:v.ended,paused:v.paused,op:+getComputedStyle(document.getElementById('layer')).opacity}:null});
    check('10-1: 動画が最後まで再生されたあとも、最後のフレームが出力画面に残る（黒に消えたり要素が無くなったりしない）',!!e&&e.ended&&e.op===1,JSON.stringify(e));
    const sh=await shot(pop);
    check('10-2: 再生終了後の最後のフレームも、欠けず黒帯つきで中央に収まっている（中央が映像の色・左右が黒）',!near(sh.at(4,360),YEL,40)&&near(sh.at(4,360),BLK,30)&&!near(sh.at(640,360),BLK,25));
    await ctlKey(page,'ArrowRight');
    check('10-3: 動画の終了後に「次へ」で次の画像（IMG-L）へ進める',await waitOut(pop,{img:800}));
    errs(st,'10-4: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }
  {
    const {ctx,page,st}=await mk(base,[F.imgL],{fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();
    const cur0=await pop.evaluate(()=>getComputedStyle(document.getElementById('out')).cursor);
    check('10-5: 出力画面のマウスカーソルは普段は非表示',cur0==='none',cur0);
    await pop.mouse.move(300,300);await pop.mouse.move(320,310);
    const cur1=await pop.evaluate(()=>({show:document.body.classList.contains('showcur'),c:getComputedStyle(document.getElementById('out')).cursor}));
    check('10-6: マウスを動かすとカーソルが表示される',cur1.show&&cur1.c!=='none',JSON.stringify(cur1));
    await pop.waitForTimeout(2500);
    check('10-7: 動かさないまま約2秒たつとカーソルが再び自動で隠れる',await pop.evaluate(()=>!document.body.classList.contains('showcur')&&getComputedStyle(document.getElementById('out')).cursor==='none'));
    const pd=await pop.evaluate(()=>{const e=new MouseEvent('contextmenu',{bubbles:true,cancelable:true});document.getElementById('out').dispatchEvent(e);const d=new Event('dragstart',{bubbles:true,cancelable:true});document.getElementById('out').dispatchEvent(d);return [e.defaultPrevented,d.defaultPrevented]});
    check('10-8: 出力画面ではブラウザの右クリックメニュー・ドラッグ開始が出ない（スライドショーの操作を妨げない）',pd[0]&&pd[1],JSON.stringify(pd));
    check('10-9: 出力画面には操作用のボタン・入力欄・スクロールバーが一切ない',await pop.evaluate(()=>!document.querySelector('button,input,select,textarea,a')&&document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight));
    errs(st,'10-10: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }
  if(hasAud){
    // 画面と音声の独立（音声キューは画面の進行・「前へ（開始前）」では止まらず、暗転(B)では止まる＝従来の仕様）
    const {ctx,page,st}=await mk(base,[F.imgL,F.imgP,F.aud],{fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();await page.bringToFront();
    await page.click('#startBtn');await ctlKey(page,'ArrowRight');await waitOut(pop,{img:800});
    await ctlKey(page,'Enter');
    const ap=()=>pop.evaluate(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended&&e.currentTime>0));
    await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0.1),null,{timeout:8000});
    await ctlKey(page,'ArrowRight');await waitOut(pop,{img:450});
    check('10-11: 音声の再生中に画面キューを進めても、音声は止まらない（画面と音声は独立）',await ap());
    await ctlKey(page,'ArrowLeft');await ctlKey(page,'ArrowLeft');
    check('10-12: 1番目から「前へ」（開始前の暗転）に戻っても、音声は止まらない',await waitOut(pop,{dark:1})&&await ap());
    await ctlKey(page,'ArrowRight');await waitOut(pop,{img:800});
    await ctlKey(page,'b');
    check('10-13: 暗転（B）では画面と一緒に音声も止まる（従来の仕様）',await waitOut(pop,{dark:1})&&await pop.waitForFunction(()=>!window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended),null,{timeout:4000}).then(()=>true).catch(()=>false));
    errs(st,'10-14: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }
  }

  /* ---------------------------------------------------------------- 11. 追加観点: 特殊キュー×フェード・サイズ、音声80件×出力画面、書き出し/取り込み */
  if(want(11)){
  head('11. 追加観点: 特殊キュー（無表示・白・黒）×フェード4種／×表示サイズ、音声キュー多数×出力画面・書き出し取り込み');
  {
    // 11-A: 画像→画像→無表示→白→黒→暗転 の順送りと逆戻りを、フェード4種で
    const {ctx,page,st}=await mk(base,[F.imgL,F.imgP],{specials:['none','white','black'],fade:0});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();await page.bringToFront();
    await page.click('#startBtn');
    const seq=[['IMG-L',{img:800}],['IMG-P',{img:450}],['無表示',{none:1}],['白画面',{white:1}],['黒画面',{blackdiv:1}]];
    for(const f of ['0','0.2','0.5','1']){
      await setFade(page,f);
      const T=f==='1'?9000:7000,tag=`フェード${f==='0'?'なし':f+'秒'}`;
      for(let i=0;i<seq.length;i++){
        await ctlKey(page,'ArrowRight');
        const ok=await waitOut(pop,seq[i][1],T);
        check(`11-A ${tag}: →で${i+1}番目（${seq[i][0]}）に止まり、出力画面が正しく表示される`,ok&&(await cur(page))===seq[i][0],await cur(page));
      }
      await ctlKey(page,'ArrowRight');
      check(`11-A ${tag}: 末尾（黒画面）の次で暗転する`,await waitOut(pop,{dark:1},T)&&(await cur(page))==='（暗転）');
      await ctlKey(page,'b');await waitOut(pop,{blackdiv:1},T); // 暗転解除=最後のキュー
      for(let i=seq.length-2;i>=0;i--){
        await ctlKey(page,'ArrowLeft');
        const ok=await waitOut(pop,seq[i][1],T);
        check(`11-A ${tag}: ←で${i+1}番目（${seq[i][0]}）へ戻り、出力画面が正しく表示される`,ok&&(await cur(page))===seq[i][0],await cur(page));
      }
      await ctlKey(page,'ArrowLeft');
      check(`11-A ${tag}: 1番目から←で開始前（暗転）へ戻る`,await waitOut(pop,{dark:1},T));
    }
    errs(st,'11-A: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }
  {
    // 11-B: 特殊キューは、どの表示サイズでも画面全体（黒帯なし）
    const {ctx,page,st}=await mk(base,[F.imgL],{specials:['none','white','black'],fade:0});
    const pop=await H.openOutput(ctx,page);await pop.bringToFront();
    let n=0;
    for(const [W,Hh] of [[1920,1080],[1280,720],[1024,768]]){
      await setView(pop,W,Hh);
      await jump(page,2);const w1=await waitOut(pop,{none:1});
      let s1=await shot(pop);
      check(`11-B${++n}: ${W}×${Hh} 無表示: 何も映さず、全面が黒`,w1&&[[2,2],[W-3,Hh-3],[W/2,Hh/2]].every(([x,y])=>near(s1.at(x,y),BLK,10)));
      await jump(page,3);const w2=await waitOut(pop,{white:1});await pop.waitForTimeout(150);
      s1=await shot(pop);
      check(`11-B${++n}: ${W}×${Hh} 白画面: 全面が白（四隅・中央とも。黒帯が出ない）`,w2&&[[2,2],[W-3,2],[2,Hh-3],[W-3,Hh-3],[W/2,Hh/2]].every(([x,y])=>near(s1.at(x,y),WHT,10)));
      await jump(page,4);const w3=await waitOut(pop,{blackdiv:1});
      s1=await shot(pop);
      check(`11-B${++n}: ${W}×${Hh} 黒画面: 全面が黒`,w3&&[[2,2],[W-3,Hh-3],[W/2,Hh/2]].every(([x,y])=>near(s1.at(x,y),BLK,10)));
    }
    errs(st,'11-B: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }
  if(hasAud){
    // 11-C: 音声キュー40件を、出力画面へEnterで1番目→最後まで順送り
    const N=40;
    const files=Array.from({length:N},(_,i)=>({...H.FILES.wav,name:'AUD-'+String(i+1).padStart(3,'0')+'.wav'}));
    const {ctx,page,st}=await mk(base,[F.imgL],{fade:0});
    await page.setInputFiles('#fileInA',files);
    await page.waitForFunction(n=>document.querySelectorAll('#list-a .item').length===n,N,{timeout:30000});
    const pop=await H.openOutput(ctx,page);await setView(pop,1280,720);await pop.bringToFront();await page.bringToFront();
    await page.click('#startBtn');await ctlKey(page,'ArrowRight');await waitOut(pop,{img:800});
    let okAll=true;const bad=[];
    for(let i=1;i<=N;i++){
      await page.keyboard.press('Enter');
      const nm='AUD-'+String(i).padStart(3,'0');
      const ok=await page.waitForFunction(n=>document.getElementById('aCurName').textContent===n,nm,{timeout:4000}).then(()=>true).catch(()=>false);
      if(!ok){okAll=false;bad.push(i);if(bad.length>3)break}
      await page.waitForTimeout(30);
    }
    check(`11-C1: 音声キュー${N}件を、出力画面へ Enter で 1番目→${N}番目まで順に再生できる（飛ばない・止まらない）`,okAll,'止まった位置: '+bad.join());
    const played=await pop.evaluate(()=>window.__els.filter(e=>e.tagName==='AUDIO').length);
    check(`11-C2: 出力画面で音声が${N}回それぞれ再生された（再生要素の数=${played}）`,played>=N,String(played));
    check('11-C3: その間、画面（画像）は変わらず映ったまま（画面と音声は独立）',(await outState(pop)).w===800);
    await page.keyboard.press('Enter');await page.waitForTimeout(400);
    check(`11-C4: 最後（${N}番目）の次の Enter では最後の音声をもう一度再生する`,(await H.text(page,'#aCurName'))==='AUD-'+String(N).padStart(3,'0'));
    errs(st,'11-C5: ページエラー・コンソールエラーが無い');
    await ctx.close();
  }
  if(hasAud){
    // 11-D: 音声80件のプロジェクトを書き出して、別の環境へ取り込む
    const N=80;
    const files=Array.from({length:N},(_,i)=>({...H.FILES.wav,name:'音声'+String(i+1).padStart(3,'0')+'.wav'}));
    const A=await mk(base,[F.imgL],{fade:0,launch:{downloads:true}});
    await A.page.setInputFiles('#fileInA',files);
    await A.page.waitForFunction(n=>document.querySelectorAll('#list-a .item').length===n,N,{timeout:40000});
    await A.page.click('#exportBtn');await A.page.waitForSelector('#mdl .ex.keep',{timeout:90000});
    const [dl]=await Promise.all([A.page.waitForEvent('download'),A.page.click('#mdl .ex[data-i="0"]')]);
    const buf=fs.readFileSync(await dl.path());
    const dlg=await H.dlgText(A.page);
    check(`11-D1: 音声${N}件のプロジェクトを書き出せる（音声キュー${N}件と表示される）`,buf.length>1000&&dlg.includes('音声キュー '+N+'件'),dlg.slice(0,160));
    await A.ctx.close();
    const prof=H.tmpProfile();profiles.push(prof);
    const B=await H.launch(prof,{downloads:true});
    const pb=await B.newPage();const sb={};H.wire(pb,sb);
    await pb.goto(H.appUrl(base));await pb.waitForSelector('#pgrid',{state:'attached'});
    await pb.setInputFiles('#pkgIn',{name:'音声80.zip',mimeType:'application/zip',buffer:buf});
    await pb.waitForFunction(()=>document.querySelectorAll('.pcard').length>=1,null,{timeout:60000}).catch(()=>{});
    await pb.waitForFunction(()=>!document.getElementById('mdl'),null,{timeout:20000}).catch(()=>{});
    await H.openProject(pb,sb,'表示検証班');
    await pb.waitForFunction(n=>document.querySelectorAll('#list-a .item').length===n,N,{timeout:30000}).catch(()=>{});
    const nm=await names(pb,'a');
    check(`11-D2: 取り込み後、音声キュー${N}件が同じ順・同じ名前で並ぶ`,nm.length===N&&nm.every((x,i)=>x==='音声'+String(i+1).padStart(3,'0')),String(nm.length));
    await pb.click('#startBtn');
    let okI=true;
    for(let i=1;i<=3;i++){await pb.keyboard.press('Enter');okI=okI&&await pb.waitForFunction(n=>document.getElementById('aCurName').textContent===n,'音声'+String(i).padStart(3,'0'),{timeout:4000}).then(()=>true).catch(()=>false)}
    check('11-D3: 取り込んだプロジェクトで、Enter により音声キューが 1→2→3 と順送りされる',okI);
    check('11-D4: ページエラー・コンソールエラーが無い（書き出し・取り込み）',sb.errors.length===0&&A.st.errors.length===0,sb.errors.concat(A.st.errors).join(' | '));
    await B.close();
  }
  }
}

(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}
  catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close();for(const d of profiles)fs.rmSync(d,{recursive:true,force:true})}
  // 観点ごとの一覧
  console.log('\n===== 観点ごとの結果 =====');
  const by=new Map();for(const r of results){const v=by.get(r.section)||{p:0,f:0};r.ok?v.p++:v.f++;by.set(r.section,v)}
  for(const [k,v] of by)console.log(`  ${v.f?'✘':'✔'} ${k}: 成功 ${v.p} / 失敗 ${v.f}`);
  process.exit(H.summary()?1:0);
})();
