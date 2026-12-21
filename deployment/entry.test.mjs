import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import entry from './entry.mjs';
const page=readFileSync(new URL('./home.html',import.meta.url),'utf8');
const load=(path='/',method='GET')=>entry.fetch(new Request('https://melodygongbang.com'+path,{method}));
global.fetch=async url=>{
 if(typeof url!=='string')return new Response('origin');
 assert.equal(url,'https://gegujang.github.io/melody-gongbang/deployment/home.html?v=2026122107');
 return new Response(page,{headers:{'Content-Type':'text/html'}});
};
assert.equal(await (await load('/?example=1')).text(),page);
assert.equal(await (await load('/','HEAD')).text(),'');
for(const p of ['/app/','/api','/robots.txt'])assert.equal(await (await load(p)).text(),'origin');
assert.equal(await (await load('/','POST')).text(),'origin');
global.fetch=async()=>{throw Error()};
const backup=await load();assert.equal(backup.status,200);assert.equal((await backup.text()).split('<a href=').length,9);
console.log('PASS custom domain, isolated paths, offline menu');
