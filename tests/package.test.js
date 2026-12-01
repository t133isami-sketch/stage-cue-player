/* 提出パッケージ（ZIP）単体テスト（Node 20+）。実行: node --test tests/package.test.js */
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const zlib=require('node:zlib');
const P=require('../scp-package.js');

const rnd=n=>{const b=new Uint8Array(n);for(let i=0;i<n;i+=65536)require('node:crypto').randomFillSync(b.subarray(i,Math.min(n,i+65536)));return b};
const eq=async(a,b)=>{const x=Buffer.from(await a.arrayBuffer()),y=Buffer.from(await b.arrayBuffer());return x.equals(y)};
function sample(extra=0){
  const f1={id:'fid1',name:'映像.mp4',kind:'video',blob:new Blob([rnd(10000+extra)],{type:'video/mp4'})};
  const f2={id:'fid2',name:'絵.png',kind:'image',blob:new Blob([rnd(500)],{type:'image/png'})};
  const f3={id:'fid3',name:'音.wav',kind:'audio',blob:new Blob([rnd(70)],{type:'audio/wav'})};
  const project={id:'pj1',name:'テスト班',cues:[{id:'c1',fileId:'fid1',name:'映像',kind:'video'},{id:'c2',fileId:null,name:'黒画面',kind:'black'},{id:'c3',fileId:'fid2',name:'絵',kind:'image'}],audioCues:[{id:'a1',fileId:'fid3',name:'音',kind:'audio'}]};
  return {project,files:[f1,f2,f3]};
}
async function bytesOf(b){return new Uint8Array(await b.arrayBuffer())}
const patch=async(blob,fn)=>{const u=await bytesOf(blob);fn(u);return new Blob([u])};

