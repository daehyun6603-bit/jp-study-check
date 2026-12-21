/* Old D1 server code, kept only for the two pieces the app still uses:
   learningEntries (last study times for kanji cards) and databaseSession. */
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const integer=v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;
const date=v=>{if(typeof v==='number')return integer(v);if(typeof v!=='string'||!v.trim())return null;const n=Date.parse(v);return Number.isSafeInteger(n)&&n>=0?n:null;};
const parse=s=>{try{return JSON.parse(s)}catch{return null}};
const projectionSchemas={
 jp_srs_v6:['word',null],
 jp_skill_v1:['skill',null],
 jp_grammar_mastery_srs_v4:['grammar',null],
 jp_kanji_reading_v1:['kanji','records'],
 jp_mastered_word_check_v1:['mastered','history'],
 jp_evening_errors_v1:['wrong','records'],
 jp_practice_question_history_v1:['practice','rows'],
};
export function learningEntries(key,raw){
 if(typeof raw!=='string')return [];
 const schema=projectionSchemas[key];if(!schema)return [];
 const value=parse(raw);if(!object(value))return [];
 const [kind,field]=schema,records=field?value[field]:value;
 if(!object(records))return [];
 const rows=[];
 for(const [entry,record] of Object.entries(records)){
  if(!entry||entry.length>4096||!object(record))continue;
  // Skill rows contain per-skill counters. Aggregate only explicitly numeric
  // fields; raw state remains authoritative even if a legacy record differs.
  let seen=integer(record.seen),correct=integer(record.correct);
  if(kind==='skill'&&(seen===null||correct===null)){
   const stats=Object.values(record).filter(object);
   const s=stats.map(r=>integer(r.seen)).filter(v=>v!==null),c=stats.map(r=>integer(r.correct)).filter(v=>v!==null);
   if(s.length)seen=integer(s.reduce((a,b)=>a+b,0));if(c.length)correct=integer(c.reduce((a,b)=>a+b,0));
  }
  rows.push([key,entry,kind,date(record.nextReviewDate??record.nextReviewAt??record.dueAt),date(record.lastStudied??record.lastAt??record.last),integer(record.reps),seen,correct]);
 }
 return rows;
}
export function databaseSession(db){return db.withSession?db.withSession("first-primary"):db}
