const api = process.argv[2] + '/api/'
const recipeId = (await (await fetch(api+'recipes')).json())[0].id
const post = (path, body) => fetch(api+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
const start = Date.now()
const response = await post('assistant/reply',{recipeId,stepIndex:0,question:'这一步怎么做？请分四句话讲讲细节和常见错误。',stream:true})
if (!response.ok) throw Error(response.status)
let text='', first, count=0
for await (const part of response.body.pipeThrough(new TextDecoderStream())) {
  text+=part
  count++
  const match=text.match(/^.*?[。！？；]/)
  if (match && !first) {
    console.log('sentence ms',Date.now()-start)
    first=post('voice/speak',{voice:'Xiaoxiao',text:match[0]}).then(async r=>console.log('audio',r.status,(await r.arrayBuffer()).byteLength,'ms',Date.now()-start))
  }
}
console.log('text ms',Date.now()-start,'chunks',count,'length',text.length)
await first
