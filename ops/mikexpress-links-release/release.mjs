import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const repo = "Skyeagle123/Classyline";
const root = "/accounts/4bfa1a9c849c3da50520f7a4bcccccab/pages/projects/classyline2";
const live = {id:"e08e1041-f8aa-4a2f-a8d2-fc21abe3e9a9", sha:"6e9accb0db321e5ee5e687dc7f36b5d4bb9333fa"};
const target = "25d5c0d3-f248-4d69-b5a3-feacfcb66dec";
const writeStates = new Set(["success","failure","canceled","cancelled"]);
const sha = d => d.deployment_trigger?.metadata?.commit_hash;
const status = d => d.latest_stage?.status;
function settings(project){
  assert.equal(project.id,target);
  assert.equal(project.production_branch,"main");
  assert.equal(project.source?.config?.production_deployments_enabled,false);
  const {production:p,preview:v}=project.deployment_configs;
  for(const c of [p,v]){
    assert.equal(c.compatibility_date,"2025-11-13");
    assert.deepEqual(c.compatibility_flags??[],[]);
  }
  assert.equal(p.d1_databases.DB.id,"10c800b1-ddf7-427b-8354-9cf8529782b6");
  assert.equal(v.d1_databases.DB.id,"ce1d28f3-f20b-485d-9799-619a7fc52ade");
  assert.equal(p.r2_buckets.PRODUCT_IMAGES.name,"classyline-storefront-production-images");
  assert.equal(v.r2_buckets.PRODUCT_IMAGES.name,"classyline-storefront-preview-images");
  for(const name of ["ADMIN_PASSWORD_HASH","ADMIN_PASSWORD_SALT","CLASSYLINE_ADS_SNAPSHOT","CLASSYLINE_META_AD_RUNS"])
    assert.equal(p.env_vars?.[name]?.type,"secret_text");
  assert.equal(p.env_vars?.CLASSYLINE_META_AD_ACCOUNT?.value,"176553067443694");
  assert.equal(p.env_vars?.CLASSYLINE_META_ADS_READ_TOKEN?.type,"secret_text");
  assert.equal(p.env_vars?.CLASSYLINE_META_API_VERSION?.value,"v27.0");
  assert(!v.env_vars?.CLASSYLINE_META_ADS_READ_TOKEN && !v.env_vars?.CLASSYLINE_META_API_VERSION);
  assert(!v.env_vars?.CLASSYLINE_ADS_SNAPSHOT && !v.env_vars?.CLASSYLINE_META_AD_RUNS);
}
function deployment(d,id,commit){
  assert(d && d.id===id && sha(d)===commit && d.environment==="production" && status(d)==="success" && !d.is_skipped);
}
export async function release({get,invoke,wait=sleep,candidate}){
  assert.match(candidate,/^[0-9a-f]{40}$/);
  async function inventory(){
    const ids=new Map();
    let size;
    const per=25;
    for(let page=1;page<=20;page++){
      const {result:list,result_info:i}=await get("/deployments?env=production&per_page="+per+"&page="+page);
      assert(i && i.page===page && i.per_page===per && i.count===list.length);
      assert(Number.isSafeInteger(i.total_count) && i.total_count>0 && i.total_count<=500);
      size ??= i.total_count;
      assert.equal(i.total_count,size);
      assert.equal(i.total_pages,Math.ceil(size/per));
      assert.equal(list.length,Math.min(per,size-(page-1)*per));
      for(const d of list){assert(d.id && d.environment==="production" && !ids.has(d.id));ids.set(d.id,d);}
      if(page===i.total_pages){assert.equal(ids.size,size);return ids;}
    }
    throw Error("Incomplete production deployment inventory");
  }
  async function baseline(){
    const p=(await get("")).result;
    settings(p);
    deployment(p.canonical_deployment,live.id,live.sha);
    deployment((await get("/deployments/"+live.id)).result,live.id,live.sha);
    return p;
  }
  await baseline();
  const prior=await inventory();
  assert(prior.has(live.id));
  assert([...prior.values()].every(d=>d.is_skipped || (writeStates.has(status(d)) && sha(d)!==candidate)));
  await baseline();
  const ran=invoke();
  // Never retry a failed invocation, even if it may have sent the upload.
  let observed;
  for(let i=0;i<18;i++){
    const p=(await get("")).result;
    settings(p);
    const d=p.canonical_deployment;
    if(d.id!==live.id){observed=d;break;}
    await wait(5000);
  }
  const after=await inventory();
  for(const id of prior.keys()) assert(after.has(id));
  assert.equal(after.size,prior.size+1);
  const added=[...after.values()].find(d=>!prior.has(d.id));
  deployment(added,added.id,candidate);
  deployment(observed,added.id,candidate);
  const exact=(await get("/deployments/"+added.id)).result;
  deployment(exact,added.id,candidate);
  assert.equal(exact.uses_functions,true);
  assert.equal(exact.d1_databases?.DB?.id,"10c800b1-ddf7-427b-8354-9cf8529782b6");
  assert.equal(exact.r2_buckets?.PRODUCT_IMAGES?.name,"classyline-storefront-production-images");
  assert.equal(exact.compatibility_date,"2025-11-13");
  assert.equal(exact.env_vars?.CLASSYLINE_ADS_SNAPSHOT?.type,"secret_text");
  assert.equal(exact.env_vars?.CLASSYLINE_META_AD_RUNS?.type,"secret_text");
  assert.equal(exact.env_vars?.CLASSYLINE_META_ADS_READ_TOKEN?.type,"secret_text");
  assert.equal(exact.env_vars?.CLASSYLINE_META_API_VERSION?.value,"v27.0");
  const p=(await get("")).result;
  settings(p); deployment(p.canonical_deployment,added.id,candidate);
  assert.equal(ran?.status,0,"Uncertain upload; do not retry");
  return added.id;
}

