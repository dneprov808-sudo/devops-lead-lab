"use strict";
// Route derives from content IDs, never from the current chapter count or array index.
const COURSE_POSITION="academy-site-course-position-v1";
const COURSE_READING="academy-site-reading-v1";
const COURSE_PARTS="academy-site-course-parts-v1";
const COURSE_BOOKMARKS="academy-site-bookmarks-v1";
function coursePart(value){return Number.isInteger(value)&&value>=0&&value<=2?value:0}
function courseParts(raw,route){
  const result=Object.create(null);
  try{const parsed=JSON.parse(raw||"{}");for(const s of route)if(s.kind==="chapter"&&Number.isInteger(parsed?.[s.id]))result[s.id]=coursePart(parsed[s.id])}catch{}
  return result;
}
function courseBookmarks(raw,route){
  try{const values=JSON.parse(raw||"[]"),ids=new Set(route.map(s=>s.id));if(Array.isArray(values))return [...new Set(values.filter(x=>ids.has(x)))]}catch{}
  return [];
}
function courseLocation(route,hash){
  if(typeof hash!=="string"||!hash.startsWith("#step="))return null;
  try{const match=/^#step=([^&]+)(?:&part=([0-2]))?$/.exec(hash);if(!match)return null;
    const id=decodeURIComponent(match[1]),index=route.findIndex(s=>s.id===id);
    if(index<0)return null;
    return {index,part:route[index].kind==="chapter"?coursePart(Number(match[2]||0)):0};
  }catch{return null}
}
function courseHash(step,part){return "#step="+encodeURIComponent(step.id)+(step.kind==="chapter"?"&part="+coursePart(part):"")}
function courseReadMinutes(step){
  const c=step.chapter,blocks=c?[c.explanation,c.production,c.example,c.question,c.snippet?.notes]:step.kind==="intro"?[...step.topic.overview,...step.topic.walkthrough]:[];
  const words=blocks.filter(Boolean).join(" ").trim().split(/\s+/).filter(Boolean).length;
  return words?Math.max(1,Math.ceil(words/160)):null;
}
const COURSE_LEVELS=["foundation","senior","lead"];
function courseRoute(data){
  const guides=new Map(data.guides.map(g=>[g.id,g]));
  return data.course.modules.flatMap(module=>module.topics.flatMap(topic=>{
    const guide=guides.get(topic.id);
    if(!guide)throw Error("Unknown guide "+topic.id);
    const chapters=[...guide.chapters].sort((a,b)=>COURSE_LEVELS.indexOf(a.level)-COURSE_LEVELS.indexOf(b.level));
    const item=(kind,chapter=null)=>({id:kind+":"+(chapter?.id||topic.id),kind,module,topic,guide,chapter});
    return [item("intro"),...chapters.map(c=>item("chapter",c)),item("scenario"),item("practice")];
  }));
}
function courseReading(raw){
  try{
    const v=JSON.parse(raw||"null");
    if(v&&Array.isArray(v.seen))return {seen:[...new Set(v.seen.filter(x=>typeof x==="string"))],last:v.last&&typeof v.last.id==="string"&&typeof v.last.chapter==="string"?v.last:null};
  }catch{}
  return {seen:[],last:null};
}
function courseStart(route,reading,saved){
  const current=route.findIndex(s=>s.id===saved);
  if(current>=0)return current;
  const next=route.findIndex(s=>s.kind==="chapter"&&!reading.seen.includes(s.chapter.id));
  if(next<0)return route.length-1;
  const step=route[next],already=route.some(s=>s.topic.id===step.topic.id&&s.kind==="chapter"&&reading.seen.includes(s.chapter.id));
  return already?next:route.findIndex(s=>s.topic.id===step.topic.id&&s.kind==="intro");
}
function courseMark(reading,step){
  if(step.kind!=="chapter")return reading;
  return {seen:[...new Set([...reading.seen,step.chapter.id])],last:{id:step.guide.id,chapter:step.chapter.id}};
}
function courseStats(route,reading){
  const chapters=route.filter(s=>s.kind==="chapter"),seen=new Set(reading.seen);
  return {total:chapters.length,done:chapters.filter(s=>seen.has(s.chapter.id)).length};
}
function courseLag(inRate,outRate,minutes){
  return Math.max(0,Math.round((inRate-outRate)*60*minutes));
}
function courseBudget(requests,bad,slo){
  const allowed=requests*(100-slo)/100;
  return {allowed:Math.round(allowed*100)/100,spent:allowed>0?Math.round(bad/allowed*100):null,success:requests?100*(requests-bad)/requests:null};
}
function courseReadiness(pods){return pods.filter(p=>p).length}
function courseScenario(scenario,index){
  if(!Number.isInteger(index)||index<0||index>=scenario.choices.length)return null;
  return {correct:index===scenario.correct,feedback:scenario.feedback[index]};
}
function courseSearch(route,query){
  const terms=String(query||"").trim().toLocaleLowerCase("ru-RU").split(/\s+/).filter(Boolean);
  if(!terms.length)return [];
  return route.filter(s=>s.kind==="intro"||s.kind==="chapter").filter(s=>{
    const hay=[s.guide.topic,s.guide.id,s.chapter?.title,s.chapter?.id,s.module.title].join(" ").toLocaleLowerCase("ru-RU");
    return terms.every(term=>hay.includes(term));
  }).slice(0,12);
}

