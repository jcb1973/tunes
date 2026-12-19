// Refresh the seed files from the public, read-only library.
import {mkdirSync,writeFileSync} from 'node:fs';
const site='https://tunes.jcb1973.dev';
async function get(path){
 const r=await fetch(site+path,{redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error(path+' returned '+r.status);
 return r;
}
const {rows}=await (await get('/library')).json();
const charts=new Map();
mkdirSync('mp3',{recursive:true});
for(const {id,title,chords} of rows){
 if(!/^[a-f0-9-]{36}$/.test(id)||!title||/[\/\\\x00-\x1f]/.test(title))throw Error('Invalid tune');
 const r=await get('/audio/'+id);
 if(r.headers.get('content-type')!=='audio/mpeg')throw Error('Expected MP3 for '+title);
 writeFileSync('mp3/'+title+'.mp3',Buffer.from(await r.arrayBuffer()));
 charts.set(title,chords);
}
writeFileSync('app/charts.json',JSON.stringify(Object.fromEntries(charts),null,2)+'\n');
console.log('Saved',charts.size,'tunes. Check git status for renamed files.');