if(process.argv[2]==="execute"){
  const e=process.env;
  assert.equal(e.GITHUB_REPOSITORY,repo);
  assert.equal(e.GITHUB_REPOSITORY_ID,"1096008352");
  assert.equal(e.GITHUB_EVENT_NAME,"workflow_dispatch");
  assert.equal(e.GITHUB_REF,"refs/heads/main");
  assert.equal(e.GITHUB_ACTOR_ID,"125151458");
  assert.equal(e.GITHUB_TRIGGERING_ACTOR,"Skyeagle123");
  assert.equal(e.GITHUB_RUN_ATTEMPT,"1");
  assert.equal(e.GITHUB_RUN_NUMBER,"1");
  assert.equal(e.MIKEXPRESS_LINKS_RELEASE_ARMED,"true");
  assert(e.CLOUDFLARE_API_TOKEN);
  const candidate=e.CLASSYLINE_MIKEXPRESS_LINKS_RELEASE_SHA;
  assert.equal(candidate,"b5ebcf49b8a0a5ce2fe45b984307e41823d68cc7");
  const dir=mkdtempSync(join(e.RUNNER_TEMP,"classyline-mikexpress-links-"));
  const get=async suffix=>{
    const r=await fetch("https://api.cloudflare.com/client/v4"+root+suffix,{
      headers:{Authorization:"Bearer "+e.CLOUDFLARE_API_TOKEN},
      redirect:"error",signal:AbortSignal.timeout(15000),
    });
    if(!r.ok) throw Error("Cloudflare preflight failed: HTTP "+r.status);
    const j=await r.json(); assert.equal(j.success,true); return j;
  };
  const invoke=()=>spawnSync(process.execPath,["node_modules/wrangler/wrangler-dist/cli.js","pages","deploy","dist",
    "--project-name","classyline2","--branch","main","--commit-hash",candidate,"--commit-dirty=false"],{
    cwd:join(e.GITHUB_WORKSPACE,"app"),env:{
      PATH:e.PATH,HOME:e.HOME,CI:"true",LANG:"C.UTF-8",WRANGLER_SEND_METRICS:"false",WRANGLER_WRITE_LOGS:"false",
      WRANGLER_LOG_SANITIZE:"true",CLOUDFLARE_API_TOKEN:e.CLOUDFLARE_API_TOKEN,
      CLOUDFLARE_ACCOUNT_ID:"4bfa1a9c849c3da50520f7a4bcccccab",CLASSYLINE_CREATE_JOURNAL:join(dir,"create.json"),
    },timeout:180000,stdio:"ignore",
  });
  try{console.log("Verified production deployment:",await release({get,invoke,candidate}));}
  catch{console.error("Release blocked or upload uncertain. Do not rerun; reconcile production history.");process.exitCode=1;}
}
