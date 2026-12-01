/* ショーケース: 提出パッケージ（プロジェクトの書き出し・取り込み）
 *
 * 形式: 無圧縮（stored）の標準ZIP。市販の解凍ソフトでも開けます。
 *   manifest.json            … 形式名・版・プロジェクト（キュー情報）・ファイル一覧（名前・種類・サイズ・CRC32）
 *   files/f0001.bin ...      … 画像・動画・音声の実体（元のバイト列そのまま）
 * メモリに全量を載せない設計:
 *   書き出し … 実体は Blob の参照のままZIPへ連結する（読むのは CRC32 計算の4MiBチャンクだけ）
 *   取り込み … File.slice で必要な範囲だけ読み、検証後は slice(Blob) をそのまま保存する
 * 4GiB 未満のパッケージに対応（ZIP64 は非対応）。ブラウザ（window.SCPPkg）と Node の両方で動く。 */
(function(root){
'use strict';
const FORMAT='showcase-cue-package',VERSION=1;
const CHUNK=4*1024*1024,LIMIT=0xFFFFFFFF-1024*1024,MAX_ENTRIES=20000,MAX_MANIFEST=32*1024*1024;
const FADES=[0,0.2,0.5,1]; // フェード秒数（プロジェクトごとの設定）。古いパッケージには無い（任意項目）
const MEDIA_KINDS=['video','image','audio'],SPECIAL_KINDS=['black','white','none'];

class PkgError extends Error{constructor(code,msg){super(msg);this.name='PkgError';this.code=code}}
// code: NOT_ZIP / NOT_PACKAGE / CORRUPT / UNSUPPORTED / VERSION / TOO_BIG / BAD_PROJECT

/* ---------- CRC32（増分計算） ---------- */
let T=null;
function table(){
  if(T)return T;
  T=new Int32Array(256);
  for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?(0xEDB88320^(c>>>1)):(c>>>1);T[n]=c}
  return T;
}
function crcUpdate(crc,u8){
  const t=table();let c=crc^-1;
  for(let i=0;i<u8.length;i++)c=t[(c^u8[i])&255]^(c>>>8);
  return (c^-1)>>>0;
}
// Blob を 4MiB ずつ読んで CRC32 を計算（onBytes(読んだバイト数) で進捗を通知）
async function crcBlob(blob,onBytes){
  let crc=0;
  for(let o=0;o<blob.size;o+=CHUNK){
    const u=new Uint8Array(await blob.slice(o,Math.min(blob.size,o+CHUNK)).arrayBuffer());
    crc=crcUpdate(crc,u);
    if(onBytes)onBytes(u.length);
  }
  return crc;
}

/* ---------- プロジェクトデータの検証（DBレコード・パッケージ共通） ---------- */
const isStr=(x,max)=>typeof x==='string'&&x.length<=(max||2000);
function validateCue(c,audio,where){
  if(!c||typeof c!=='object'||Array.isArray(c))return where+'の項目が不正です';
  if(!isStr(c.id,200)||!c.id)return where+'の項目IDが不正です';
  if(!isStr(c.name,2000))return where+'の名前が不正です';
  if(c.fileId!==null&&c.fileId!==undefined&&(!isStr(c.fileId,200)||!c.fileId))return where+'のファイル参照が不正です';
  if(typeof c.kind!=='string')return where+'の種類が不正です';
  if(audio){if(c.kind!=='audio'||!c.fileId)return where+'は音声ではありません'}
  else if(SPECIAL_KINDS.includes(c.kind)){if(c.fileId)return where+'（特殊キュー）にファイルが指定されています'}
  else if(c.kind==='video'||c.kind==='image'){if(!c.fileId)return where+'にファイルがありません'}
  else return where+'の種類が未対応です（'+c.kind+'）';
  return null;
}
// 問題があれば説明文字列、なければ null
function validateProjectData(d){
  if(!d||typeof d!=='object')return 'プロジェクト情報がありません';
  if(!Array.isArray(d.cues))return '画面キューの一覧がありません';
  if(!Array.isArray(d.audioCues))return '音声キューの一覧がありません';
  if(d.fade!==undefined&&!FADES.includes(d.fade))return 'フェードの設定が不正です';
  if(d.cues.length>5000||d.audioCues.length>5000)return 'キューの数が多すぎます';
  const ids=new Set();
  for(let i=0;i<d.cues.length;i++){const e=validateCue(d.cues[i],false,`画面キュー${i+1}`);if(e)return e;ids.add(d.cues[i].id)}
  for(let i=0;i<d.audioCues.length;i++){const e=validateCue(d.audioCues[i],true,`音声キュー${i+1}`);if(e)return e;ids.add(d.audioCues[i].id)}
  return null;
}

/* ---------- ZIP の低レベル ---------- */
const te=new TextEncoder(),td=new TextDecoder('utf-8',{fatal:true});
function dosDateTime(d){
  const t=((d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1))&0xFFFF;
  const dt=(((Math.max(1980,d.getFullYear())-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate())&0xFFFF;
  return [t,dt];
}
function localHeader(nameBytes,crc,size,tm,dt){
  const b=new Uint8Array(30+nameBytes.length),v=new DataView(b.buffer);
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x0800,true);v.setUint16(8,0,true);
  v.setUint16(10,tm,true);v.setUint16(12,dt,true);v.setUint32(14,crc,true);v.setUint32(18,size,true);v.setUint32(22,size,true);
  v.setUint16(26,nameBytes.length,true);v.setUint16(28,0,true);b.set(nameBytes,30);return b;
}
function centralHeader(nameBytes,crc,size,tm,dt,offset){
  const b=new Uint8Array(46+nameBytes.length),v=new DataView(b.buffer);
  v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x0800,true);v.setUint16(10,0,true);
  v.setUint16(12,tm,true);v.setUint16(14,dt,true);v.setUint32(16,crc,true);v.setUint32(20,size,true);v.setUint32(24,size,true);
  v.setUint16(28,nameBytes.length,true);v.setUint32(42,offset,true);b.set(nameBytes,46);return b;
}

/* ---------- 書き出し ---------- */
// project: {id,name,fade?,cues,audioCues}  files: [{id,name,kind,type,blob}]（cues が参照する実体）
// 戻り値: ZIP の Blob。onProgress(0〜1, 説明) で進捗通知。
async function buildPackage(project,files,opt){
  const onProgress=(opt&&opt.onProgress)||(()=>{});
  const err=validateProjectData(project);
  if(err)throw new PkgError('BAD_PROJECT','書き出せません: '+err);
  const refIds=new Set();
  for(const c of [...project.cues,...project.audioCues])if(c.fileId)refIds.add(c.fileId);
  const byId=new Map(files.map(f=>[f.id,f]));
  for(const id of refIds)if(!byId.has(id))throw new PkgError('BAD_PROJECT','キューが参照するファイルが見つかりません');
  const list=[...refIds].map(id=>byId.get(id));
  const total=list.reduce((s,f)=>s+f.blob.size,0);
  if(total>LIMIT)throw new PkgError('TOO_BIG','ファイルの合計が約4GBを超えるため、1つのファイルにまとめられません。プロジェクトを分けてください。');
  // 1) 各ファイルの CRC32（4MiBずつ）
  let done=0;
  const metas=[];
  for(let i=0;i<list.length;i++){
    const f=list[i];
    const crc=await crcBlob(f.blob,n=>{done+=n;onProgress(total?done/total:1,`検証用の値を計算しています… (${i+1}/${list.length})`)});
    metas.push({id:f.id,entry:'files/f'+String(i+1).padStart(4,'0')+'.bin',name:f.name,kind:f.kind,type:f.blob.type||f.type||'',size:f.blob.size,crc32:crc});
  }
  const manifest={format:FORMAT,version:VERSION,createdAt:new Date().toISOString(),
    project:{id:project.id,name:project.name,...(project.fade!==undefined?{fade:project.fade}:{}),cues:project.cues,audioCues:project.audioCues},files:metas};
  const mBytes=te.encode(JSON.stringify(manifest,null,1));
  // 2) ZIP を組み立て（実体は Blob 参照のまま連結）
  const [tm,dt]=dosDateTime(new Date());
  const entries=[{name:'manifest.json',data:new Blob([mBytes]),size:mBytes.length,crc:crcUpdate(0,mBytes)}];
  metas.forEach((m,i)=>entries.push({name:m.entry,data:list[i].blob,size:m.size,crc:m.crc32}));
  const parts=[],central=[];let off=0;
  for(const e of entries){
    const nb=te.encode(e.name),h=localHeader(nb,e.crc,e.size,tm,dt);
    central.push(centralHeader(nb,e.crc,e.size,tm,dt,off));
    parts.push(h,e.data);off+=h.length+e.size;
  }
  if(off>LIMIT)throw new PkgError('TOO_BIG','パッケージが約4GBを超えるため作成できません。プロジェクトを分けてください。');
  const cdSize=central.reduce((s,b)=>s+b.length,0);
  const eocd=new Uint8Array(22),v=new DataView(eocd.buffer);
  v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,cdSize,true);v.setUint32(16,off,true);
  parts.push(...central,eocd);
  onProgress(1,'パッケージを作成しました');
  return new Blob(parts,{type:'application/zip'});
}