/* Practice First: original evidence-driven browser simulations; no shell, API or credentials. */
const PRACTICE_FIRST_CASES=[
  {id:"registry",topic:"k8s",tag:"KUBERNETES",title:"Релиз не выходит",signal:"3 старых реплики обслуживают запросы · новая версия зависла",brief:"После выпуска версии 2.4 Deployment не завершает rollout. Старые Pod доступны. Нужно определить причину и выбрать действие, не ухудшая доступность.",
   commands:[
    {label:"kubectl get pods",output:"NAME                  READY   STATUS             RESTARTS\norders-v23-abc        1/1     Running            0\norders-v23-def        1/1     Running            0\norders-v23-ghi        1/1     Running            0\norders-v24-jkl        0/1     ImagePullBackOff   0",evidence:true},
    {label:"kubectl describe pod orders-v24-jkl",output:"Events (excerpt):\nWarning Failed  Failed to pull image registry.example/orders:2.4:\n  unauthorized: authentication required\nNormal BackOff Back-off pulling image",evidence:true},
    {label:"kubectl top nodes",output:"NAME     CPU%   MEMORY%\nnode-a   24%    49%\nnode-b   21%    51%",evidence:false}],
   choices:["Удалить старые работающие Pod","Проверить доступ к registry и imagePullSecrets, сохранить старые реплики","Увеличить лимит CPU приложения"],
   correct:1,feedback:["Старые Pod пока поддерживают доступность. Удаление повышает риск простоя.","Событие показывает отказ авторизации при загрузке образа. Сначала проверь credentials, доступ и ссылку на образ. Затем подтверди rollout и readiness.","CPU не объясняет unauthorized при загрузке образа."],
   outcome:"План проверки: новый Pod скачивает образ → Ready → rollout завершён → доступность сохранена.",source:"https://kubernetes.io/docs/concepts/containers/images/"},
  {id:"artifact",topic:"cicd",tag:"CI/CD",title:"Не тот артефакт",signal:"Тесты зелёные · версия в среде отличается",brief:"Релиз-кандидат проверен на CI, но после deploy среда возвращает другой commit. До новых действий установи, совпадает ли развёрнутый образ с проверенным.",
   commands:[
    {label:"Показать build manifest",output:"pipeline=842\ncommit=7f42c1a\nimage=registry.example/api\nverified_digest=sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",evidence:true},
    {label:"Показать deploy manifest",output:"pipeline=842\nimage=registry.example/api:latest\nresolved_digest=sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",evidence:true},
    {label:"Показать время выполнения job",output:"build: 48s\ntest: 61s\ndeploy: 12s",evidence:false}],
   choices:["Перезапустить те же job без изменения ссылки","Отключить проверку образа","Остановить продвижение, доставлять проверенный digest и подтвердить версию"],
   correct:2,feedback:["Повтор с mutable tag может снова выбрать другой образ.","Проверка защищает контракт между сборкой и доставкой.","Верно: digest проверенного артефакта отличается от развёрнутого. Закрепи неизменяемый digest, проверь результат, при необходимости откати к известному безопасному релизу."],
   outcome:"Критерий: build/test/deploy используют один digest; после доставки фактический digest совпадает.",source:"https://docs.gitlab.com/ci/jobs/job_artifacts/"},
  {id:"db-lock",topic:"postgres",tag:"POSTGRESQL",title:"Запросы внезапно ждут",signal:"p95 вырос · CPU остаётся низким",brief:"После миграции часть запросов зависла, при этом CPU базы не перегружен. Установи, есть ли блокирующая сессия, и выбери безопасную реакцию.",
   commands:[
    {label:"Показать pg_stat_activity",output:"pid  state                 wait_event_type  wait_event\n41   idle in transaction   Client           ClientRead\n73   active                Lock             relation\n88   active                Lock             relation",evidence:true},
    {label:"Показать pg_blocking_pids",output:"pid  blockers\n73   {41}\n88   {41}",evidence:true},
    {label:"Показать загрузку CPU",output:"db-primary CPU=18% | RAM=57%",evidence:false}],
   choices:["Согласовать завершение транзакции с владельцем сессии, проверить снятие блокировок","Увеличить CPU сервера","Немедленно перезапустить primary"],
   correct:0,feedback:["Верно: обе сессии ждут PID 41. Согласуй безопасное завершение транзакции, оценив последствия rollback; затем проверь очередь и latency.","Низкий CPU и wait_event Lock указывают на другой тип проблемы.","Перезапуск primary — несоразмерное вмешательство без анализа последствий."],
   outcome:"Критерий: блокирующая транзакция завершена, ожидающие запросы продолжаются, latency возвращается к норме.",source:"https://www.postgresql.org/docs/current/monitoring-stats.html"}
];
function practiceFirstEvidence(item,seen){
  return item.commands.every((command,index)=>!command.evidence||seen.has(index));
}
function practiceFirstCheck(item,seen,choice){
  if(!practiceFirstEvidence(item,seen)||!Number.isInteger(choice)||choice<0||choice>=item.choices.length)return null;
  return {correct:choice===item.correct,feedback:item.feedback[choice]};
}


/* Virtual lab: no real shell, no eval, no network. Supported exact command grammar only. */
const TERMINAL_MARK="academy-site-terminal-permissions-v1";
const TERMINAL_ATTEMPT="academy-site-terminal-attempt-v1";
const TERMINAL_HINTS=[
  "Сопоставь статус службы, её пользователя и ошибки в журнале.",
  "Проверь владельца, группу и режим файла. Какие права нужны группе, чтобы читать конфигурацию?",
  "После исправления прав перезапусти службу, затем выполни HTTP-проверку."
];
function terminalRestore(raw){
  const fresh={state:terminalInitial(),checked:false,hint:0};
  try{
    const saved=JSON.parse(raw);
    if(!saved||!["600","640","644","660","777","000"].includes(saved.mode)
      ||typeof saved.active!=="boolean"||typeof saved.probed!=="boolean"
      ||(saved.probed&&!saved.active))return fresh;
    return {state:{mode:saved.mode,active:saved.active,probed:saved.probed},
      checked:saved.checked===true,
      hint:Number.isInteger(saved.hint)?Math.min(TERMINAL_HINTS.length,Math.max(0,saved.hint)):0};
  }catch{return fresh}
}
function terminalInitial(){return {mode:"600",active:false,probed:false}}
function terminalPassed(state){return state.mode==="640"&&state.active===true&&state.probed===true}
function terminalExecute(state,raw){
  const next={...state},command=String(raw).trim().replace(/\s+/g," ");
  let output;
  if(command==="help")output="Поддерживаемые команды:\n  ls -l /etc/academy-demo/app.conf\n  systemctl status academy-demo\n  journalctl -u academy-demo\n  chmod MODE /etc/academy-demo/app.conf\n  systemctl restart academy-demo\n  curl http://localhost:8080/health\n  help";
  else if(command==="ls -l /etc/academy-demo/app.conf"){
    const modes={"600":"-rw-------","640":"-rw-r-----","644":"-rw-r--r--","660":"-rw-rw----","777":"-rwxrwxrwx","000":"----------"};
    output=modes[next.mode]+" 1 root demo 128 /etc/academy-demo/app.conf";
  }else if(command==="systemctl status academy-demo")output="academy-demo.service\nUser: demo\nActive: "+(next.active?"active (running)":"failed (Result: exit-code)");
  else if(command==="journalctl -u academy-demo")output=next.active?"academy-demo: service started":"academy-demo: open /etc/academy-demo/app.conf: Permission denied";
  else if(/^chmod (?:0)?(600|640|644|660|777|000) \/etc\/academy-demo\/app\.conf$/.test(command)){
    next.mode=command.match(/^chmod (?:0)?(600|640|644|660|777|000) /)[1];next.probed=false;output="Права изменены. Требуется актуальная проверка.";
  }else if(command==="systemctl restart academy-demo"){
    next.active=["640","644","660","777"].includes(next.mode);next.probed=false;
    output=next.active?"academy-demo: started":"Job for academy-demo.service failed: Permission denied";
  }else if(command==="curl http://localhost:8080/health"){
    next.probed=next.active;output=next.active?"HTTP/1.1 200 OK\n{\"status\":\"ok\"}":"HTTP/1.1 503 Service Unavailable";
  }else output="Команда не входит в эту симуляцию. Введи help для списка.";
  return {state:next,output};
}