test('CRC32 は zlib と一致（増分計算も）',()=>{
  const d=rnd(100000);
  assert.equal(P.crcUpdate(0,d),zlib.crc32(d)>>>0);
  assert.equal(P.crcUpdate(P.crcUpdate(0,d.subarray(0,777)),d.subarray(777)),zlib.crc32(d)>>>0);
});
test('往復: 書き出し→読み込みでキュー・ファイルが完全一致',async()=>{
  const {project,files}=sample(5*1024*1024); // 4MiBチャンクをまたぐ
  const prog=[];
  const zip=await P.buildPackage(project,files,{onProgress:(f,l)=>prog.push(f)});
  assert.ok(prog.length&&prog[prog.length-1]===1);
  const pkg=await P.readPackage(zip);
  assert.deepEqual(pkg.manifest.project,project);
  assert.equal(pkg.files.length,3);
  for(const f of files)assert.ok(await eq(pkg.slice(f.id),f.blob),f.name);
  assert.equal(pkg.slice('fid1').type,'video/mp4');
});
test('標準ZIPとして解凍できる（zipinfo/unzip -t）',async()=>{
  const {project,files}=sample();
  const zip=await P.buildPackage(project,files);
  const fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process');
  const f=path.join(os.tmpdir(),'scp-test-'+process.pid+'.zip');fs.writeFileSync(f,await bytesOf(zip));
  try{const r=cp.spawnSync('unzip',['-tq',f]);if(r.error)return; assert.equal(r.status,0,String(r.stdout)+String(r.stderr))}finally{fs.rmSync(f,{force:true})}
});
test('ファイルなし（特殊キューのみ）のプロジェクトも往復できる',async()=>{
  const project={id:'p',name:'空',cues:[{id:'c',fileId:null,name:'白',kind:'white'}],audioCues:[]};
  const pkg=await P.readPackage(await P.buildPackage(project,[]));
  assert.deepEqual(pkg.manifest.project,project);assert.equal(pkg.files.length,0);
});
test('壊れたパッケージを弾く: ZIPでない/小さい/途中で切れている',async()=>{
  await assert.rejects(()=>P.readPackage(new Blob(['hello'])),e=>e.code==='NOT_ZIP');
  await assert.rejects(()=>P.readPackage(new Blob([rnd(5000)])),e=>e.code==='NOT_ZIP');
  const {project,files}=sample();const zip=await P.buildPackage(project,files);
  await assert.rejects(()=>P.readPackage(zip.slice(0,zip.size-30)),e=>e.code==='NOT_ZIP'||e.code==='CORRUPT');
  await assert.rejects(()=>P.readPackage(zip.slice(0,Math.floor(zip.size/2))),e=>e.code==='NOT_ZIP'||e.code==='CORRUPT');
});
test('壊れたパッケージを弾く: 実データの1バイト改変（CRC不一致）',async()=>{
  const {project,files}=sample();const zip=await P.buildPackage(project,files);
  const pkg=await P.readPackage(zip);const f=pkg.files[1];
  const bad=await patch(zip,u=>{u[f.start+10]^=0xff});
  await assert.rejects(()=>P.readPackage(bad),e=>e.code==='CORRUPT'&&/チェックサム|壊れ/.test(e.message));
});
test('壊れたパッケージを弾く: manifest改変・別形式のZIP・版が新しい・サイズ不整合',async()=>{
  const {project,files}=sample();const zip=await P.buildPackage(project,files);
  const text=Buffer.from(await bytesOf(zip)).toString('latin1');
  const at=text.indexOf('"format"');
  const bad=await patch(zip,u=>{u[at+12]^=1});
  await assert.rejects(()=>P.readPackage(bad),e=>e.code==='CORRUPT'||e.code==='NOT_PACKAGE');
  // manifest 無しのZIP（zlib で作らず自前で: 空エントリのみ）
  const other=await P.buildPackage({id:'x',name:'x',cues:[],audioCues:[]},[]);
  const t2=Buffer.from(await bytesOf(other));
  const i=t2.indexOf('manifest.json');t2.write('mxnifest.json',i);const j=t2.indexOf('manifest.json',i+5);if(j>0)t2.write('mxnifest.json',j);
  const k=t2.lastIndexOf('manifest.json');if(k>0)t2.write('mxnifest.json',k);
  await assert.rejects(()=>P.readPackage(new Blob([t2])),e=>e.code==='NOT_PACKAGE'||e.code==='CORRUPT');
});
test('キューが存在しないファイルを参照するパッケージは書き出せない・検証で弾く',async()=>{
  const {project,files}=sample();
  await assert.rejects(()=>P.buildPackage(project,files.slice(0,1)),e=>e.code==='BAD_PROJECT');
});
test('プロジェクトデータ検証',()=>{
  const ok={cues:[{id:'a',name:'x',kind:'video',fileId:'f'}],audioCues:[]};
  assert.equal(P.validateProjectData(ok),null);
  for(const bad of [null,{},{cues:{},audioCues:[]},{cues:[1],audioCues:[]},{cues:[{id:'a',name:'x',kind:'zzz',fileId:null}],audioCues:[]},
    {cues:[{id:'a',name:5,kind:'black'}],audioCues:[]},{cues:[{id:'a',name:'x',kind:'video'}],audioCues:[]},{cues:[],audioCues:[{id:'a',name:'x',kind:'video',fileId:'f'}]}])
    assert.ok(P.validateProjectData(bad),JSON.stringify(bad));
  assert.equal(P.validateProjectData({cues:[{id:'a',name:'x',kind:'black',fileId:null},{id:'b',name:'x',kind:'none'}],audioCues:[]}),null);
});
test('大きめ（約40MB）でも動く・実データは元のBlob参照のまま',async()=>{
  const big=new Blob([rnd(20*1024*1024),rnd(20*1024*1024)],{type:'video/webm'});
  const project={id:'big',name:'大',cues:[{id:'c',fileId:'b',name:'b',kind:'video'}],audioCues:[]};
  const zip=await P.buildPackage(project,[{id:'b',name:'big.webm',kind:'video',blob:big}]);
  const pkg=await P.readPackage(zip);
  assert.ok(await eq(pkg.slice('b'),big));
});
test('フェード設定: マニフェストに含まれて往復し、無い（古い）パッケージも読め、不正値は弾く',async()=>{
  const base={id:'p',name:'F',cues:[{id:'c',fileId:null,name:'白',kind:'white'}],audioCues:[]};
  for(const fade of [0,0.2,0.5,1]){
    const pkg=await P.readPackage(await P.buildPackage({...base,fade},[]));
    assert.equal(pkg.manifest.project.fade,fade);
  }
  const old=await P.readPackage(await P.buildPackage(base,[]));
  assert.equal(old.manifest.project.fade,undefined);
  await assert.rejects(()=>P.buildPackage({...base,fade:3},[]),e=>e.code==='BAD_PROJECT');
});
test('非ZIPファイル（PNGなど）と、途中で切れたZIPで、別々の文言を返す',async()=>{
  const png=new Blob([Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(400,7)])]);
  await assert.rejects(()=>P.readPackage(png),e=>e.code==='NOT_ZIP'&&/ZIPファイルではありません/.test(e.message)&&/書き出しで作った提出ファイル/.test(e.message)&&!/途中で切れ/.test(e.message));
  const {project,files}=sample();const zip=await P.buildPackage(project,files);
  await assert.rejects(()=>P.readPackage(zip.slice(0,Math.floor(zip.size/2))),e=>/途中で切れている可能性/.test(e.message)&&!/ZIPファイルではありません/.test(e.message));
  await assert.rejects(()=>P.readPackage(new Blob(['hello'])),e=>/ZIPファイルではありません/.test(e.message));
});
