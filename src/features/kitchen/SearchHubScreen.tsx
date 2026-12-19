import { RecipeByline } from './RecipeByline.js'
import { formatMinutes } from './shared.js'
import { coverPosition } from './recipeCover.js'
import type { Recipe } from '../../types.js'

type SearchHubScreenProps = {
  recipesData: Recipe[]
  onBack: () => void
  status: string
  searchQuery: string
  recentSearches: string[]
  onSearchQueryChange: (value: string) => void
  onSaveRecentSearch: (value: string) => void
  onClearRecentSearches: () => void
  onOpenRecipe: (recipeId: string) => void
}

export function SearchHubScreen({
  recipesData,
  onBack,
  status,
  searchQuery,
  recentSearches,
  onSearchQueryChange,
  onSaveRecentSearch,
  onClearRecentSearches,
  onOpenRecipe,
}: SearchHubScreenProps) {
  const normalizedQuery = searchQuery.trim().toLowerCase()
  const searchResults = normalizedQuery
    ? recipesData
        .map((recipe) => {
          const title = recipe.title.toLowerCase()
          const subtitle = recipe.subtitle.toLowerCase()
          const tags = recipe.tags.join(' ').toLowerCase()
          const tokens = recipe.searchTokens.join(' ').toLowerCase()
          const ingredients = recipe.ingredients
            .map((ingredient) => ingredient.name)
            .join(' ')
            .toLowerCase()
          const description = recipe.description.toLowerCase()

          let score = 0
          if (title === normalizedQuery) score += 120
          if (title.startsWith(normalizedQuery)) score += 80
          if (title.includes(normalizedQuery)) score += 60
          if (subtitle.includes(normalizedQuery)) score += 35
          if (tags.includes(normalizedQuery)) score += 30
          if (tokens.includes(normalizedQuery)) score += 28
          if (ingredients.includes(normalizedQuery)) score += 24
          if (description.includes(normalizedQuery)) score += 12
          if (score > 0) score += Math.max(0, 20 - recipe.duration / 2)

          return { recipe, score }
        })
        .filter((item) => item.score > 0)
        .sort((left, right) => right.score - left.score)
        .map((item) => item.recipe)
    : []

  const ingredients = [
    ...new Set(recipesData.flatMap((recipe) => recipe.ingredients.slice(0, 2).map((item) => item.name))),
  ].slice(0, 8)
  const choose = (word: string) => {
    onSearchQueryChange(word)
    onSaveRecentSearch(word)
  }
  const dishes = normalizedQuery ? searchResults : recipesData.slice(0, 6)

  return (
    <main className="studio search-studio">
      <header className="studio-heading">
        <button onClick={onBack} aria-label="返回首页">
          ‹
        </button>
        <input
          type="search"
          autoFocus
          aria-label="搜索菜谱"
          placeholder="搜菜名、食材或做法"
          value={searchQuery}
          onChange={(event) => onSearchQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              onSaveRecentSearch(searchQuery)
              event.currentTarget.blur()
            }
          }}
        />
      </header>
      {!normalizedQuery && recentSearches.length > 0 && (
        <section>
          <h2>
            最近搜索<button onClick={onClearRecentSearches}>清空</button>
          </h2>
          <div className="word-list">
            {recentSearches.map((word) => (
              <button key={word} onClick={() => choose(word)}>
                {word}
              </button>
            ))}
          </div>
        </section>
      )}
      {!normalizedQuery && ingredients.length > 0 && (
        <section>
          <h2>按食材找菜</h2>
          <div className="word-list">
            {ingredients.map((word) => (
              <button key={word} onClick={() => choose(word)}>
                {word}
              </button>
            ))}
          </div>
        </section>
      )}
      <section>
        <h2>{normalizedQuery ? '搜索结果' : '试试这些菜'}</h2>
        {status ? (
          <p role="status">{status}</p>
        ) : dishes.length ? (
          dishes.map((recipe) => (
            <button key={recipe.id} className="dish-row" onClick={() => onOpenRecipe(recipe.id)}>
              <span className="feed-photo">
                <span style={{ backgroundPosition: coverPosition(recipe.title) }} />
              </span>
              <span>
                <strong>{recipe.title}</strong><RecipeByline recipe={recipe} />
                <small>
                  {formatMinutes(recipe.duration)} · {recipe.difficulty} · {recipe.steps.length} 步
                </small>
              </span>
              <span aria-hidden="true">›</span>
            </button>
          ))
        ) : (
          <p role="status">没找到匹配的菜谱，换个菜名或食材试试。</p>
        )}
      </section>
    </main>
  )
}
