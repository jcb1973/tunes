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

test('Tunes over stdio',async t=>{
 const client=new Client({name:'check',version:'1'});
 const live=process.env.READ_ONLY_LIVE==='1';
 let script=import.meta.dirname+'/server.mjs';
 if(!live){
  const dir=fs.mkdtempSync(import.meta.dirname+'/test-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.mkdirSync(dir+'/data');fs.mkdirSync(dir+'/mcp');
  fs.writeFileSync(dir+'/data/.creds','token='+randomBytes(32).toString('hex'));
  fs.copyFileSync('../mp3/Liberty (D).mp3',dir+'/test.mp3');
  const socket=net.createServer().listen(0,'127.0.0.1');await once(socket,'listening');
  const port=socket.address().port;socket.close();
  const base='http://127.0.0.1:'+port;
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
 assert.equal((await client.listTools()).tools.length,6);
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
 assert.deepEqual((await call('list_tunes',{search:'New (C)'}))[0],{id,title:'New (C)',chords:'C F G',revision:4});
 await call('add_tune',{...input,file:'../../server.mjs'},true);
});
