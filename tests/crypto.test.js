/* 暗号モジュール単体テスト（Node 18+）。実行: node --test tests/crypto.test.js */
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../scp-crypto.js');

const PW='Correct-Horse-Battery-9';
const bytesToStr=u=>Buffer.from(u).toString('latin1');
const has=(hay,needle)=>Buffer.from(hay).includes(Buffer.from(needle));
const ser=x=>JSON.stringify(x,(k,v)=>v instanceof Uint8Array?{__u8:Buffer.from(v).toString('base64')}:v);

const DATA={cues:[{id:'c1',fileId:'f1',name:'秘密のオープニング映像',kind:'video'},{id:'c2',fileId:null,name:'黒画面',kind:'black'}],audioCues:[{id:'a1',fileId:'f2',name:'SECRET-BGM-NAME',kind:'audio'}]};

test('パラメータ: 反復回数は60万回以上・ソルト16バイト・毎回ランダム',()=>{
  assert.ok(C.ITER>=600000);
  const a=C.newKdf(),b=C.newKdf();
  assert.equal(a.salt.length,16);assert.ok(a.iter>=600000);
  assert.notDeepEqual(a.salt,b.salt);
});

test('正しいパスワードで開ける（キュー情報が完全一致）',async()=>{
  const kdf=C.newKdf(),key=await C.deriveKey(PW,kdf);
  const enc=await C.sealProject(key,kdf,'p1',DATA);
  const r=await C.openProject(PW,'p1',enc);
  assert.deepEqual(r.data,DATA);
});

test('間違ったパスワードでは絶対に開けない（多数の誤りパターン）',async()=>{
  const kdf=C.newKdf(),key=await C.deriveKey(PW,kdf);
  const enc=await C.sealProject(key,kdf,'p1',DATA);
  const wrongs=[PW+' ',' '+PW,PW.toLowerCase(),PW.slice(0,-1),'x',PW.replace('9','8'),'Correct-Horse-Battery-90','パスワード'];
  for(const w of wrongs){
    await assert.rejects(()=>C.openProject(w,'p1',enc),e=>e.code==='WRONG_PASSWORD',`誤りパスワード「${w}」で開けてしまった`);
  }
  await assert.rejects(()=>C.deriveKey('',kdf),e=>e.code==='BAD_PARAMS');
});

test('別プロジェクトのIDに差し替えても開けない（AAD束縛）',async()=>{
  const kdf=C.newKdf(),key=await C.deriveKey(PW,kdf);
  const enc=await C.sealProject(key,kdf,'p1',DATA);
  await assert.rejects(()=>C.openProject(PW,'p2',enc),e=>e.code==='WRONG_PASSWORD');
});

test('保存データに平文・パスワード・鍵が含まれない',async()=>{
  const kdf=C.newKdf(),key=await C.deriveKey(PW,kdf);
  const enc=await C.sealProject(key,kdf,'p1',DATA);
  const dump=ser(enc);
  for(const s of ['秘密のオープニング映像','SECRET-BGM-NAME','cues','audioCues','fileId',PW,'Battery'])assert.ok(!dump.includes(s),`保存形式に「${s}」が含まれている`);
  // 生バイトでも確認（UTF-8の日本語・パスワード）
  for(const s of ['秘密のオープニング映像','SECRET-BGM-NAME',PW]){
    assert.ok(!has(enc.ct,s),'ct に平文');
    assert.ok(!has(enc.salt,s)&&!has(enc.iv,s));
  }
  assert.deepEqual(Object.keys(enc).sort(),['ct','iter','iv','salt','v']); // 余計なフィールドが無い
  assert.equal(key.extractable,false); // 鍵はエクスポート不可
});

test('同じ内容でも暗号文は毎回異なる（IV・ソルトがランダム）',async()=>{
  const kdf=C.newKdf(),key=await C.deriveKey(PW,kdf);
  const a=await C.sealProject(key,kdf,'p1',DATA),b=await C.sealProject(key,kdf,'p1',DATA);
  assert.notDeepEqual(a.iv,b.iv);assert.notDeepEqual(a.ct,b.ct);
  const k2=C.newKdf(),key2=await C.deriveKey(PW,k2);
  const c=await C.sealProject(key2,k2,'p1',DATA);
  assert.notDeepEqual(a.ct,c.ct);
});

test('改ざんを検出（ct・iv・ソルト・反復回数）',async()=>{
  const kdf=C.newKdf(),key=await C.deriveKey(PW,kdf);
  const enc=await C.sealProject(key,kdf,'p1',DATA);
  const clone=()=>({...enc,salt:new Uint8Array(enc.salt),iv:new Uint8Array(enc.iv),ct:new Uint8Array(enc.ct)});
  let t=clone();t.ct[5]^=1;
  await assert.rejects(()=>C.openProject(PW,'p1',t),e=>e.code==='WRONG_PASSWORD');
  t=clone();t.iv[0]^=1;
  await assert.rejects(()=>C.openProject(PW,'p1',t),e=>e.code==='WRONG_PASSWORD');
  t=clone();t.salt[0]^=1;
  await assert.rejects(()=>C.openProject(PW,'p1',t),e=>e.code==='WRONG_PASSWORD');
  // 反復回数を下げる攻撃は拒否（弱い鍵導出を強制されない）
  t=clone();t.iter=1000;
  await assert.rejects(()=>C.openProject(PW,'p1',t),e=>e.code==='CORRUPT');
  t=clone();t.v=2;
  await assert.rejects(()=>C.openProject(PW,'p1',t),e=>e.code==='CORRUPT');
});

