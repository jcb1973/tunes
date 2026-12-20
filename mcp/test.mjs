import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {once} from 'node:events';
import net from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import {library} from '../app/library.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

test('Existing recordings keep their audio, IDs, chords and revisions across restarts',()=>{
 for(const revision of [null,7]){
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE tunes(id TEXT PRIMARY KEY,title TEXT UNIQUE COLLATE NOCASE,chords TEXT,mime TEXT,audio BLOB)');
  db.exec("INSERT INTO tunes VALUES ('a','Test (C)','C F','audio/mpeg',x'0102')");
  if(revision)db.exec('ALTER TABLE tunes ADD COLUMN revision INTEGER NOT NULL DEFAULT 7');
  for(let i=0;i<2;i++){
   const book=library(db);
   assert.deepEqual(book.rows(),[{id:'a',title:'Test (C)',chords:'C F',revision:revision||1,
    recordings:[{id:'a',instrument:'mandolin',type:'melody'}]}]);
   assert.equal(db.prepare("SELECT hex(audio) data FROM recordings WHERE id='a'").get().data,'0102');
  }
  db.close();
 }
});

test('Failed recording edits leave the tune and both recordings intact',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE tunes(id TEXT PRIMARY KEY,title TEXT,chords TEXT,mime TEXT,audio BLOB)");
 db.exec("INSERT INTO tunes VALUES ('a','Test (C)','C F','audio/mpeg',x'01')");
 const book=library(db);
 const input={id:'a',title:'Test (C)',chords:'C F',revision:1,instrument:'guitar',action:'add'};
 book.edit(input,Buffer.from([2]));
 const before=book.rows();
 for(const change of [
  {revision:1,action:'replace'},
  {revision:2,action:'add'},
  {revision:2,action:'replace',instrument:'banjo'},
  {revision:2,action:'replace',instrument:undefined}
 ]){
  assert.throws(()=>book.edit({...input,...change,chords:'changed'},Buffer.from([3])));
  assert.deepEqual(book.rows(),before);
  assert.deepEqual(db.prepare('SELECT hex(audio) data FROM recordings ORDER BY instrument').all().map(r=>r.data),['02','01']);
 }
 db.close();
});

