'use strict';
// Only short, typed, user-visible text. No arbitrary commit messages, HTML, URLs or release bodies.
const fs=require('node:fs'), assert=require('node:assert/strict'), path=require('node:path');
const ver=x=>typeof x==='string'&&/^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.test(x);
const cmp=(a,b)=>a.split('.').map((v,k)=>Number(v)-Number(b.split('.')[k])).find(Boolean)||0;
const validCode=n=>Number.isSafeInteger(n)&&n>=1&&n<=99999999;
const notes=a=>Array.isArray(a)&&a.length>0&&a.length<=2&&new Set(a).size===a.length&&a.every(n=>
 typeof n==='string'&&n.length>=2&&n.length<=48&&n.trim()===n&&/^[\u3400-\u9fffA-Za-z0-9 ，。；、（）《》·＋+%％－-]+$/u.test(n)&&!/^(?:Official signed installation package|独立签名安装包更新|版本更新|常规更新|更新说明|版本说明|修复问题|暂无更新日志|此版本未提供更新日志|待填写|TBD)[。.]*$/i.test(n));
function android(rows,code,name,max=16){
 assert(Array.isArray(rows)&&rows.length>0&&rows.length<=max,'invalid Android history length');
 let prior=0;for(const row of rows){assert(Array.isArray(row)&&row.length===3&&validCode(row[0])&&row[0]>prior&&ver(row[1])&&notes(row[2]),'invalid Android release entry');prior=row[0];}
 assert.equal(rows.at(-1)[0],code,'real changelog for target versionCode is required');assert.equal(rows.at(-1)[1],name,'changelog versionName differs');return rows;
}
function web(root){
 const j=read(path.join(root,'release.json'),49152);assert.equal(j.schema,1);assert(ver(j.version));
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),storage=fs.readFileSync(path.join(root,'js/storage.js'),'utf8'),sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
 const tag='<script id="pt-release-history" type="application/json">',k=html.indexOf(tag);assert(k>=0&&k===html.lastIndexOf(tag));const e=html.indexOf('</script>',k+tag.length);assert(e>k);
 const embedded=html.slice(k+tag.length,e);assert(embedded.length<=18000,'embedded changelog exceeds the runtime limit of 18000 UTF-16 code units');
 assert.deepEqual(j.history,JSON.parse(embedded),'ZIP history differs from legacy bundled/online UI history');
 assert.deepEqual(Object.keys(j.history).sort(),['apk','apkFloor','schema','web','webFloor']);assert.equal(j.history.schema,1);
 const a=j.history.apk,wr=j.history.web;android(a,a.at(-1)[0],a.at(-1)[1],80);assert(validCode(j.history.apkFloor)&&j.history.apkFloor<=a.at(-1)[0]);
 assert(Array.isArray(wr)&&wr.length>0&&wr.length<=80&&ver(j.history.webFloor));let prior=null;
 for(const row of wr){assert(Array.isArray(row)&&row.length===2&&ver(row[0])&&(!prior||cmp(row[0],prior)>0)&&notes(row[1]));prior=row[0];}
 assert.equal(prior,j.version,'real changelog for target Web version is required');assert(cmp(j.history.webFloor,prior)<=0);
 assert.equal(storage.match(/window\.Toolbox\.MODULE_VERSION\s*=\s*['"](\d+\.\d+\.\d+)['"]/)?.[1],j.version);
 const assets=Array.from(html.matchAll(/\?v=(\d+\.\d+\.\d+)/g),m=>m[1]);assert(assets.length>0&&assets.every(i=>i===j.version));
 assert(sw.includes("'pocket-toolbox-v"+j.version+"'"));assert(!sw.includes("'./release.json'"),'metadata probe must not be cached');
 return j;
}
function read(p,max){const s=fs.statSync(p);assert(s.isFile()&&s.size<=max);const raw=fs.readFileSync(p);assert(raw.byteLength<=max);return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}
if(require.main===module){
 const [mode,...args]=process.argv.slice(2);
 if(mode==='web'){web(args[0]);}
 else if(mode==='android'){
  const [src,oc,code,name,size,date]=args;assert(/^[1-9]\d{0,7}$/.test(code)&&/^[1-9]\d{0,9}$/.test(size));assert(ver(name)&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(date));
  const rows=android(read(src,8192),Number(code),name);const m={versionCode:Number(code),versionName:name,assetName:'qingxia.apk',sizeBytes:Number(size),updatedAt:date,notes:rows.at(-1)[2].join(' '),apkReleaseHistory:rows};
  const txt=JSON.stringify(m)+'\n';assert(Buffer.byteLength(txt)<=6000,'leave room for the verified delta descriptor');fs.writeFileSync(oc,txt);
 }else throw Error('unknown release check');
}
module.exports={android,web,notes};