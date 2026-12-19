import http from 'node:http';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {timingSafeEqual, randomUUID} from 'node:crypto';
const data=process.env.DATA_DIR||'../data';
const secret=Buffer.from('Bearer '+fs.readFileSync(data+'/.creds','utf8').match(/^token=([a-f0-9]{64})$/m)[1]);
const db=new DatabaseSync(data+'/book.db');
db.exec('CREATE TABLE IF NOT EXISTS tunes(id TEXT PRIMARY KEY,title TEXT UNIQUE COLLATE NOCASE,chords TEXT, mime TEXT,audio BLOB)');
const insert=db.prepare('INSERT OR IGNORE INTO tunes(id,title,chords,mime,audio) VALUES (?,?,?,?,?)');
if(!db.prepare('SELECT count(*) n FROM tunes').get().n){
 const audioDir=fs.existsSync('../mp3')?'../mp3':'../Trimmed MP3s';
 db.exec('BEGIN');
 for(const [title,chords] of Object.entries(JSON.parse(fs.readFileSync('charts.json'))))
  insert.run(randomUUID(),title,chords,'audio/mpeg',fs.readFileSync(audioDir+'/'+title+'.mp3'));
 db.exec('COMMIT');
}
if(!db.prepare('PRAGMA table_info(tunes)').all().some(col=>col.name==='revision')){
 db.exec('ALTER TABLE tunes ADD COLUMN revision INTEGER NOT NULL DEFAULT 1');
}
const page=fs.readFileSync('index.html');
http.createServer(async(req,res)=>{
 const send=(status,body='',type='text/plain')=>{
  res.writeHead(status,{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Content-Length':Buffer.byteLength(body)});
  res.end(body);
 };
 try{
 const path=req.url.split('?')[0];
 const auth=Buffer.from(req.headers.authorization||'');
 const editor=auth.length===secret.length && timingSafeEqual(auth,secret);
 if(req.method==='GET'||req.method==='HEAD'){
  if(path==='/')return send(200,page,'text/html; charset=utf-8');
  if(path==='/library')return send(200,JSON.stringify({editor,rows:db.prepare('SELECT id,title,chords,revision FROM tunes').all()}),'application/json');
  if(!/^\/audio\/[a-f0-9-]{36}$/.test(path))return send(404);
  const row=db.prepare('SELECT mime,audio FROM tunes WHERE id=?').get(path.slice(7));
  if(!row)return send(404);
  const size=row.audio.length;
  res.setHeader('Accept-Ranges','bytes');
  const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
  if(!range)return send(200,row.audio,row.mime);
  const start=+range[1], end=Math.min(size-1,range[2]?+range[2]:size-1);
  if(start>end)return send(416);
  res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size);
  return send(206,row.audio.subarray(start,end+1),row.mime);
 }
 if(!editor)return send(403);
 if(req.method!=='POST'||path!=='/edit')return send(404);
 const chunks=[];let total=0;
 for await(const part of req){
  total+=part.length;
  if(total>23*1024*1024)return send(413);
  chunks.push(part);
 }
 const {id,revision,title,chords,mp3}=JSON.parse(Buffer.concat(chunks));
 if(typeof title!=='string'||!title.trim()||title.length>120||
    typeof chords!=='string'||chords.length>4000)return send(400);
 const audio=mp3===undefined?null:Buffer.from(mp3,'base64');
 if(audio && (audio.length<128||audio.length>16*1024*1024||
    !(audio.toString('ascii',0,3)==='ID3'||(audio[0]===255&&(audio[1]&224)===224))))return send(400);
 const target=id===undefined?randomUUID():id;
 if(id===undefined){
  if(!audio)return send(400);
  if(!insert.run(target,title,chords,'audio/mpeg',audio).changes)return send(409);
 }else{
  const result=db.prepare(`UPDATE OR IGNORE tunes SET title=?, chords=?,
   mime=coalesce(?,mime), audio=coalesce(?,audio), revision=revision+1
   WHERE id=? AND revision=?`).run(title,chords,audio?'audio/mpeg':null,audio,id,revision);
  if(!result.changes)return send(409);
 }
 return send(200,JSON.stringify({id:target,title,revision:id===undefined?1:revision+1}),'application/json');
 }catch{if(!res.headersSent)send(400)}
}).listen(Number(process.env.PORT||3000),'0.0.0.0');
