// Read-only product planner. Inputs are hydrated observations, NOT authenticated API responses.
const REPO="dneprov808-sudo/devops-lead-lab", BASE="academy/stable";
const ID=/^DEV-\d{3}$/, SHA=/^[a-f0-9]{40}$/;
const branchFor=id=>"academy/"+id.toLowerCase();
const text=x=>typeof x==="string"&&x.trim().length>0;
const unique=a=>new Set(a).size===a.length;
const priority={P0:0,P1:1,P2:2};
const protectedPath=p=>/^(?:\.github\/|orchestration\/|development\/|deploy\/|labs\/|training\/|AGENTS\.md$|ROADMAP\.md$|SKILL_MATRIX\.md$|site\/build\.py$|release\/gate\.py$|release\/security|requirements)/.test(p);
function require(ok,msg){if(!ok)throw Error(msg)}
export function validateBacklog(b){
  require(b?.schema_version===1&&b.policy_revision===1&&b.mode==="manual_merge_pilot"&&SHA.test(b.baseline)&&b.wip_limit===1,"unsupported policy");
  require(Array.isArray(b.tasks)&&b.tasks.length>0,"empty backlog");
  const ids=b.tasks.map(t=>t.id),ranks=b.tasks.map(t=>t.rank);
  require(unique(ids)&&ids.every(id=>ID.test(id))&&unique(ranks)&&ranks.every(n=>Number.isSafeInteger(n)&&n>0),"duplicate or invalid task identity");
  for(const t of b.tasks){
    require(Object.hasOwn(priority,t.priority)&&text(t.problem)&&text(t.outcome),"missing outcome/priority "+t.id);
    require(Array.isArray(t.dependencies)&&unique(t.dependencies)&&t.dependencies.every(id=>ids.includes(id)&&id!==t.id&&b.tasks.find(x=>x.id===id).rank<t.rank),"invalid dependency "+t.id);
    require(Array.isArray(t.paths)&&t.paths.length>0&&unique(t.paths)&&t.paths.every(p=>text(p)&&!p.includes("..")&&!p.startsWith("/")&&!protectedPath(p)),"unsafe scope "+t.id);
    require(Array.isArray(t.evidence)&&t.evidence.length>0&&t.evidence.every(e=>text(e.path)&&text(e.locator)),"missing observed gap "+t.id);
    require(Array.isArray(t.acceptance)&&t.acceptance.length>=2&&unique(t.acceptance.map(a=>a.id))&&t.acceptance.every(a=>/^A\d+$/.test(a.id)&&text(a.criterion)),"missing measurable acceptance "+t.id);
    require(Array.isArray(t.non_goals)&&t.non_goals.length>0&&t.non_goals.every(text),"missing scope limits "+t.id);
  }
  return [...b.tasks].sort((a,b)=>priority[a.priority]-priority[b.priority]||a.rank-b.rank||a.id.localeCompare(b.id));
}
export function checkScope(task,changedPaths){
  if(!Array.isArray(changedPaths)||!changedPaths.length||!unique(changedPaths))return false;
  return changedPaths.every(p=>task.paths.includes(p)&&!protectedPath(p));
}
function validStableCI(ci,sha){
  return ci?.sha===sha&&ci.repo===REPO&&ci.branch===BASE&&ci.event==="push"&&ci.workflow==="academy-release.yml"&&ci.job==="academy-release-gate"&&ci.status==="completed"&&ci.conclusion==="success"&&Number.isSafeInteger(ci.run_id)&&ci.run_id>0;
}
function owned(pr,t){
  return pr?.base===BASE&&pr.head===branchFor(t.id)&&pr.head_repo===REPO&&pr.author==="dneprov808-sudo"&&pr.marker==="academy-dev:v1/"+t.id;
}
const decision=(status,extra={})=>({status,...extra,writes:0,merge_allowed:false});
export function plan(backlog,snapshot){
  let tasks;
  try{tasks=validateBacklog(backlog)}catch(error){return decision("BLOCKED",{reason:error.message})}
  if(!snapshot||snapshot.repo!==REPO||snapshot.ref!==BASE||!SHA.test(snapshot.sha)||snapshot.final_sha!==snapshot.sha||snapshot.state_auto_merge!==false||snapshot.complete_pr_list!==true||!Array.isArray(snapshot.prs)||!Array.isArray(snapshot.delivered))return decision("BLOCKED",{reason:"missing/stale preflight or changed governance"});
  if(!unique(snapshot.prs.map(p=>p.number))||snapshot.prs.some(p=>!Number.isSafeInteger(p.number)||p.number<1||!["open","closed"].includes(p.state)||!text(p.base)||!text(p.head)))return decision("BLOCKED",{reason:"invalid PR inventory"});
  const active=snapshot.prs.filter(p=>p.base===BASE&&p.state==="open");
  if(active.length>1)return decision("BLOCKED",{reason:"WIP limit exceeded"});
  if(active.length===1){
    const pr=active[0],t=tasks.find(t=>owned(pr,t));
    if(!t)return decision("WAIT_EXTERNAL_PR",{pr:pr.number});
    if(!SHA.test(pr.head_sha)||!checkScope(t,pr.changed_paths))return decision("BLOCKED",{reason:"unverified PR head or forbidden diff",pr:pr.number});
    return decision("REVIEW_EXISTING_PR",{task:t.id,pr:pr.number,head_sha:pr.head_sha});
  }
  if(!validStableCI(snapshot.stable_ci,snapshot.sha))return decision("WAIT_STABLE_CI",{sha:snapshot.sha});
  const done=new Set();
  for(const d of snapshot.delivered){
    const t=tasks.find(t=>t.id===d.task),pr=snapshot.prs.find(p=>p.number===d.pr);
    if(!t||done.has(t.id)||!owned(pr,t)||pr.state!=="closed"||pr.merged!==true||!SHA.test(pr.merge_sha)||d.merge_sha!==pr.merge_sha||d.observed_sha!==snapshot.sha||d.ancestor_verified!==true||d.acceptance_rechecked!==true)return decision("BLOCKED",{reason:"invalid/unconfirmed delivery"});
    done.add(t.id);
  }
  const task=tasks.find(t=>!done.has(t.id)&&t.dependencies.every(id=>done.has(id)));
  if(!task)return done.size===tasks.length?decision("NO_WORK"):decision("BLOCKED",{reason:"unresolved dependency"});
  if(snapshot.prs.some(p=>p.head===branchFor(task.id)))return decision("BLOCKED",{task:task.id,reason:"previous PR exists but delivery not verified; reconcile, never duplicate"});
  const gap=snapshot.gap;
  if(gap?.task!==task.id||gap.sha!==snapshot.sha||!["present","absent"].includes(gap.status)||!Array.isArray(gap.observations)||!task.evidence.every(e=>gap.observations.some(o=>o.path===e.path&&o.locator===e.locator&&text(o.finding))))return decision("RECHECK_GAP",{task:task.id,paths:task.evidence});
  if(gap.status==="absent")return decision("NO_WORK_REVIEW",{task:task.id,reason:"gap no longer observed; owner reconciliation, no filler PR"});
  return decision("CANDIDATE",{task:task.id,branch:branchFor(task.id),base_sha:snapshot.sha,paths:task.paths,acceptance:task.acceptance});
}
