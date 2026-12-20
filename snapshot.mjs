// Refresh the seed files from the public, read-only library.
import {mkdirSync,writeFileSync} from 'node:fs';
const site='https://tunes.jcb1973.dev';
async function get(path){
 const r=await fetch(site+path,{redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error(path+' returned '+r.status);
 return r;
}
const {rows}=await (await get('/library')).json();
const charts=new Map(),files=new Map();
mkdirSync('mp3',{recursive:true});
for(const {id,title,chords,recordings} of rows){
 if(!/^[a-f0-9-]{36}$/.test(id)||!title||/[\/\\\x00-\x1f]/.test(title))throw Error('Invalid tune');
 const melodies=(recordings??[{id,instrument:'mandolin',type:'melody'}]).filter(r=>r.type==='melody');
 const instruments=melodies.map(r=>r.instrument);
 if(!instruments.length)throw Error('No melody for '+title);
 for(const {id,instrument} of melodies){
  if(!/^[a-f0-9-]{36}$/.test(id)||!['mandolin','guitar'].includes(instrument))throw Error('Invalid recording');
  const name=title+(instrument==='mandolin'?'':' - '+instrument)+'.mp3';
  const key=name.normalize().toLowerCase();
  if(files.has(key))throw Error('Duplicate filename '+name);
  files.set(key,{name,id});
 }
 charts.set(title,instruments.length===1&&instruments[0]==='mandolin'?chords:{chords,instruments});
}
for(const {name,id} of files.values()){
 const r=await get('/audio/'+id);
 if(r.headers.get('content-type')!=='audio/mpeg')throw Error('Expected MP3 for '+name);
 writeFileSync('mp3/'+name,Buffer.from(await r.arrayBuffer()));
}
writeFileSync('app/charts.json',JSON.stringify(Object.fromEntries(charts),null,2)+'\n');
console.log('Saved',charts.size,'tunes. Check git status for renamed files.');
