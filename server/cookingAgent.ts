import { callChatCompletion, isLlmConfigured } from './llm.js'
import { cookingTools, decodeAction, isActionCandidate } from '../src/cookingTools.js'

export async function planAction(text:string, page:number, count:number, timer:string) {
  if (!isLlmConfigured() || !isActionCandidate(text)) return null
  const result = await callChatCompletion({
    temperature:0, maxTokens:100, jsonMode:true, timeoutMs:6000,
    messages:[
      {role:'system',content:'你是菜谱操作分类器。页就是做菜步骤。只有用户明确要求立即执行一个操作时才选择工具。问题、假设、否定、示例、多操作、编号不明确或超范围时返回 {"tool":"none"}。不要猜时间。只输出 JSON：{"tool":"back"} 或 {"tool":"step","page":3} 或 {"tool":"timer","seconds":90}。工具清单：'+JSON.stringify(cookingTools)},
      {role:'user',content:JSON.stringify({text,page,count,timer})}
    ],
  })
  const raw:unknown=JSON.parse(result)
  return decodeAction(raw,count) ? raw : null
}