/* ---------- 取り込み（検証） ---------- */
const u16=(v,o)=>v.getUint16(o,true),u32=(v,o)=>v.getUint32(o,true);
async function readRange(blob,a,b){return new Uint8Array(await blob.slice(a,b).arrayBuffer())}

// ZIP を解析し、全ファイルの CRC32・サイズ・マニフェストの整合を検証する（何も保存しない）。
// 戻り値: {manifest, files:[{id,name,kind,type,size,crc32,start,end}], slice(id)→Blob}
async function readPackage(blob,opt){
  const onProgress=(opt&&opt.onProgress)||(()=>{});
  const size=blob.size;
  const NOT_ZIP_MSG='ZIPファイルではありません。書き出しで作った提出ファイルを選んでください。';
  if(size<22)throw new PkgError('NOT_ZIP',NOT_ZIP_MSG);
  // 末尾から EOCD を探す
  const tailLen=Math.min(size,22+65535);
  const tail=await readRange(blob,size-tailLen,size),tv=new DataView(tail.buffer);
  let e=-1;
  for(let i=tail.length-22;i>=0;i--){
    if(u32(tv,i)===0x06054b50&&i+22+u16(tv,i+20)===tail.length){e=i;break}
  }
  if(e<0){
    // ZIPの先頭の印（PK）があるのに末尾の情報が無い＝途中で切れたZIP。印が無ければ、そもそもZIPではない（画像など別のファイル）
    const head=await readRange(blob,0,4);
    const looksZip=head.length>=4&&head[0]===0x50&&head[1]===0x4b&&(head[2]===3||head[2]===5)&&(head[3]===4||head[3]===6);
    if(looksZip)throw new PkgError('NOT_ZIP','ZIPファイルとして最後まで読めません（末尾の情報がありません）。ファイルが途中で切れている可能性があります。もう一度書き出し・送信してください。');
    throw new PkgError('NOT_ZIP',NOT_ZIP_MSG);
  }
  const count=u16(tv,e+10),cdSize=u32(tv,e+12),cdOff=u32(tv,e+16);
  if(u16(tv,e+4)!==0||u16(tv,e+6)!==0)throw new PkgError('UNSUPPORTED','分割ZIPには対応していません。');
  if(count===0xFFFF||cdSize===0xFFFFFFFF||cdOff===0xFFFFFFFF)throw new PkgError('UNSUPPORTED','4GBを超えるZIP（ZIP64）には対応していません。');
  if(count>MAX_ENTRIES)throw new PkgError('CORRUPT','ファイル数が多すぎます。');
  if(cdOff+cdSize>size-tail.length+e)throw new PkgError('CORRUPT','ZIPの目次が壊れています（ファイルが途中で切れている可能性があります）。');
  const cd=await readRange(blob,cdOff,cdOff+cdSize),cv=new DataView(cd.buffer);
  const zents=new Map();let p=0;
  for(let i=0;i<count;i++){
    if(p+46>cd.length||u32(cv,p)!==0x02014b50)throw new PkgError('CORRUPT','ZIPの目次が壊れています。');
    const flags=u16(cv,p+8),method=u16(cv,p+10),crc=u32(cv,p+16),cs=u32(cv,p+20),us=u32(cv,p+24);
    const nl=u16(cv,p+28),xl=u16(cv,p+30),cl=u16(cv,p+32),lo=u32(cv,p+42);
    if(p+46+nl+xl+cl>cd.length)throw new PkgError('CORRUPT','ZIPの目次が壊れています。');
    let name;try{name=td.decode(cd.subarray(p+46,p+46+nl))}catch(x){throw new PkgError('CORRUPT','ファイル名が読めません。')}
    p+=46+nl+xl+cl;
    if(flags&1)throw new PkgError('UNSUPPORTED','暗号化されたZIPには対応していません。');
    if(method!==0)throw new PkgError('UNSUPPORTED','圧縮されたZIPには対応していません（ショーケースが書き出したファイルを選んでください）。');
    if(cs!==us)throw new PkgError('CORRUPT','ZIPのサイズ情報が不正です。');
    if(cs===0xFFFFFFFF||lo===0xFFFFFFFF)throw new PkgError('UNSUPPORTED','ZIP64には対応していません。');
    if(zents.has(name))throw new PkgError('CORRUPT','同じ名前のファイルが重複しています。');
    if(name.includes('..')||name.startsWith('/')||name.includes('\\'))throw new PkgError('CORRUPT','不正なファイル名が含まれています。');
    // ローカルヘッダーから実データの開始位置を求める
    if(lo+30>cdOff)throw new PkgError('CORRUPT','ZIPの位置情報が不正です。');
    const lh=await readRange(blob,lo,lo+30),lv=new DataView(lh.buffer);
    if(u32(lv,0)!==0x04034b50)throw new PkgError('CORRUPT','ZIPのファイルヘッダーが壊れています。');
    const start=lo+30+u16(lv,26)+u16(lv,28),end=start+cs;
    if(end>cdOff)throw new PkgError('CORRUPT','ZIPのデータ範囲が不正です（ファイルが途中で切れている可能性があります）。');
    zents.set(name,{name,crc,size:cs,start,end});
  }
  // マニフェスト
  const me=zents.get('manifest.json');
  if(!me)throw new PkgError('NOT_PACKAGE','このファイルはショーケースの提出ファイルではありません（manifest.json がありません）。');
  if(me.size>MAX_MANIFEST)throw new PkgError('CORRUPT','manifest.json が大きすぎます。');
  const mb=await readRange(blob,me.start,me.end);
  if(crcUpdate(0,mb)!==me.crc)throw new PkgError('CORRUPT','manifest.json が壊れています（チェックサム不一致）。');
  let manifest;try{manifest=JSON.parse(td.decode(mb))}catch(x){throw new PkgError('CORRUPT','manifest.json を読めません。')}
  if(!manifest||manifest.format!==FORMAT)throw new PkgError('NOT_PACKAGE','このファイルはショーケースの提出ファイルではありません。');
  if(!Number.isInteger(manifest.version)||manifest.version<1)throw new PkgError('CORRUPT','パッケージの版が不正です。');
  if(manifest.version>VERSION)throw new PkgError('VERSION','より新しいバージョンのショーケースで作られた提出ファイルです。アプリを更新してから取り込んでください。');
  const pr=manifest.project;
  if(!pr||!isStr(pr.id,200)||!pr.id||!isStr(pr.name,500))throw new PkgError('BAD_PROJECT','プロジェクト情報が不正です。');
  const verr=validateProjectData(pr);
  if(verr)throw new PkgError('BAD_PROJECT','プロジェクト情報が不正です: '+verr);
  if(!Array.isArray(manifest.files)||manifest.files.length>MAX_ENTRIES)throw new PkgError('CORRUPT','ファイル一覧が不正です。');
  // ファイル一覧とZIPの実体が完全に対応していること
  const files=[],seenIds=new Set(),seenEntries=new Set();
  for(const f of manifest.files){
    if(!f||!isStr(f.id,200)||!f.id||!isStr(f.entry,100)||!/^files\/[A-Za-z0-9_.-]+$/.test(f.entry)||!isStr(f.name,2000)||!MEDIA_KINDS.includes(f.kind)||!Number.isInteger(f.size)||f.size<0||!Number.isInteger(f.crc32)||f.crc32<0||f.crc32>0xFFFFFFFF||typeof (f.type||'')!=='string')
      throw new PkgError('CORRUPT','ファイル一覧の記述が不正です。');
    if(seenIds.has(f.id)||seenEntries.has(f.entry))throw new PkgError('CORRUPT','ファイル一覧が重複しています。');
    seenIds.add(f.id);seenEntries.add(f.entry);
    const z=zents.get(f.entry);
    if(!z)throw new PkgError('CORRUPT',`ファイル「${f.name}」の実体がパッケージ内にありません（ファイルが欠けています）。`);
    if(z.size!==f.size)throw new PkgError('CORRUPT',`ファイル「${f.name}」のサイズが一致しません。`);
    if(z.crc!==f.crc32)throw new PkgError('CORRUPT',`ファイル「${f.name}」のチェックサムが一致しません。`);
    files.push({id:f.id,name:f.name,kind:f.kind,type:f.type||'',size:f.size,crc32:f.crc32,start:z.start,end:z.end});
  }
  for(const n of zents.keys())if(n!=='manifest.json'&&!seenEntries.has(n))throw new PkgError('CORRUPT',`ファイル一覧にないデータ（${n}）が含まれています。`);
  const byId=new Map(files.map(f=>[f.id,f]));
  for(const c of [...pr.cues,...pr.audioCues]){
    if(!c.fileId)continue;
    const f=byId.get(c.fileId);
    if(!f)throw new PkgError('CORRUPT',`キュー「${c.name}」が参照するファイルがパッケージにありません。`);
    if(f.kind!==c.kind)throw new PkgError('CORRUPT',`キュー「${c.name}」とファイルの種類が一致しません。`);
  }
  // 実データを全て読んで CRC32 を検証（4MiBずつ。メモリに全量は載せない）
  const total=files.reduce((s,f)=>s+f.size,0);let done=0;
  for(let i=0;i<files.length;i++){
    const f=files[i];let crc=0;
    for(let o=f.start;o<f.end;o+=CHUNK){
      const u=await readRange(blob,o,Math.min(f.end,o+CHUNK));
      crc=crcUpdate(crc,u);done+=u.length;onProgress(total?done/total:1,`ファイルを検証しています… (${i+1}/${files.length})`);
    }
    if(crc!==f.crc32)throw new PkgError('CORRUPT',`ファイル「${f.name}」の内容が壊れています（チェックサム不一致）。`);
  }
  onProgress(1,'検証が完了しました');
  return {manifest,files,byId,slice:id=>{const f=byId.get(id);return blob.slice(f.start,f.end,f.type||'application/octet-stream')}};
}

const api={FADES,FORMAT,VERSION,PkgError,crcUpdate,crcBlob,validateProjectData,buildPackage,readPackage};
root.SCPPkg=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
