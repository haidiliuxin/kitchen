import { RecipeByline } from './RecipeByline.js'
import { useState } from 'react'
import { coverPosition } from './recipeCover.js'
import { formatMinutes } from './shared.js'
import './recipeReady.css'
import type { MissingIngredient, PrepIngredient, PrepPlan, Recipe } from '../../types.js'

type PrepScreenProps = {
  selectedRecipe: Recipe
  prepPlan: PrepPlan | null
  servings: number
  missingIngredients: MissingIngredient[]
  isLoading: boolean
  error: string | null
  favorite: boolean
  onFavorite: () => void
  onBack: () => void
  onServingsChange: (servings: number) => void
  onToggleMissingIngredient: (name: string, defaultAmount: string) => void
  onMissingAmountChange: (name: string, amount: string) => void
  onRefreshPlan: () => void
  onStartCooking: () => void
}

function isMissing(missingIngredients: MissingIngredient[], name: string): boolean {
  return missingIngredients.some((item) => item.name === name)
}

function getMissingAmount(missingIngredients: MissingIngredient[], name: string): string {
  return missingIngredients.find((item) => item.name === name)?.amount ?? ''
}

export function PrepScreen({
  selectedRecipe,
  prepPlan,
  servings,
  missingIngredients,
  isLoading,
  error,
  favorite, onFavorite, onBack,
  onServingsChange,
  onToggleMissingIngredient,
  onMissingAmountChange,
  onRefreshPlan,
  onStartCooking,
}: PrepScreenProps) {
  const ingredients: PrepIngredient[] = prepPlan?.ingredients ?? selectedRecipe.ingredients.map((ingredient) => ({
    name: ingredient.name,
    originalAmount: ingredient.amount,
    scaledAmount: ingredient.amount,
  }))
  const [choosing,setChoosing] = useState(false)
  const hasMissingIngredients = missingIngredients.length > 0

  const notes = [...new Set(ingredients.map(i => i.note).filter(Boolean))]
  return (
    <main className="recipe-ready">
      <header>
        <button aria-label="返回" onClick={onBack}>‹</button>
        <button aria-pressed={favorite} onClick={onFavorite}>{favorite ? '♥ 已收藏' : '♡ 收藏'}</button>
      </header>
      <div className="rr-title">
        <div aria-hidden="true" style={{ backgroundPosition: coverPosition(selectedRecipe.title) }} />
        <div>
          <h1>{selectedRecipe.title}</h1><RecipeByline recipe={selectedRecipe} />
          <span>{selectedRecipe.difficulty} · {formatMinutes(selectedRecipe.duration)} · {selectedRecipe.steps.length} 步</span>
        </div>
      </div>
      <p className="rr-tip">{selectedRecipe.highlight || selectedRecipe.description}</p>
      <section>
        <div className="rr-head">
          <h2>食材清单</h2>
          <div role="group" aria-label="用餐人数">
            <button aria-label="减少人数" disabled={servings <= 1} onClick={() => onServingsChange(servings - 1)}>−</button>
            <strong>{servings} 人份</strong>
            <button aria-label="增加人数" disabled={servings >= 12} onClick={() => onServingsChange(servings + 1)}>＋</button>
          </div>
        </div>
        {isLoading && <small role="status">正在换算用量…</small>}
        {error && <div role="alert">换算失败，当前显示原方 {selectedRecipe.servings} 人份。<button onClick={onRefreshPlan}>重试</button></div>}
        {ingredients.map(({name, scaledAmount},index) => {
          const missing = isMissing(missingIngredients, name)
          return <div key={name + index} className="rr-item">
            <div>
              <strong>{name}</strong><span>{scaledAmount}</span>
              {(choosing || missing) && <button aria-pressed={missing} onClick={() => onToggleMissingIngredient(name, scaledAmount)}>{missing ? '已标缺' : '缺少'}</button>}
            </div>
            {missing && <label>缺少用量 <input aria-label={name + '缺少用量'} value={getMissingAmount(missingIngredients,name)} onChange={e => onMissingAmountChange(name,e.target.value)} /></label>}
          </div>
        })}
        <button className="rr-select" onClick={()=>setChoosing(!choosing)}>{choosing ? "完成选择" : "选择缺少的食材 ›"}</button>
        {hasMissingIngredients && prepPlan?.shoppingLinks.map(link => <a key={link.platform} href={link.url} target="_blank" rel="noreferrer">{link.label} ›</a>)}
        <p>厨具 · {(prepPlan?.tools ?? selectedRecipe.tools).join('、') || '按步骤准备'}</p>
        {!!notes.length && <details><summary>用量说明</summary>{notes.map(note => <p key={note}>{note}</p>)}</details>}
      </section>
      <details>
        <summary>做法预览 · {selectedRecipe.steps.length} 步</summary>
        {selectedRecipe.steps.map((step,i) => <div key={i}><strong>{i+1}. {step.title}</strong><p>{step.instruction}</p></div>)}
      </details>
      <details>
        <summary>烹饪要点与常见问题</summary>
        <p>{selectedRecipe.description}</p><p>{selectedRecipe.riskNote}</p>
        {selectedRecipe.rescueTips.map(t => <div key={t.issue}><strong>{t.issue}</strong><p>{t.answer}</p></div>)}
      </details>
      <footer><button disabled={isLoading || !selectedRecipe.steps.length} onClick={onStartCooking}>开始跟做</button></footer>
    </main>
  )
}
