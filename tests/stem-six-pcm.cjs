const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const chunked=vm.runInNewContext(fs.readFileSync('stem-six-worker.js','utf8')+'\nchunked',{self:{},Blob,Float32Array});
(async()=>{
const N=343980,S=N*.75;
for(const n of [1,N,N+1,N+S+333]){
 const x=new Float32Array(n),data=new Float32Array(12*N);
 let count=0;
 const rows=await chunked(x,x,async()=>{
   count++;
   for(let k=0;k<12;k++)data.fill((k%2?-1:1)*count/8,k*N,(k+1)*N);
   return {dims:[1,6,2,N],data};
 },()=>{},true);
 assert.equal(rows.length,6);
 for(const row of rows){
 const b=Buffer.from(await row.blob.arrayBuffer());
 assert.equal(b.length,44+n*4);assert.equal(b.readUInt32LE(40),4*n);
 assert.equal(b.readUInt32LE(24),44100);
 for(let i=0;i<n;i++){
 const j=Math.min(count-1,Math.floor(i/S)),t=i-j*S;
 const val=4096*(j&&t<N-S?j+(t+1)/(N-S+1):j+1);
 assert(Math.abs(b.readInt16LE(44+4*i)-val)<1);
 assert(Math.abs(b.readInt16LE(46+4*i)+val)<1);
 }
 }
 console.log(n,'PASS');
}
})();