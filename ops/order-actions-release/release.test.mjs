import test from 'node:test';
import assert from 'node:assert/strict';
import {release} from './release.mjs';
const candidate='aaaaabbbbbcccccdddddeeeeefffff0000011111';
const base={id:'dab2c326-0e3d-4d3b-aeda-7126dbeb4ba8',environment:'production',latest_stage:{status:'success'},deployment_trigger:{metadata:{commit_hash:'5c139f3e37f9eb23efa837de5f7800924542f114'}}};
const next={...base,id:'new',uses_functions:true,deployment_trigger:{metadata:{commit_hash:candidate}}};
const cfg=(id,name,env_vars)=>({compatibility_date:'2025-11-13',d1_databases:{DB:{id}},r2_buckets:{PRODUCT_IMAGES:{name}},env_vars});
function scenario(kind){
 let sends=0;
 const get=async suffix=>{
   const post=sends>0;
   const live=post?next:base;
   const prod={ADMIN_PASSWORD_HASH:{type:'secret_text'},ADMIN_PASSWORD_SALT:{type:'secret_text'},
     CLASSYLINE_ADS_SNAPSHOT:{type:kind==='public'?'plain_text':'secret_text'},
     CLASSYLINE_META_ADS_READ_TOKEN:{type:kind==="public-token"?"plain_text":"secret_text"},
     CLASSYLINE_META_API_VERSION:{value:kind==="wrong-version"?"v20.0":"v27.0"},
     CLASSYLINE_META_AD_RUNS:{type:"secret_text"},CLASSYLINE_META_AD_ACCOUNT:{value:'176553067443694'}};
   if(!suffix)return {result:{id:'25d5c0d3-f248-4d69-b5a3-feacfcb66dec',production_branch:'main',
     source:{config:{production_deployments_enabled:kind==='auto'}},canonical_deployment:live,deployment_configs:{
     production:cfg('10c800b1-ddf7-427b-8354-9cf8529782b6','classyline-storefront-production-images',prod),
     preview:cfg('ce1d28f3-f20b-485d-9799-619a7fc52ade','classyline-storefront-preview-images',kind==='leak'?prod:{})}}};
   if(suffix.startsWith('/deployments?')){
     let list=post?[base,next]:[base];
     if(post&&kind==='duplicate')list.push({...next,id:'unrelated'});
     if(!post&&kind==='pending')list.push({...next,id:'pending',latest_stage:{status:'active'}});
     return {result:list,result_info:{page:1,per_page:25,count:list.length,total_count:list.length,total_pages:kind==='broken'?2:1}};
   }
   return {result:suffix.endsWith(base.id)?base:{...next,...cfg('10c800b1-ddf7-427b-8354-9cf8529782b6',kind==='wrong-data'?'wrong':'classyline-storefront-production-images',prod),uses_functions:kind!=='no-functions'}};
 };
 return {candidate,get,wait:async()=>{},invoke(){sends++;return {status:kind==='unknown'?null:0}},sends:()=>sends};
}
test('releases one invocation and reconciles one canonical matching deployment',async()=>{
 const x=scenario('ok');assert.equal(await release(x),'new');assert.equal(x.sends(),1);
});
for(const kind of ['public','public-token','wrong-version','auto','leak','pending','broken'])
 test('blocks before upload: '+kind,async()=>{const x=scenario(kind);await assert.rejects(release(x));assert.equal(x.sends(),0);});
for(const kind of ['duplicate','no-functions','unknown','wrong-data'])
 test('never retries or accepts uncertainty: '+kind,async()=>{const x=scenario(kind);await assert.rejects(release(x));assert.equal(x.sends(),1);});
