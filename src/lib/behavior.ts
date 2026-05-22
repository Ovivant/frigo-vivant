import type { MealFeedback, MealSuggestion, PreferenceMemory } from '../types';

export const createDefaultPreferenceMemory = (): PreferenceMemory => ({
  likedIngredients: {},
  dislikedIngredients: {},
  likedMealStyles: {},
  dislikedMealStyles: {},
  recentlyCookedTitles: [],
});

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim();

const addWeight = (record: Record<string, number>, key: string, delta: number) => {
  const normalizedKey = normalize(key);
  if (!normalizedKey) return record;
  return { ...record, [normalizedKey]: Math.max(0, (record[normalizedKey] ?? 0) + delta) };
};

const styleFromSuggestion = (suggestion: MealSuggestion) => normalize(suggestion.type.replace('Repas ', '') || suggestion.title);

export const updateMemoryFromMeal = (
  memory: PreferenceMemory,
  suggestion: MealSuggestion,
  feedback: MealFeedback,
): PreferenceMemory => {
  const liked = feedback === 'aimé';
  const disliked = feedback === 'pas aimé';
  const ingredientDelta = liked ? 2 : feedback === 'bof' ? 0.5 : 1;
  const nextMemory: PreferenceMemory = {
    ...memory,
    likedIngredients: { ...memory.likedIngredients },
    dislikedIngredients: { ...memory.dislikedIngredients },
    likedMealStyles: { ...memory.likedMealStyles },
    dislikedMealStyles: { ...memory.dislikedMealStyles },
    recentlyCookedTitles: [suggestion.title, ...memory.recentlyCookedTitles.filter((title) => title !== suggestion.title)].slice(0, 8),
    lastFeedbackAt: new Date().toISOString(),
  };

  suggestion.foodsUsed.forEach((ingredient) => {
    if (liked || feedback === 'bof') {
      nextMemory.likedIngredients = addWeight(nextMemory.likedIngredients, ingredient, ingredientDelta);
    }
    if (disliked) {
      nextMemory.dislikedIngredients = addWeight(nextMemory.dislikedIngredients, ingredient, ingredientDelta);
    }
  });

  const style = styleFromSuggestion(suggestion);
  if (liked || feedback === 'bof') {
    nextMemory.likedMealStyles = addWeight(nextMemory.likedMealStyles, style, liked ? 2 : 0.5);
  }
  if (disliked) {
    nextMemory.dislikedMealStyles = addWeight(nextMemory.dislikedMealStyles, style, 2);
  }

  return nextMemory;
};

export const ingredientAffinity = (memory: PreferenceMemory, ingredient: string) => {
  const key = normalize(ingredient);
  return (memory.likedIngredients[key] ?? 0) - (memory.dislikedIngredients[key] ?? 0) * 1.5;
};

export const memorySummary = (memory: PreferenceMemory) => {
  const top = (record: Record<string, number>) =>
    Object.entries(record)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name]) => name);

  return {
    likedIngredients: top(memory.likedIngredients),
    dislikedIngredients: top(memory.dislikedIngredients),
    likedStyles: top(memory.likedMealStyles),
    recentTitles: memory.recentlyCookedTitles.slice(0, 4),
  };
};
