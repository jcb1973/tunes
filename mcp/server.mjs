import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const inbox=process.env.TUNE_INBOX?fs.realpathSync(process.env.TUNE_INBOX):path.resolve(root);
const book=new McpServer({name:'tune-book',version:'1.0.0'});
const title=z.string().trim().min(1).max(120);
const instrument=z.enum(['mandolin','guitar']);
const chords=z.string().max(4000);
const file=z.string().describe('Path returned by local_recordings');
const target={id:z.string().uuid(),revision:z.number().int().positive()};
const fold=s=>s.toLowerCase().replaceAll('’',"'");
function tool(name,description,inputSchema,fn,readOnlyHint=false){
 book.registerTool(name,{description,inputSchema,annotations:{readOnlyHint,destructiveHint:!readOnlyHint}},async args=>{
  try{
   return {content:[{type:'text',text:JSON.stringify(await fn(args))}]};
  }catch(e){
   return {isError:true,content:[{type:'text',text:e.message}]};
  }
 });
}
async function request(route,body){
 const key=fs.readFileSync(path.join(root,'data/.creds'),'utf8').match(/^token=([a-f0-9]{64})$/m)?.[1];
 if(!key)throw Error('Missing Tune Book credential');
 const res=await fetch('https://tunes.jcb1973.dev'+route,{
  redirect:'error',signal:AbortSignal.timeout(45000),
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  method:body?'POST':'GET',body:body?JSON.stringify(body):undefined
 });
 if(res.status===409)throw Error('Duplicate title, recording conflict or stale revision. Refresh the library before retrying.');
 if(!res.ok)throw Error('Tune Book returned HTTP '+res.status);
 const data=await res.json();
 if(!body&&!data.editor)throw Error('Editing credential rejected');
 return data;
}
function encode(file){
 const source=fs.realpathSync(path.resolve(file.startsWith("mp3/")?root:inbox,file));
 if(![inbox,path.join(root,'mp3')].includes(path.dirname(source))||!fs.statSync(source).isFile()||!/[.](mp3|m4a)$/i.test(source))throw Error('Choose a file from local_recordings.');
 // Reverse for the second pass so gaps between phrases are never cut.
 const trim='silenceremove=start_periods=1:start_duration=0.07:start_threshold=-34dB:start_silence=0.1';
 const audio=execFileSync(process.env.FFMPEG || 'ffmpeg',['-nostdin','-v','error','-protocol_whitelist','file',
  '-f',/\.mp3$/i.test(source)?'mp3':'mov','-i',source,'-vn','-map_metadata','-1','-af',
  trim+',areverse,'+trim.replace('-34dB','-46dB')+',areverse','-c:a','libmp3lame','-q:a','2','-f','mp3','pipe:1'],
  {timeout:30000,maxBuffer:16*1024*1024});
 if(audio.length<512)throw Error('No melody detected');
 return audio.toString('base64');
}
tool('list_tunes','Read the live library including available recordings, chord charts, IDs and revisions.',{search:z.string().optional()},async ({search=''})=>
 (await request('/library')).rows.filter(r=>fold(r.title).includes(fold(search))),true);
tool('local_recordings','List source recordings in the inbox and published copies in mp3/.',{},async ()=>
 [inbox,path.join(root,'mp3')].flatMap(dir=>fs.existsSync(dir)?fs.readdirSync(dir)
  .filter(f=>/\.(mp3|m4a)$/i.test(f)).map(f=>dir===inbox?f:'mp3/'+f):[]),true);
const live=' Changes the public library. Ask John before live changes.';
tool('add_tune','Publish the first melody for a new Title (Key). For an existing entry use add_recording.'+live,
 {file,title,instrument:instrument.optional(),chords:chords.optional()},async ({file,title,instrument='mandolin',chords=''})=>{
  const {rows}=await request('/library');
  if(instrument!=='mandolin'&&!rows[0]?.recordings)throw Error('Upgrade the library service before publishing guitar.');
  return request('/edit',{title,chords,instrument,mp3:encode(file)});
 });
function edit(name,description,fields,update){
 tool(name,description+' Use the ID and revision from list_tunes.'+live,{...target,...fields},async args=>{
  const row=(await request('/library')).rows.find(r=>r.id===args.id&&r.revision===args.revision);
  if(!row)throw Error('Tune changed or missing. Refresh the library.');
  return request('/edit',{id:row.id,revision:row.revision,title:row.title,chords:row.chords,...update(args,row)});
 });
}
edit('set_chords','Replace the backup chord chart.',{chords},({chords})=>({chords}));
edit('rename_tune','Change title or displayed key. No audio transposition.',{title},({title})=>({title}));
function recording(action){
 return ({file,instrument},row)=>{
  if(!row.recordings)throw Error('Upgrade the library service before editing recordings.');
  const melodies=row.recordings.filter(r=>r.type==='melody');
  if(!instrument&&melodies.length===1)instrument=melodies[0].instrument;
  if(!instrument)throw Error('Choose an instrument.');
  const exists=melodies.some(r=>r.instrument===instrument);
  if(action==='add'&&exists)throw Error('Melody exists. Use replace_recording.');
  if(action==='replace'&&!exists)throw Error('No such melody. Use add_recording.');
  return {instrument,action,mp3:encode(file)};
 };
}
edit('add_recording','Add another instrument’s melody in the same key, sharing the chart.',{file,instrument},recording('add'));
edit('replace_recording','Replace only the selected instrument’s melody.',{file,instrument:instrument.optional()},recording('replace'));
await book.connect(new StdioServerTransport());