function courseInit(){
  const $=id=>document.getElementById(id);
  const data=JSON.parse($("dataset").textContent);
  const route=courseRoute(data);
  const E=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
  const B=(text,fn,cls)=>{const b=E("button",text,cls);b.type="button";b.addEventListener("click",fn);return b};
  const A=(text,href)=>{const a=E("a",text);a.href=href;if(href.startsWith("https://")){a.target="_blank";a.rel="noopener noreferrer"}return a};
  let reading=courseReading(null),saved=null,stored=false;
  try{reading=courseReading(localStorage.getItem(COURSE_READING));saved=localStorage.getItem(COURSE_POSITION);stored=true}catch{}
  let parts=Object.create(null),bookmarks=[];
  try{parts=courseParts(localStorage.getItem(COURSE_PARTS),route);bookmarks=courseBookmarks(localStorage.getItem(COURSE_BOOKMARKS),route)}catch{}
  const initialLink=typeof location!=="undefined"?courseLocation(route,location.hash):null;
  let current=initialLink?.index??courseStart(route,reading,saved),solved=new Set();
  let chapterPart=initialLink?.part??coursePart(parts[route[current].id]);
  let restored=terminalRestore(null),terminalComplete=false,terminalSaved=false;
  try{
    const raw=localStorage.getItem(TERMINAL_ATTEMPT);
    restored=terminalRestore(raw);
    terminalSaved=raw!==null;
    terminalComplete=localStorage.getItem(TERMINAL_MARK)==="1"||(restored.checked&&terminalPassed(restored.state));
  }catch{}
  let view="home",terminal=restored.state,terminalHistory=[],terminalHint=restored.hint,terminalChecked=restored.checked;
  function savePreferences(){
    try{localStorage.setItem(COURSE_PARTS,JSON.stringify(parts));localStorage.setItem(COURSE_BOOKMARKS,JSON.stringify(bookmarks));return true}catch{return false}
  }
  function updateAddress(replace=false){
    if(typeof location==="undefined"||typeof history==="undefined")return;
    const hash=courseHash(route[current],chapterPart);
    if(location.hash!==hash)try{history[replace?"replaceState":"pushState"](null,"",hash)}catch{}
  }
  function setPart(part){
    chapterPart=coursePart(part);parts[route[current].id]=chapterPart;
    $("course-link-field").hidden=true;persist();const saved=savePreferences();updateAddress(true);
    $("course-part-status").textContent=saved?"Позиция внутри главы сохранена":"Позиция сохранена только в текущей сессии";
  }
  const narrow=()=>typeof matchMedia==="function"&&matchMedia("(max-width: 900px)").matches;
  const motion=()=>typeof matchMedia==="function"&&!matchMedia("(prefers-reduced-motion: reduce)").matches?"smooth":"auto";
  const focusKey="academy-site-focus-v1";
  function setRail(hidden,remember=false){
    $("course-route").hidden=hidden;
    $("course-route-toggle").setAttribute("aria-expanded",String(!hidden));
    $("course-route-toggle").textContent=hidden?"Показать маршрут":"Скрыть маршрут";
    $("course-focus").setAttribute("aria-pressed",String(hidden));
    $("course-focus").textContent=hidden?"Выйти из режима чтения":"Режим чтения";
    if(remember)try{localStorage.setItem(focusKey,hidden?"1":"0")}catch{}
  }
  function persist(){
    try{localStorage.setItem(COURSE_READING,JSON.stringify(reading));localStorage.setItem(COURSE_POSITION,route[current].id);stored=true}catch{stored=false}
  }
  function showView(name,focus=false,writeHash=true){
    if(!["home","learn","practice"].includes(name))return;
    view=name;
    $("academy-home").hidden=name!=="home";$("academy-learn-hero").hidden=name!=="learn";$("academy-learn-layout").hidden=name!=="learn";
    $("terminal-lab").hidden=name!=="practice";$("practice-first").hidden=name!=="practice";
    for(const mode of ["home","learn","practice"])$("mode-"+mode).setAttribute("aria-pressed",String(name===mode));
    if(writeHash&&typeof history!=="undefined"&&typeof location!=="undefined"){
      if(name==="learn")updateAddress();else {const hash=name==="practice"?"#practice":"";if(location.hash!==hash)try{history.pushState(null,"",location.pathname+location.search+hash)}catch{}}
    }
    if(focus){const target=$(name==="home"?"home-quick":name==="learn"?"course-resume":"terminal-title");target.focus({preventScroll:true});$(name==="home"?"academy-home":name==="learn"?"academy-learn-hero":"terminal-lab").scrollIntoView({block:"start",behavior:motion()})}
  }
  function go(index,focus=true,linkedPart=null,fromHistory=false){
    if(!Number.isInteger(index)||index<0||index>=route.length)return;
    showView("learn",false,false);
    current=index;chapterPart=route[current].kind==="chapter"?(linkedPart===null?coursePart(parts[route[current].id]):coursePart(linkedPart)):0;
    $("course-search").value="";$("course-search-results").replaceChildren();$("course-part-status").textContent="";$("course-link-field").hidden=true;
    if(route[current].kind==="chapter"){parts[route[current].id]=chapterPart;savePreferences()}persist();
    if(!fromHistory)updateAddress();render();
    if(focus){
      if(narrow())setRail(true);
      $("lesson").focus({preventScroll:true});$("lesson").scrollIntoView({block:"start",behavior:motion()});
    }
  }
  function section(parent,title,text){
    const box=E("section",undefined,"course-section");
    box.append(E("h3",title));for(const p of Array.isArray(text)?text:[text])box.append(E("p",p));
    parent.append(box);return box;
  }
  function notice(parent,text){parent.append(E("p",text,"course-notice"))}
  function code(parent,text,label){
    const box=E("div",undefined,"course-code"),bar=E("div",undefined,"course-codebar"),pre=E("pre",text);
    const copy=B("Копировать",async()=>{
      try{await navigator.clipboard.writeText(text);copy.textContent="Скопировано"}
      catch{copy.textContent="Выдели и скопируй";const range=document.createRange();range.selectNodeContents(pre);const sel=getSelection();sel.removeAllRanges();sel.addRange(range)}
    });
    bar.append(E("span",label),copy);box.append(bar,pre);parent.append(box);
  }
  function slider(parent,label,min,max,step,value,change){
    const wrap=E("label",undefined,"course-slider"),top=E("span",label),out=E("strong",value),input=E("input");input.type="range";input.min=min;input.max=max;input.step=step;input.value=value;
    wrap.append(top,out,input);parent.append(wrap);
    input.addEventListener("input",()=>{out.textContent=input.value;change(Number(input.value))});return input;
  }
  function metric(label,value){
    const card=E("div",undefined,"course-model-metric"),out=E("strong",value);
    card.append(E("small",label),out);return {card,out};
  }
  function model(parent,topic){
    const box=E("section",undefined,"course-model");
    box.append(E("span","ПОПРОБУЙ САМ · УПРОЩЁННАЯ МОДЕЛЬ","course-eyebrow"));
    if(topic.id==="k8s"){
      box.append(E("h3","Readiness: куда Service отправит трафик?"),E("p","Нажми на Pod, чтобы изменить его readiness. Все три Pod Running; модель показывает только доступность для обычного трафика."));
      const pods=[true,true,true],grid=E("div",undefined,"course-model-grid"),result=E("p",undefined,"course-model-result");result.setAttribute("role","status");
      const buttons=pods.map((_,i)=>B("",()=>{pods[i]=!pods[i];draw()}));
      function draw(){
        buttons.forEach((b,i)=>{b.textContent="Pod "+(i+1)+" · "+(pods[i]?"Ready":"Not Ready");b.setAttribute("aria-pressed",String(pods[i]))});
        result.textContent="Готовых конечных точек: "+courseReadiness(pods)+"/3. "+(courseReadiness(pods)===0?"Нет готовых backend для обычного трафика.":"Service может направлять обычный трафик в готовые Pod.");
      }
      const flow=E("div",undefined,"course-flowline");
      for(const [i,label] of ["Client","Service","EndpointSlice"].entries()){
        if(i)flow.append(E("b","→"));flow.append(E("span",label));
      }
      grid.append(...buttons);box.append(flow,grid,result);draw();
    }else if(topic.id==="kafka"){
      box.append(E("h3","Почему растёт consumer lag?"),E("p","Начальный lag = 0. Постоянные скорости, одна условная очередь, без rebalance и retries. Меняй скорость producer и consumer."));
      let incoming=800,outgoing=620,minutes=5;
      const result=E("p",undefined,"course-model-result"),meter=E("div",undefined,"course-meter"),fill=E("div");meter.append(fill);
      const metrics=E("div",undefined,"course-model-metrics"),inputRate=metric("Вход · msg/s",incoming),outputRate=metric("Обработка · msg/s",outgoing),backlog=metric("Lag · сообщений",0);
      metrics.append(inputRate.card,outputRate.card,backlog.card);box.append(metrics);
      const draw=()=>{const lag=courseLag(incoming,outgoing,minutes);inputRate.out.textContent=incoming;outputRate.out.textContent=outgoing;backlog.out.textContent=lag.toLocaleString("ru-RU");backlog.card.setAttribute("data-state",lag?"warning":"normal");result.textContent="Накопленный lag: "+lag.toLocaleString("ru-RU")+" сообщений за "+minutes+" мин. "+(incoming>outgoing?"Вход быстрее обработки.":"Очередь не растёт при нулевом начальном lag.");fill.style.width=Math.min(100,lag/(1500*60*minutes)*100)+"%"};
      meter.setAttribute("aria-hidden","true");
      slider(box,"Producer · сообщений/с",0,1500,10,incoming,v=>{incoming=v;draw()});
      slider(box,"Consumer · сообщений/с",0,1500,10,outgoing,v=>{outgoing=v;draw()});
      slider(box,"Интервал · минуты",1,15,1,minutes,v=>{minutes=v;draw()});
      box.append(E("small","Шкала: доля от максимального lag при 1500 msg/s и нулевой обработке."),meter,result);draw();
    }else if(topic.id==="sre"){
      box.append(E("h3","Как расходуется error budget"),E("p","100 000 запросов в одном окне; SLO 99,9%. Сдвинь число плохих событий."));
      const result=E("p",undefined,"course-model-result"),meter=E("div",undefined,"course-meter"),fill=E("div");meter.append(fill);
      const metrics=E("div",undefined,"course-model-metrics"),limit=metric("Бюджет ошибок",100),spent=metric("Потрачено","75%"),sli=metric("Фактический SLI","99.925%");
      metrics.append(limit.card,spent.card,sli.card);box.append(metrics);
      const draw=bad=>{const s=courseBudget(100000,bad,99.9);limit.out.textContent=s.allowed;spent.out.textContent=s.spent+"%";sli.out.textContent=s.success.toFixed(3)+"%";spent.card.setAttribute("data-state",s.spent>100?"warning":"normal");result.textContent="Допустимо: "+s.allowed+" плохих. Израсходовано "+s.spent+"%. SLI "+s.success.toFixed(3)+"%. "+(s.spent>100?"SLO нарушен в этом окне.":"Бюджет не превышен.");fill.style.width=Math.min(100,s.spent)+"%"};
      meter.setAttribute("aria-hidden","true");
      slider(box,"Плохие события",0,300,1,75,draw);box.append(meter,result);draw(75);
    }else if(topic.id==="terraform"){
      box.append(E("h3","Configuration → plan → apply"),E("p","Учебная модель: управляемый объект имеет условный параметр capacity, обновляемый без replacement. Это не настоящий Terraform provider."));
      let actual=2,desired=2,planned=null;
      const state=E("p",undefined,"course-model-result"),plan=B("Рассчитать plan",()=>{planned=desired;draw()}),apply=B("Применить сохранённый plan",()=>{if(planned!==null){actual=planned;planned=null;draw()}});
      const metrics=E("div",undefined,"course-model-metrics"),config=metric("Configuration",desired),planMetric=metric("Plan","—"),resource=metric("Реальный ресурс",actual);
      metrics.append(config.card,planMetric.card,resource.card);box.append(metrics);
      state.setAttribute("role","status");
      const draw=()=>{config.out.textContent=desired;resource.out.textContent=actual;planMetric.out.textContent=planned===null?"—":planned===actual?"Без изменений":actual+" → "+planned;state.textContent="Факт: "+actual+" · Желаемое: "+desired+" · "+(planned===null?"Plan ещё не рассчитан.":planned===actual?"Plan: no changes.":"Plan: update "+actual+" → "+planned);apply.disabled=planned===null};
      slider(box,"Желаемая capacity",1,8,1,desired,v=>{desired=v;planned=null;draw()});box.append(plan,apply,state);draw();
    }else return;
    parent.append(box);
  }
  function renderIntro(root,s){
    root.append(E("span","01 / ПОНИМАНИЕ","course-eyebrow"),E("h2",s.guide.topic+": с чего начать"));
    const resultCard=E("section",undefined,"course-outcome-card");
    resultCard.append(E("span","РЕЗУЛЬТАТ ЭТОЙ НЕДЕЛИ","course-eyebrow"),E("p",s.module.goal));
    const challenge=B("Сразу проверить себя →",()=>go(route.findIndex(x=>x.id==="scenario:"+s.topic.id)));
    resultCard.append(challenge);root.append(resultCard);
    section(root,"Сначала пойми картину целиком",s.topic.overview);
    const walk=E("section",undefined,"course-walkthrough");
    walk.append(E("h3","Разберём на конкретном примере — по шагам"));
    s.topic.walkthrough.forEach((text,index)=>{const part=E("section",undefined,"course-walk-step");part.append(E("span","ШАГ "+(index+1),"course-eyebrow"),E("p",text));walk.append(part)});
    root.append(walk);
    model(root,s.topic);
    section(root,"Как будем изучать",["Сначала базовые главы, затем Senior и Lead. Открывай примеры и диагностические команды; не выполняй их автоматически. После чтения тебя ждёт ситуационная проверка и конкретный следующий шаг практики."]);
  }
  function renderChapter(root,s){
    const c=s.chapter,level={foundation:"Основы",senior:"Senior",lead:"Lead"}[c.level]||c.level;
    root.append(E("span","02 / ТЕОРИЯ · "+level,"course-eyebrow"),E("h2",c.title),E("p","Один механизм, один production-пример, один вопрос для самостоятельной защиты.","course-lesson-meta"));
    const tabs=E("div",undefined,"course-tabs"),body=E("div",undefined,"course-chapter-body");
    const names=["Механизм","Production и пример","Команды и самопроверка"];
    function draw(){
      tabs.replaceChildren(...names.map((name,i)=>{const b=B((i+1)+" · "+name,()=>{setPart(i);draw()});b.setAttribute("aria-pressed",String(i===chapterPart));return b}));
      body.replaceChildren();
      if(chapterPart===0){section(body,"Как это работает",c.explanation);}
      if(chapterPart===1){section(body,"Что происходит в production",c.production);section(body,"Разбери пример",c.example);if(c.snippet){code(body,c.snippet.code,c.snippet.language.toUpperCase());section(body,"Что делает конфигурация",c.snippet.notes)}}
      if(chapterPart===2){notice(body,"Команды — диагностический пример, не скрипт для запуска целиком. Проверь локальный стенд, версии, права и контекст.");code(body,c.commands,"ДИАГНОСТИКА");section(body,"Объясни без подсказки",c.question);body.append(A("Официальная документация ↗",c.source));}
      const controls=E("div",undefined,"course-actions");
      if(chapterPart>0)controls.append(B("← Предыдущая часть",()=>{setPart(chapterPart-1);draw()}));
      if(chapterPart<2)controls.append(B("Следующая часть →",()=>{setPart(chapterPart+1);draw()},"primary"));
      else controls.append(B(reading.seen.includes(c.id)?"Глава уже отмечена · Далее →":"Отметить ознакомление и продолжить →",()=>{reading=courseMark(reading,s);go(current+1)},"primary"));
      body.append(controls);
    }
    root.append(tabs,body);draw();
  }
  function renderScenario(root,s){
    const q=s.topic.scenario;
    root.append(E("span","03 / САМОПРОВЕРКА","course-eyebrow"),E("h2","Прими инженерное решение"));
    section(root,"Ситуация",q.prompt);
    const options=E("div",undefined,"course-options"),status=E("div",undefined,"course-feedback");status.setAttribute("role","status");
    const buttons=q.choices.map((choice,i)=>B(choice,()=>{const result=courseScenario(q,i);buttons.forEach((b,j)=>{b.setAttribute("aria-pressed",String(i===j));b.setAttribute("data-result",i===j?(result.correct?"correct":"incorrect"):"")});status.setAttribute("data-result",result.correct?"correct":"incorrect");status.replaceChildren(E("strong",result.correct?"Обоснованный выбор":"Попробуй ещё раз"),E("p",result.feedback));if(result.correct)solved.add(s.id);else solved.delete(s.id);next.disabled=!solved.has(s.id)}));
    const next=B("К практике →",()=>go(current+1),"primary");next.disabled=!solved.has(s.id);
    options.append(...buttons);root.append(options,status,next);
    notice(root,"Это учебный кейс с разбором, не независимый экзамен. Можно вернуться к теории или пропустить проверку через общую навигацию.");
  }
  function renderPractice(root,s){
    root.append(E("span","04 / ПРАКТИКА И EVIDENCE","course-eyebrow"),E("h2","Что делать руками"));
    section(root,"Задача",s.topic.practice.task);
    section(root,"Как проверить результат",s.topic.practice.evidence);
    if(s.topic.id==="linux"){
      const active=E("section",undefined,"course-runbook");
      active.append(E("h3","Основная лаборатория: проверь STATE"),E("p","Если в каноническом STATE назначена LAB-001, начни с её исходной спецификации, а не с общего сетевого sandbox. Реализация остаётся самостоятельной."),A("Проверить актуальную задачу ↗","https://github.com/dneprov808-sudo/devops-lead-lab/blob/academy/orchestration-v1/orchestration/STATE.yaml"),E("p","Спецификация, требования и оригинальные тесты:"),A("LAB-001 · README ↗","https://github.com/dneprov808-sudo/devops-lead-lab/blob/training/lead-cohort-01/labs/01-http-probe/README.md"));
      const main=data.runbooks.find(r=>r.id==="deploy-main-lab");
      if(main){const d=E("details");d.append(E("summary","Порядок запуска LAB-001"),E("p",main.intro));for(const step of main.steps){d.append(E("h4",step.title));code(d,step.code,"КОМАНДЫ · WSL")}section(d,"Критерий результата",main.result);active.append(d)}
      root.append(active);
    }
    const rb=data.runbooks.find(r=>r.id===s.topic.practice.runbook);
    if(rb){
      const panel=E("section",undefined,"course-runbook");panel.append(E("h3",rb.title),E("p",rb.intro));
      notice(panel,"Выполняй только нужные этапы в указанной локальной среде. Проверь STATE и prerequisites. Никаких автоматических команд или отметок об успехе.");
      for(const [i,step] of rb.steps.entries()){const d=E("details");d.open=false;d.append(E("summary",(i+1)+" · "+step.title));code(d,step.code,"КОМАНДЫ · WSL");panel.append(d)}
      section(panel,"Критерий результата и остановка",rb.result);root.append(panel);
    }else notice(root,"Отдельная среда для темы не назначена. Не разворачивай случайный стенд.");
    const profile=data.manifest.find(m=>m.id===s.topic.id),labs=data.labs.filter(l=>profile?.profiles.includes(l.profile));
    for(const l of labs){
      const d=E("details");d.append(E("summary",l.id+" · "+l.title),E("p",l.level+" · "+l.minutes+" мин"));
      const list=E("ol");for(const task of l.tasks)list.append(E("li",task));d.append(E("h3","Условия задачи"),list);
      const evidence=E("ul");for(const item of l.evidence)evidence.append(E("li",item));d.append(E("h3","Доказательства"),evidence);root.append(d);
    }
    const a=E("div",undefined,"course-actions");a.append(A("Открыть полную библиотеку и стенды →","library.html"),A("Тренировать ответы на собеседование →","interview.html"));root.append(a);
    notice(root,"Не отмечай лабораторию выполненной без запуска исходных тестов и проверки evidence. Следующая тема — учебный маршрут, не изменение активной задачи.");
  }
  function renderBookmarks(){
    const list=$("course-bookmarks-list");list.replaceChildren();
    $("course-bookmarks-count").textContent=String(bookmarks.length);
    if(!bookmarks.length){list.append(E("p","Сохраняй главы и возвращайся к ним здесь.","muted"));return}
    for(const id of bookmarks){const index=route.findIndex(s=>s.id===id);if(index<0)continue;
      const step=route[index],row=E("div",undefined,"course-bookmark-row");
      row.append(B(step.guide.topic+" · "+(step.chapter?.title||({intro:"Введение",scenario:"Самопроверка",practice:"Практика"}[step.kind])),()=>go(index)));
      const remove=B("×",()=>{bookmarks=bookmarks.filter(x=>x!==id);const ok=savePreferences();$("course-part-status").textContent=ok?"Закладка удалена":"Изменение только в текущей сессии";render()});
      remove.setAttribute("aria-label","Удалить закладку "+(step.chapter?.title||step.guide.topic));row.append(remove);list.append(row);
    }
  }
  function render(){
    const s=route[current],stats=courseStats(route,reading),percent=stats.total?Math.round(stats.done/stats.total*100):0;
    $("course-count").textContent=stats.done+" / "+stats.total;
    $("home-course-count").textContent=data.course.modules.length+" недель · "+stats.total+" глав";
    $("home-topic-total").textContent=String(data.guides.length);
    $("home-chapter-total").textContent=String(stats.total);
    $("home-scenario-total").textContent=String(route.filter(x=>x.kind==="scenario").length);
    $("home-progress-fill").style.width=percent+"%";$("home-progress-meter").setAttribute("aria-valuenow",String(percent));
    renderHomeTopics();
    $("home-progress").textContent=stats.done+" из "+stats.total+" глав отмечено";
    terminalHome();
    $("home-resume").textContent=stats.done?"Продолжить с последнего шага →":"Начать учебный маршрут →";
    const weekStats=courseStats(route.filter(x=>x.module.id===s.module.id),reading);
    $("course-week-progress").textContent="Неделя "+s.module.week+": "+weekStats.done+" из "+weekStats.total+" глав";
    $("course-bookmark").setAttribute("aria-pressed",String(bookmarks.includes(s.id)));
    $("course-bookmark").textContent=bookmarks.includes(s.id)?"Убрать из закладок":"В закладки";
    const minutes=courseReadMinutes(s);
    $("course-reading-time").textContent=minutes?"≈ "+minutes+" мин чтения · без практики":"Самостоятельное выполнение";
    renderBookmarks();
    $("course-percent").textContent=percent+"%";
    $("course-meter").style.width=percent+"%";$("course-meter").parentNode.setAttribute("aria-valuenow",String(percent));
    $("course-storage").textContent=stored?"Отметки в этом браузере · не подтверждение квалификации":"Хранилище недоступно · текущая сессия";
    $("course-resume").textContent=stats.done?"Продолжить обучение →":"Открыть первый урок →";
    const weeks=$("course-weeks");weeks.replaceChildren();
    for(const m of data.course.modules){
      const steps=route.filter(x=>x.module.id===m.id),stat=courseStats(steps,reading),open=m.id===s.module.id,d=E("details",undefined,"course-week");d.open=open;
      const summary=E("summary"),weekTitle=E("span",undefined,"course-week-title"),weekMeter=E("span",undefined,"course-week-meter"),weekFill=E("span");
      weekFill.style.width=(stat.total?stat.done/stat.total*100:0)+"%";weekMeter.append(weekFill);weekMeter.setAttribute("aria-hidden","true");
      weekTitle.append(E("span",m.title),E("small",stat.done+" / "+stat.total+" глав"),weekMeter);
      summary.append(E("span",String(m.week).padStart(2,"0"),"course-week-number"),weekTitle);summary.setAttribute("aria-label","Неделя "+m.week+" · "+m.title+", "+stat.done+" из "+stat.total+" глав");d.append(summary);
      for(const t of m.topics){
        const r=route.filter(x=>x.topic.id===t.id),active=t.id===s.topic.id,b=B(r[0].guide.topic,()=>go(route.indexOf(r[0])));
        b.setAttribute("aria-current",String(active));d.append(b);
        if(active){const list=E("div",undefined,"course-step-list");
          for(const x of r){const label=x.kind==="intro"?"Введение":x.kind==="scenario"?"Самопроверка":x.kind==="practice"?"Практика":(reading.seen.includes(x.chapter.id)?"✓ ":"")+x.chapter.title;const step=B(label,()=>go(route.indexOf(x)));step.setAttribute("aria-current",String(s.id===x.id));list.append(step)}d.append(list)}
      }weeks.append(d);
    }
    const topicSteps=route.filter(x=>x.topic.id===s.topic.id);
    const kindLabels={intro:"Введение",chapter:"Теория",scenario:"Самопроверка",practice:"Практика"};
    $("course-current-title").textContent="Сейчас: неделя "+s.module.week+" · "+s.guide.topic+" · "+(s.chapter?.title||kindLabels[s.kind]);
    const context=$("course-context");
    const stages=E("div",undefined,"course-stagebar");
    stages.setAttribute("aria-label","Этапы текущей темы");
    for(const kind of ["intro","chapter","scenario","practice"]){
      const first=topicSteps.find(x=>x.kind===kind);
      const stage=B(kindLabels[kind],()=>go(route.indexOf(first)));
      if(s.kind===kind)stage.setAttribute("aria-current","step");
      stages.append(stage);
    }
    context.replaceChildren(E("div","НЕДЕЛЯ "+s.module.week+" / "+data.course.modules.length+" · "+s.guide.topic,"course-eyebrow"),E("p","Шаг "+(current+1)+" из "+route.length+" · "+s.module.title,"muted"),stages);
    const root=$("course-content");root.replaceChildren();
    ({intro:renderIntro,chapter:renderChapter,scenario:renderScenario,practice:renderPractice})[s.kind](root,s);
    const following=route[current+1];
    if(following)root.append(E("p","Далее: "+following.guide.topic+" · "+(following.chapter?.title||kindLabels[following.kind]),"course-next-preview"));
    const nav=$("course-nav"),prev=B("← Предыдущий шаг",()=>go(current-1)),next=B(current===route.length-1?"Маршрут завершён":"Следующий шаг →",()=>go(current+1));
    prev.disabled=current===0;next.disabled=current===route.length-1;nav.replaceChildren(prev,E("span","Можно пропустить; отметка не ставится автоматически.","muted"),next);
  }

  // The challenge stays independent of chapter markers, exams and canonical LAB-001.
  let missionIndex=0;
  const missionState=PRACTICE_FIRST_CASES.map(()=>({seen:new Set(),output:[],solved:false,feedback:null,choice:null}));
  function renderMission(){
    const item=PRACTICE_FIRST_CASES[missionIndex],state=missionState[missionIndex];
    const count=missionState.filter(x=>x.solved).length;
    $("practice-score").textContent=count+" / "+missionState.length+" разобрано · эта вкладка";
    const tabs=$("practice-cases");tabs.replaceChildren();
    PRACTICE_FIRST_CASES.forEach((c,i)=>{
      const label=E("span",c.tag,"practice-case-tag"),title=E("strong",c.title);
      const button=B("",()=>{missionIndex=i;renderMission();$("practice-case-"+c.id)?.focus()},"practice-case");
      button.id="practice-case-"+c.id;button.setAttribute("aria-pressed",String(i===missionIndex));
      button.append(label,title,E("small",missionState[i].solved?"Разобран":c.signal));
      tabs.append(button);
    });
    const details=E("div",undefined,"practice-workspace-grid"),left=E("div",undefined,"practice-brief"),right=E("div",undefined,"practice-terminal");
    left.append(E("span","01 / СИТУАЦИЯ","course-eyebrow"),E("h3",item.title),E("p",item.brief));
    const actions=E("div",undefined,"practice-commands");
    item.commands.forEach((cmd,i)=>{
      const run=B(cmd.label,()=>{if(!state.seen.has(i)){state.seen.add(i);state.output.push("$ "+cmd.label+"\n"+cmd.output)}renderMission();$("practice-command-"+i)?.focus()},"practice-command");
      run.id="practice-command-"+i;run.setAttribute("aria-pressed",String(state.seen.has(i)));actions.append(run);
    });
    const evidenceCount=item.commands.filter((cmd,i)=>cmd.evidence&&state.seen.has(i)).length;
    left.append(E("h4","Собери доказательства"),E("p","Ключевые свидетельства: "+evidenceCount+" / 2","practice-evidence-count"),actions);
    const ready=practiceFirstEvidence(item,state.seen);
    const top=E("div",undefined,"practice-terminal-bar");top.append(E("span","●  ●  ●"),E("span","sandbox / read-only"));
    const output=E("pre",state.output.length?state.output.join("\n\n"):"$ # Выбери диагностическую команду слева.\n# Здесь появится синтетический вывод.");
    output.setAttribute("role","log");output.setAttribute("aria-live","polite");right.append(top,output);
    details.append(left,right);
    const decision=E("div",undefined,"practice-decision");
    decision.append(E("span","02 / РЕШЕНИЕ","course-eyebrow"),E("h3","Какое действие обосновано?"),E("p",ready?"Данных достаточно. Выбери решение.":"Сначала собери два ключевых доказательства; дополнительные команды могут дать контекст.","muted"));
    const options=E("div",undefined,"practice-choices");
    item.choices.forEach((choice,i)=>{
      const button=B(choice,()=>{const result=practiceFirstCheck(item,state.seen,i);if(!result)return;state.feedback=result;state.choice=i;state.solved=state.solved||result.correct;renderMission();if(state.solved)$("practice-feedback")?.focus();else $("practice-choice-"+i)?.focus()},"practice-choice");
      button.id="practice-choice-"+i;button.disabled=!ready||state.solved;
      button.setAttribute("aria-pressed",String(state.choice===i));if(state.choice===i)button.setAttribute("data-result",state.feedback.correct?"correct":"incorrect");options.append(button);
    });
    decision.append(options);
    if(state.feedback){
      const feedback=E("div",undefined,"practice-result");feedback.id="practice-feedback";feedback.tabIndex=-1;feedback.setAttribute("role","status");feedback.setAttribute("data-result",state.feedback.correct?"correct":"incorrect");
      feedback.append(E("strong",state.feedback.correct?"Инженерное решение обосновано":"Пока не сходится с доказательствами"),E("p",state.feedback.feedback));
      if(state.solved){feedback.append(E("p",item.outcome),A("Официальная документация ↗",item.source));const related=route.findIndex(x=>x.id==="intro:"+item.topic);if(related>=0)feedback.append(B("Углубить тему →",()=>go(related),"primary"))}
      decision.append(feedback);
    }
    const reset=B("Начать этот кейс заново",()=>{missionState[missionIndex]={seen:new Set(),output:[],solved:false,feedback:null,choice:null};renderMission();$("practice-case-"+item.id)?.focus()},"practice-reset");
    decision.append(reset);
    $("practice-workspace").replaceChildren(details,decision);
  }
  renderMission();
  function terminalHome(){
    $("home-terminal-progress").textContent=terminalComplete?"Виртуальная задача Linux пройдена":"Виртуальная задача Linux ещё не пройдена";
  }
  function saveTerminal(){
    try{
      // Store simulation state only, not commands or terminal output.
      localStorage.setItem(TERMINAL_ATTEMPT,JSON.stringify({...terminal,checked:terminalChecked,hint:terminalHint}));
      terminalSaved=true;
    }catch{terminalSaved=false}
  }
  function terminalDraw(){
    $("terminal-output").textContent=terminalHistory.length?terminalHistory.join("\n\n"):"$ # Введи help, чтобы увидеть доступные команды.";
    $("terminal-hint-text").textContent=terminalHint?TERMINAL_HINTS[terminalHint-1]:"";
    $("terminal-state").textContent=terminal.active?"Сервис запущен":"Сервис недоступен";
    $("terminal-state").setAttribute("data-state",terminal.active?"up":"down");
    const criteria=[["permission",terminal.mode==="640","Права доступа"],["service",terminal.active,"Служба запущена"],["probe",terminal.probed&&terminal.active,"HTTP-проверка"]];
    $("terminal-criteria-count").textContent="КРИТЕРИИ · "+criteria.filter(x=>x[1]).length+" / 3";
    for(const [key,ok,label] of criteria){const el=$("terminal-criteria-"+key);el.setAttribute("data-met",String(ok));el.textContent=(ok?"✓ ":"○ ")+label+(ok?" — выполнено":" — ожидается")}
    const passed=terminalChecked&&terminalPassed(terminal);
    const missing=criteria.filter(x=>!x[1]).map(x=>x[2].toLocaleLowerCase("ru-RU"));
    const feedback=$("terminal-result");
    const message=!terminalChecked?"":passed
      ?"Зачтено: выполнены все три условия. "+(terminalSaved?"Результат сохранён в браузере.":"Результат только в этой вкладке.")
      :"Пока не зачтено. Не выполнено: "+missing.join(", ")+".";
    if(feedback.textContent!==message)feedback.textContent=message;
    $("terminal-theory").hidden=!passed;
    const log=$("terminal-output");if(typeof log.scrollHeight==="number")log.scrollTop=log.scrollHeight;
    terminalHome();
  }
  function runTerminal(){
    const input=$("terminal-input"),raw=String(input.value||"").trim();if(!raw){input.focus();return}
    const result=terminalExecute(terminal,raw),next=result.state;
    const changed=next.mode!==terminal.mode||next.active!==terminal.active||next.probed!==terminal.probed;
    terminal=next;
    if(changed)terminalChecked=false;
    terminalHistory.push("$ "+raw+"\n"+result.output);terminalHistory=terminalHistory.slice(-18);
    input.value="";if(changed)saveTerminal();terminalDraw();input.focus();
  }
  $("terminal-run").addEventListener("click",runTerminal);
  $("terminal-input").addEventListener("keydown",event=>{if(event.key==="Enter"&&!event.isComposing){event.preventDefault();runTerminal()}});
  $("terminal-hint").addEventListener("click",()=>{
    terminalHint=Math.min(terminalHint+1,TERMINAL_HINTS.length);saveTerminal();terminalDraw();
  });
  $("terminal-reset").addEventListener("click",()=>{
    terminal=terminalInitial();terminalHistory=[];terminalHint=0;terminalChecked=false;terminalComplete=false;
    $("terminal-input").value="";saveTerminal();
    try{localStorage.removeItem(TERMINAL_MARK)}catch{}
    terminalDraw();$("terminal-title").focus();
  });
  $("terminal-check").addEventListener("click",()=>{
    terminalChecked=true;saveTerminal();
    if(terminalPassed(terminal)){
      terminalComplete=true;
      try{localStorage.setItem(TERMINAL_MARK,"1")}catch{}
    }
    terminalDraw();
  });
  $("terminal-theory").addEventListener("click",()=>go(route.findIndex(s=>s.id==="intro:linux")));
  terminalDraw();
  for(const name of ["home","learn","practice"])$("mode-"+name).addEventListener("click",()=>showView(name,true));
  for(const id of ["home-quick","home-terminal","home-practice-repeat"])$(id).addEventListener("click",()=>showView("practice",true));
  for(const id of ["home-resume","home-learning"])$(id).addEventListener("click",()=>go(current,true,chapterPart));
  for(const id of ["home-cases","practice-start"])$(id).addEventListener("click",()=>{showView("practice");$("practice-first").scrollIntoView({block:"start",behavior:motion()});$("practice-command-0")?.focus({preventScroll:true})});
  const topicList=$("home-topics"),groupControl=$("home-topic-group"),topicSearch=$("home-topic-search");
  const groups=["Системы и сети","Платформа и доставка","Данные и очереди","Наблюдаемость и SRE","Архитектура и управление"];
  const groupTones=["cyan","violet","amber","green","rose"];
  for(const group of [...new Set(data.manifest.map(x=>x.group))]){
    const option=E("option",group);option.value=group;groupControl.append(option);
  }
  function renderHomeTopics(){
    const query=String(topicSearch.value||"").trim().toLocaleLowerCase("ru-RU"),group=groupControl.value||"";
    topicList.replaceChildren();
    let count=0;
    for(const m of data.course.modules)for(const t of m.topics){
      const step=route.find(x=>x.id==="intro:"+t.id),entry=data.manifest.find(x=>x.id===t.id);
      if(!entry)continue;
      if(group&&entry.group!==group)continue;
      if(query&&![entry.title,entry.aliases,entry.id,step.guide.topic].join(" ").toLocaleLowerCase("ru-RU").includes(query))continue;
      count++;
      const stat=courseStats(route.filter(x=>x.topic.id===t.id),reading);
      const button=B("",()=>go(route.indexOf(step)),"home-topic");
      button.setAttribute("data-tone",groupTones[groups.indexOf(entry.group)]||"violet");
      const mark=E("span",entry.mark,"topic-mark");mark.setAttribute("aria-hidden","true");
      const title=E("strong",step.guide.topic),desc=E("small",entry.group+" · "+stat.total+" глав");
      const text=E("span",undefined,"topic-text");text.append(title,desc);
      const meter=E("span",undefined,"topic-meter"),fill=E("span");fill.style.width=(stat.total?stat.done/stat.total*100:0)+"%";meter.append(fill);meter.setAttribute("aria-hidden","true");
      const progress=E("span",stat.done+" / "+stat.total+" отмечено","topic-progress");
      button.append(mark,text,progress,meter);topicList.append(button);
    }
    $("home-topic-results").textContent=count?"Найдено: "+count:"Нет совпадений. Измени поиск или направление.";
  }
  topicSearch.addEventListener("input",renderHomeTopics);groupControl.addEventListener("change",renderHomeTopics);

  $("course-search").addEventListener("input",()=>{
    const query=$("course-search").value,results=$("course-search-results");
    results.replaceChildren();
    if(!query.trim())return;
    const found=courseSearch(route,query);
    if(!found.length){results.append(E("p","Совпадений нет. Попробуй другое название."));return}
    for(const step of found){
      const label=step.chapter?step.guide.topic+" · "+step.chapter.title:step.guide.topic+" · Введение";
      results.append(B(label,()=>go(route.indexOf(step))));
    }
  });
  $("course-resume").addEventListener("click",()=>go(current,true,chapterPart));
  $("course-bookmark").addEventListener("click",()=>{
    const id=route[current].id,exists=bookmarks.includes(id);
    bookmarks=exists?bookmarks.filter(x=>x!==id):[...bookmarks,id];
    const ok=savePreferences();
    $("course-part-status").textContent=ok?(exists?"Закладка удалена":"Закладка сохранена"):"Изменение только в текущей сессии";
    renderBookmarks();
    $("course-bookmark").setAttribute("aria-pressed",String(!exists));
    $("course-bookmark").textContent=exists?"В закладки":"Убрать из закладок";
  });
  $("course-link").addEventListener("click",async()=>{
    if(typeof location==="undefined")return;
    const url=new URL(location.href);url.hash=courseHash(route[current],chapterPart);
    try{await navigator.clipboard.writeText(url.href);$("course-part-status").textContent="Ссылка скопирована"}
    catch{const field=$("course-link-field");field.hidden=false;field.value=url.href;field.focus();field.select();$("course-part-status").textContent="Скопируй выделенную ссылку вручную"}
  });
  if(typeof window!=="undefined")window.addEventListener("hashchange",()=>{
    const target=courseLocation(route,location.hash);if(target){if(view!=="learn"||target.index!==current||target.part!==chapterPart)go(target.index,true,target.part,true)}else showView(location.hash==="#practice"?"practice":"home",false,false);
  });
  const toggle=$("course-route-toggle"),rail=$("course-route");
  const toggleRail=()=>setRail(!rail.hidden,true);
  toggle.addEventListener("click",toggleRail);$("course-focus").addEventListener("click",toggleRail);
  let initialHidden=narrow();try{const pref=localStorage.getItem(focusKey);if(pref!==null&&!narrow())initialHidden=pref==="1"}catch{}
  setRail(initialHidden);
  document.addEventListener?.("keydown",event=>{
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="k"&&!event.altKey){
      event.preventDefault();showView("learn");setRail(false);$("course-search").focus();
    }
  });
  $("course-search").addEventListener("keydown",event=>{
    if(event.key==="Escape"){$("course-search").value="";$("course-search-results").replaceChildren();event.preventDefault()}
    if(event.key==="Enter"){const result=courseSearch(route,$("course-search").value)[0];if(result){event.preventDefault();go(route.indexOf(result))}}
  });
  if(initialLink){if(route[current].kind==="chapter"){parts[route[current].id]=chapterPart;savePreferences()}persist()}
  showView(initialLink?"learn":typeof location!=="undefined"&&location.hash==="#practice"?"practice":"home",false,false);render();
}
if(typeof document!=="undefined")courseInit();
