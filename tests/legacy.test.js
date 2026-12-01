/* 旧パスワード保護プロジェクトの移行用モジュール（scp-legacy.js）単体テスト（Node 20+）。実行: node --test tests/legacy.test.js
 * 暗号化側は「旧バージョンが作ったデータ」を再現するためのテスト専用コード（tests/helpers/legacy-crypto-fixture.js）。アプリ本体には含まれない。 */
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Old=require('./helpers/legacy-crypto-fixture.js'); // 旧版の暗号化（フィクスチャ生成用）
const L=require('../scp-legacy.js');

const PW='Correct-Horse-Battery-9';
const DATA={cues:[{id:'c1',fileId:'f1',name:'秘密のオープニング映像',kind:'video'},{id:'c2',fileId:null,name:'黒画面',kind:'black'}],audioCues:[{id:'a1',fileId:'f2',name:'SECRET-BGM-NAME',kind:'audio'}]};
const rnd=n=>{const b=new Uint8Array(n);for(let i=0;i<n;i+=65536)require('node:crypto').randomFillSync(b.subarray(i,Math.min(n,i+65536)));return b};
async function mk(){const kdf=Old.newKdf(),key=await Old.deriveKey(PW,kdf);return {kdf,key,enc:await Old.sealProject(key,kdf,'p1',DATA)}}

test('移行用モジュールには暗号化（保存）の機能が無い（復号専用）',()=>{
  assert.deepEqual(Object.keys(L).sort(),['SCPError','decryptFile','deriveKey','openProject']);
});
test('旧形式のプロジェクトを正しいパスワードで開ける（キュー情報が完全一致）',async()=>{
  const {enc}=await mk();
  const r=await L.openProject(PW,'p1',enc);
  assert.deepEqual(r.data,DATA);
});
test('旧形式: 全角/半角など NFKC で等しいパスワードでも開ける（旧版の仕様どおり）',async()=>{
  const kdf=Old.newKdf(),key=await Old.deriveKey('ＡＢＣＤ１２３４５６',kdf);
  const enc=await Old.sealProject(key,kdf,'p9',DATA);
  assert.deepEqual((await L.openProject('ABCD123456','p9',enc)).data,DATA);
});
test('間違ったパスワードでは開けない（WRONG_PASSWORD）・空パスワードは BAD_PARAMS',async()=>{
  const {enc,kdf}=await mk();
  for(const w of [PW+' ',PW.toLowerCase(),PW.slice(0,-1),'x','パスワード'])
    await assert.rejects(()=>L.openProject(w,'p1',enc),e=>e.code==='WRONG_PASSWORD',w);
  await assert.rejects(()=>L.deriveKey('',kdf),e=>e.code==='BAD_PARAMS');
});
test('別プロジェクトIDへの差し替え・暗号文の改ざんは開けない',async()=>{
  const {enc}=await mk();
  await assert.rejects(()=>L.openProject(PW,'p2',enc),e=>e.code==='WRONG_PASSWORD');
  const t=new Uint8Array(enc.ct);t[5]^=1;
  await assert.rejects(()=>L.openProject(PW,'p1',{...enc,ct:t}),e=>e.code==='WRONG_PASSWORD');
});
test('壊れた保存形式（反復回数・ソルト・版）は CORRUPT',async()=>{
  const {enc}=await mk();
  await assert.rejects(()=>L.openProject(PW,'p1',{...enc,iter:10}),e=>e.code==='CORRUPT');
  await assert.rejects(()=>L.openProject(PW,'p1',{...enc,salt:new Uint8Array(3)}),e=>e.code==='CORRUPT');
  await assert.rejects(()=>L.openProject(PW,'p1',{...enc,v:2}),e=>e.code==='CORRUPT');
  await assert.rejects(()=>L.openProject(PW,'p1',null),e=>e.code==='CORRUPT');
});
test('旧形式ファイル（複数チャンク）を復号して元のバイト列に完全一致',async()=>{
  const {key}=await mk();
  const plain=rnd(9*1024*1024+123);
  const rec=await Old.encryptFile(key,'f1','p1',{kind:'video',name:'映像.mp4',blob:new Blob([plain],{type:'video/mp4'})});
  const f=await L.decryptFile(key,rec);
  assert.equal(f.kind,'video');assert.equal(f.name,'映像.mp4');assert.equal(f.blob.type,'video/mp4');
  assert.ok(Buffer.from(await f.blob.arrayBuffer()).equals(Buffer.from(plain)));
});
test('旧形式ファイル: 空ファイル・チャンクの欠落/改ざん/入れ替えは CORRUPT',async()=>{
  const {key}=await mk();
  const empty=await Old.encryptFile(key,'e','p1',{kind:'image',name:'e.png',blob:new Blob([])});
  assert.equal((await L.decryptFile(key,empty)).blob.size,0);
  const rec=await Old.encryptFile(key,'f1','p1',{kind:'image',name:'a.png',blob:new Blob([rnd(5*1024*1024)])});
  const u=new Uint8Array(await rec.blob.arrayBuffer());
  await assert.rejects(()=>L.decryptFile(key,{...rec,blob:new Blob([u.subarray(0,u.length-100)])}),e=>e.code==='CORRUPT');
  const t=new Uint8Array(u);t[100]^=1;
  await assert.rejects(()=>L.decryptFile(key,{...rec,blob:new Blob([t])}),e=>e.code==='CORRUPT');
  await assert.rejects(()=>L.decryptFile(key,{...rec,id:'other'}),e=>e.code==='CORRUPT');
});
