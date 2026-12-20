import http from 'node:http';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {timingSafeEqual} from 'node:crypto';
import {library} from './library.mjs';
const data=process.env.DATA_DIR||'../data';
const secret=Buffer.from('Bearer '+fs.readFileSync(data+'/.creds','utf8').match(/^token=([a-f0-9]{64})$/m)[1]);
const db=new DatabaseSync(data+'/book.db');
const book=library(db);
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
  if(path==='/library')return send(200,JSON.stringify({editor,rows:book.rows()}),'application/json');
  if(!/^\/audio\/[a-f0-9-]{36}$/.test(path))return send(404);
  const row=db.prepare('SELECT mime,audio FROM recordings WHERE id=?').get(path.slice(7));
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
 const input=JSON.parse(Buffer.concat(chunks));
 const {title,chords,mp3}=input;
 if(typeof title!=='string'||!title.trim()||title.length>120||
    typeof chords!=='string'||chords.length>4000)return send(400);
 const audio=mp3===undefined?null:Buffer.from(mp3,'base64');
 if(audio && (audio.length<128||audio.length>16*1024*1024||
    !(audio.toString('ascii',0,3)==='ID3'||(audio[0]===255&&(audio[1]&224)===224))))return send(400);
 return send(200,JSON.stringify(book.edit(input,audio)),'application/json');
 }catch(error){
  if(!res.headersSent)send(error.message==='Conflict'||error.errcode===2067?409:400);
 }
}).listen(Number(process.env.PORT||3000),'0.0.0.0');