test('Tunes over stdio',async t=>{
 const client=new Client({name:'check',version:'1'});
 const live=process.env.READ_ONLY_LIVE==='1';
 let base,dir,script=import.meta.dirname+'/server.mjs';
 if(!live){
  dir=fs.mkdtempSync(import.meta.dirname+'/test-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.mkdirSync(dir+'/data');fs.mkdirSync(dir+'/mcp');
  fs.writeFileSync(dir+'/data/.creds','token='+randomBytes(32).toString('hex'));
  fs.copyFileSync('../mp3/Liberty (D).mp3',dir+'/test.mp3');
  const socket=net.createServer().listen(0,'127.0.0.1');await once(socket,'listening');
  const port=socket.address().port;socket.close();
  base='http://127.0.0.1:'+port;
  const app=spawn(process.execPath,['server.mjs'],{cwd:'../app',env:{...process.env,PORT:port,DATA_DIR:dir+'/data'},stdio:'inherit'});
  t.after(()=>app.kill());
  script=dir+'/mcp/server.mjs';
  const src=fs.readFileSync('server.mjs','utf8').replace('https://tunes.jcb1973.dev',base);
  assert(!src.includes('jcb1973.dev'));
  fs.writeFileSync(script,src);
  for(let i=0;i<50;i++){try{await fetch(base);break}catch{await delay(60)}}
  assert.equal((await fetch(base+'/edit',{method:'POST'})).status,403);
 }
 await client.connect(new StdioClientTransport({command:process.execPath,args:[script],env:live&&process.env.TUNE_INBOX?{TUNE_INBOX:process.env.TUNE_INBOX}:{}}));
 t.after(()=>client.close());
 const call=async(name,args={},fail=false)=>{
  const r=await client.callTool({name,arguments:args});
  assert.equal(!!r.isError,fail,r.content[0].text);
  if(!fail)return JSON.parse(r.content[0].text);
 };
 assert.equal((await client.listTools()).tools.length,7);
 const rows=await call('list_tunes');
 console.log('Library size',rows.length);
 assert(rows.length>=16);
 if(live){assert((await call('local_recordings')).length>=16);return}
 const input={file:'test.mp3',title:'Test (C)',chords:'C G'};
 const {id}=await call('add_tune',input);
 await call('add_tune',input,true);
 await call('rename_tune',{id,revision:1,title:'New (C)'});
 await call('set_chords',{id,revision:1,chords:'C'},true);
 await call('set_chords',{id,revision:2,chords:'C F G'});
 await call('replace_recording',{id,revision:3,file:'test.mp3'});
 const getTune=async()=>(await call('list_tunes',{search:'New (C)'}))[0];
 const mandolin={id,instrument:'mandolin',type:'melody'};
 assert.deepEqual(await getTune(),{id,title:'New (C)',chords:'C F G',revision:4,recordings:[mandolin]});
 const guitar={id,revision:4,file:'test.mp3',instrument:'guitar'};
 await call('replace_recording',guitar,true);
 await call('add_recording',guitar);
 await call('add_recording',{...guitar,revision:5},true);
 await call('replace_recording',guitar,true);
 await call('replace_recording',{id,revision:5,file:'test.mp3'},true);
 const both=await getTune();
 assert.equal(both.revision,5);
 assert.equal(both.recordings.length,2);
 const second=both.recordings.find(r=>r.instrument==='guitar');
 assert.notEqual(second.id,id);
 const audio=async id=>Buffer.from(await (await fetch(base+'/audio/'+id)).arrayBuffer());
 const original=await audio(id);
 fs.copyFileSync('../mp3/Big Sciota (G).mp3',dir+'/other.mp3');
 await call('replace_recording',{...guitar,file:'other.mp3',revision:5});
 assert.deepEqual(await audio(id),original);
 assert.notDeepEqual(await audio(second.id),original);
 const range=await fetch(base+'/audio/'+second.id,{headers:{Range:'bytes=0-31'}});
 assert.equal(range.status,206);
 assert.equal((await range.arrayBuffer()).byteLength,32);
 await call('set_chords',{id,revision:6,chords:'C G'});
 assert.deepEqual(await getTune(),{...both,chords:'C G',revision:7});
 await call('add_tune',{...input,title:'New (G)',instrument:'guitar'});
 const [single]=await call('list_tunes',{search:'New (G)'});
 assert.deepEqual(single.recordings,[{id:single.id,instrument:'guitar',type:'melody'}]);
 // Snapshot into the test directory and start a fresh library from those files.
 fs.mkdirSync(dir+'/app');
 fs.writeFileSync(dir+'/snapshot.mjs',fs.readFileSync('../snapshot.mjs','utf8').replace('https://tunes.jcb1973.dev',base));
 await promisify(execFile)(process.execPath,['snapshot.mjs'],{cwd:dir});
 const cwd=process.cwd();
 try{
  process.chdir(dir+'/app');
  const db=new DatabaseSync(':memory:');
  const restored=library(db).rows();
  for(const entry of [both,single]){
   const row=restored.find(r=>r.title===entry.title);
   assert.equal(row.chords,'C G');
   assert.deepEqual(row.recordings.map(r=>r.instrument),entry.recordings.map(r=>r.instrument));
   for(const r of row.recordings){
    const src=entry.recordings.find(x=>x.instrument===r.instrument);
    assert.deepEqual(Buffer.from(db.prepare('SELECT audio FROM recordings WHERE id=?').get(r.id).audio),await audio(src.id));
   }
  }
  db.close();
 }finally{process.chdir(cwd)}
 await call('add_tune',{...input,file:'../../server.mjs'},true);
});
