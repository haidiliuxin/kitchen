import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
process.chdir(mkdtempSync(join(tmpdir(),'kit-review-')))
Object.assign(process.env,{HOST:'127.0.0.1',PORT:'18992'})
await import('../server/index.ts')
async function api(path,user,body,status=200){
 const r=await fetch('http://127.0.0.1:18992/api/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(user?.token??'')},body:JSON.stringify(body)})
 assert.equal(r.status,status,path+' '+r.status)
 if(status<300)return r.json()
}
const register=identifier=>api('auth/login',null,{identifier,password:crypto.randomUUID(),mode:'register'},201)
const author=await register('testauthor'),admin=await register('testadmin')
process.env.KITCHEN_ADMIN_IDS=admin.user.id
const draft={title:'炒蛋',description:'蛋',servings:2,ingredients:[{name:'鸡蛋',amount:'2个'}],steps:[{instruction:'打蛋'}]}
await api('recipes',author,{...draft,title:''},400)
const {id}=await api('recipes',author,draft,201)
const path='recipes/'+id
const submit=()=>api(path+'/visibility',author,{visibility:'public'})
await submit()
await api(path,admin,undefined,404)
const version=async()=>(await api('reviews',admin)).queue[0].revision
const decision={revision:await version(),approve:true}
await api('reviews/'+id,author,decision,403)
process.env.KITCHEN_ADMIN_IDS=author.user.id
assert.equal((await api('reviews',author)).queue[0].own,true)
await api('reviews/'+id,author,decision,409)
process.env.KITCHEN_ADMIN_IDS=admin.user.id
await api('reviews/'+id,admin,{...decision,approve:false,reason:'修改'})
await api(path+'/edit',admin,draft,403)
await api(path+'/edit',author,{...draft,title:'炒鸡蛋',steps:[{title:'打散',instruction:'打蛋',durationMinutes:7,detail:'搅拌均匀',sensoryCue:'均匀'}]})
await submit()
await api('reviews/'+id,admin,decision,409)
await api('reviews/'+id,admin,{revision:await version(),approve:true})
assert.equal((await api(path,admin)).title,'炒鸡蛋')
const step=(await api(path,admin)).steps[0]
assert.equal(step.durationMinutes,7)
assert.equal(step.title,'打散')
assert.equal(step.detail,'搅拌均匀')
await api(path+'/edit',author,draft)
await api(path,admin,undefined,404)
console.log('review tests passed')
process.exit(0)
