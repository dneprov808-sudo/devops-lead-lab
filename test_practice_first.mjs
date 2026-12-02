import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("./site/templates/course.js",import.meta.url),"utf8");
const {PRACTICE_FIRST_CASES,practiceFirstEvidence,practiceFirstCheck}=new Function(source+"\nreturn {PRACTICE_FIRST_CASES,practiceFirstEvidence,practiceFirstCheck};")();
const course=JSON.parse(readFileSync(new URL("./learning/course.json",import.meta.url),"utf8"));
const topics=new Set(course.modules.flatMap(m=>m.topics.map(t=>t.id)));
assert.equal(PRACTICE_FIRST_CASES.length,3);
assert.equal(new Set(PRACTICE_FIRST_CASES.map(c=>c.id)).size,3);
for(const c of PRACTICE_FIRST_CASES){
  assert.ok(topics.has(c.topic));
  assert.equal(c.commands.filter(x=>x.evidence).length,2);
  assert.equal(c.choices.length,c.feedback.length);
  assert.equal(practiceFirstCheck(c,new Set(),c.correct),null);
  const optional=new Set(c.commands.flatMap((cmd,i)=>cmd.evidence?[]:[i]));
  assert.equal(practiceFirstEvidence(c,optional),false);
  const required=new Set(c.commands.flatMap((cmd,i)=>cmd.evidence?[i]:[]));
  assert.equal(practiceFirstEvidence(c,required),true);
  assert.equal(practiceFirstCheck(c,required,c.correct).correct,true);
  assert.equal(practiceFirstCheck(c,required,(c.correct+1)%c.choices.length).correct,false);
  assert.equal(practiceFirstCheck(c,required,-1),null);
  assert.equal(practiceFirstCheck(c,required,99),null);
  assert.ok(c.source.startsWith("https://"));
}
console.log("Practice First: evidence gate, three unique cases, correct/incorrect feedback and route linkage PASS");
