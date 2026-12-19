import type { Recipe } from '../../types.js'

export function RecipeByline({ recipe }: { recipe: Recipe }) {
  const name = recipe.publisherName?.trim()
  const label = recipe.visibility === 'official' && !name ? '系统内置'
    : (recipe.visibility === 'private' ? '创建者：' : '发布者：') + (name || '未知用户')
  return <small className="recipe-byline" title={label}>{label}</small>
}