test('全角/半角の差（NFKC）を吸収して同じパスワードとして扱う',async()=>{
  const kdf=C.newKdf(),key=await C.deriveKey('ＡＢＣ１２３ｘｙｚ！',kdf);
  const enc=await C.sealProject(key,kdf,'p1',DATA);
  const r=await C.openProject('ABC123xyz!','p1',enc);
  assert.deepEqual(r.data,DATA);
});

test('ファイル暗号化: 往復で完全一致・ciphertextに平文・ファイル名が出ない',async()=>{
  const kdf=C.newKdf(),key=await C.deriveKey(PW,kdf);
  const marker=Buffer.from('PLAINTEXT-MARKER-0123456789-ABCDEF');
  const body=Buffer.concat([marker,Buffer.alloc(100000,7),marker]);
  const blob=new Blob([body],{type:'video/mp4'});
  const rec=await C.encryptFile(key,'f1','p1',{kind:'video',name:'本番用_極秘.mp4',blob});
  assert.equal(rec.enc,1);
  assert.deepEqual(Object.keys(rec).sort(),['blob','enc','id','meta','projectId']);
  const cipher=Buffer.from(await rec.blob.arrayBuffer());
  assert.ok(!cipher.includes(marker),'暗号文に平文マーカー');
  assert.ok(!cipher.includes(Buffer.from('極秘')));
  assert.ok(!has(rec.meta.ct,'極秘')&&!has(rec.meta.ct,'video'));
  const out=await C.decryptFile(key,rec);
  assert.equal(out.kind,'video');assert.equal(out.name,'本番用_極秘.mp4');assert.equal(out.blob.type,'video/mp4');
  assert.ok(Buffer.from(await out.blob.arrayBuffer()).equals(body));
  assert.ok(await C.verifyFile(key,rec,blob));
});

test('ファイル暗号化: 複数チャンク（4MiB超）・空ファイル・ちょうど境界',async()=>{
  const kdf=C.newKdf(),key=await C.deriveKey(PW,kdf);
  for(const size of [0,1,C.CHUNK-1,C.CHUNK,C.CHUNK+1,C.CHUNK*2+123]){
    const buf=Buffer.alloc(size);for(let i=0;i<size;i+=977)buf[i]=(i/977)&255;
    const blob=new Blob([buf],{type:'audio/wav'});
    const rec=await C.encryptFile(key,'f'+size,'p1',{kind:'audio',name:'a',blob});
    const out=await C.decryptFile(key,rec);
    assert.ok(Buffer.from(await out.blob.arrayBuffer()).equals(buf),`size=${size}`);
    assert.ok(await C.verifyFile(key,rec,blob),`verify size=${size}`);
  }
});

test('ファイル: 誤った鍵では復号できない／チャンク入れ替え・欠落・別ID差し替え・改ざんを検出',async()=>{
  const kdf=C.newKdf(),key=await C.deriveKey(PW,kdf);
  const wrongKey=await C.deriveKey('another-password-1',kdf);
  const buf=Buffer.alloc(C.CHUNK*2+10,3);buf[0]=9;buf[C.CHUNK]=8;
  const blob=new Blob([buf]);
  const rec=await C.encryptFile(key,'f1','p1',{kind:'video',name:'a',blob});
  await assert.rejects(()=>C.decryptFile(wrongKey,rec),e=>e instanceof C.SCPError);
  assert.equal(await C.verifyFile(wrongKey,rec,blob),false);
  const cipher=Buffer.from(await rec.blob.arrayBuffer());
  const cs=C.CHUNK+28;
  // チャンク入れ替え
  const swapped=Buffer.concat([cipher.subarray(cs,2*cs),cipher.subarray(0,cs),cipher.subarray(2*cs)]);
  await assert.rejects(()=>C.decryptFile(key,{...rec,blob:new Blob([swapped])}),e=>e.code==='CORRUPT');
  // 末尾チャンク欠落
  await assert.rejects(()=>C.decryptFile(key,{...rec,blob:new Blob([cipher.subarray(0,2*cs)])}),e=>e.code==='CORRUPT');
  // 1バイト改ざん
  const bad=Buffer.from(cipher);bad[100]^=1;
  await assert.rejects(()=>C.decryptFile(key,{...rec,blob:new Blob([bad])}),e=>e.code==='CORRUPT');
  // 別IDのレコードとして使い回し
  await assert.rejects(()=>C.decryptFile(key,{...rec,id:'f2'}),e=>e.code==='CORRUPT');
  // 検証は不一致を検出
  const other=Buffer.from(buf);other[C.CHUNK+5]^=1;
  assert.equal(await C.verifyFile(key,rec,new Blob([other])),false);
});
