import fs from 'node:fs';
import {randomUUID} from 'node:crypto';

export function library(db){
 function transaction(fn){
  db.exec('BEGIN IMMEDIATE');
  try{
   const result=fn();
   db.exec('COMMIT');
   return result;
  }catch(error){
   db.exec('ROLLBACK');
   throw error;
  }
 }
 db.exec('PRAGMA foreign_keys=ON');
 transaction(()=>{
  const columns=db.prepare('PRAGMA table_info(tunes)').all().map(c=>c.name);
  const legacy=columns.includes('audio');
  if(legacy)db.exec('ALTER TABLE tunes RENAME TO legacy_tunes');
  db.exec(`
   CREATE TABLE IF NOT EXISTS tunes(
    id TEXT PRIMARY KEY,title TEXT UNIQUE COLLATE NOCASE,chords TEXT,revision INTEGER NOT NULL DEFAULT 1
   );
   CREATE TABLE IF NOT EXISTS recordings(
    id TEXT PRIMARY KEY,tune_id TEXT NOT NULL REFERENCES tunes(id),
    instrument TEXT NOT NULL,type TEXT NOT NULL,mime TEXT NOT NULL,audio BLOB NOT NULL,
    UNIQUE(tune_id,instrument,type)
   );
  `);
  if(legacy){
   // Keep old audio URLs and optimistic locking tokens intact.
   db.exec(`
    INSERT INTO tunes SELECT id,title,chords,${columns.includes('revision')?'revision':'1'} FROM legacy_tunes;
    INSERT INTO recordings SELECT id,id,'mandolin','melody',mime,audio FROM legacy_tunes;
    DROP TABLE legacy_tunes;
   `);
  }
  if(!db.prepare('SELECT 1 FROM tunes LIMIT 1').get()){
   const dir=fs.existsSync('../mp3')?'../mp3':'../Trimmed MP3s';
   for(const [title,chart] of Object.entries(JSON.parse(fs.readFileSync('charts.json')))){
    const id=randomUUID();
    const {chords,instruments}=typeof chart==='string'?{chords:chart,instruments:['mandolin']}:chart;
    db.prepare('INSERT INTO tunes(id,title,chords) VALUES (?,?,?)').run(id,title,chords);
    for(const [i,instrument] of instruments.entries()){
     const suffix=instrument==='mandolin'?'':' - '+instrument;
     add(i?randomUUID():id,id,instrument,fs.readFileSync(dir+'/'+title+suffix+'.mp3'));
    }
   }
  }
 });
 function add(id,tune,instrument,audio){
  db.prepare("INSERT INTO recordings(id,tune_id,instrument,type,mime,audio) VALUES (?,?,?,'melody','audio/mpeg',?)").run(id,tune,instrument,audio);
 }
 function rows(){
  return db.prepare(`SELECT t.id,title,chords,revision,
   json_group_array(json_object('id',r.id,'instrument',instrument,'type',type) ORDER BY instrument DESC) recordings
   FROM tunes t JOIN recordings r ON r.tune_id=t.id GROUP BY t.id ORDER BY t.rowid`).all()
   .map(row=>({...row,recordings:JSON.parse(row.recordings)}));
 }
 function edit({id,revision,title,chords,instrument,action},audio){
  const fresh=id===undefined;
  if(fresh){
   if(!audio||action!==undefined)throw Error('Invalid new tune');
   instrument??='mandolin';
  }else if(!Number.isSafeInteger(revision)||revision<1)throw Error('Invalid revision');
  if(audio){
   if(!['mandolin','guitar'].includes(instrument))throw Error('Choose an instrument');
   if(!fresh&&!['add','replace'].includes(action))throw Error('Choose an action');
  }else if(action||instrument)throw Error('Missing audio');
  const target=fresh?randomUUID():id;
  return transaction(()=>{
   if(fresh){
    db.prepare('INSERT INTO tunes(id,title,chords) VALUES (?,?,?)').run(target,title,chords);
    add(target,target,instrument,audio);
   }else{
    const updated=db.prepare('UPDATE tunes SET title=?,chords=?,revision=revision+1 WHERE id=? AND revision=?')
     .run(title,chords,id,revision);
    if(!updated.changes)throw Error('Conflict');
    if(action==='add')add(randomUUID(),id,instrument,audio);
    if(action==='replace'){
     const changed=db.prepare("UPDATE recordings SET audio=? WHERE tune_id=? AND instrument=? AND type='melody'")
      .run(audio,id,instrument);
     if(!changed.changes)throw Error('Conflict');
    }
   }
   return {id:target,title,revision:fresh?1:revision+1};
  });
 }
 return {rows,edit};
}
