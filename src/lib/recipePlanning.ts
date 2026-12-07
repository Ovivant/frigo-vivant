import type { FoodCategory, FoodItem, ImportedRecipe, MealPlanItem, ShoppingItem, UserProfile } from '../types';
import { newId } from './format';
import { findRecipe } from './recipeCatalog';
import { isRecipeReady } from './health';

export type IngredientAvailability = 'disponible' | 'partiel' | 'manquant' | 'a-verifier';

export interface RecipeIngredientNeed {
  key: string;
  name: string;
  quantity: number;
  unit: string;
  availableQuantity: number;
  missingQuantity: number;
  availability: IngredientAvailability;
  recipeIds: string[];
  recipeTitles: string[];
}

export const normalizeIngredient = (value: string) => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()
  .replace(/\b(frais|fraiche|fraiches|frais|bio|local|entier|entiere|entieres)\b/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const unitFamily = (unit: string) => {
  const value = normalizeIngredient(unit);
  if (['g', 'gramme', 'grammes', 'kg', 'kilogramme', 'kilogrammes'].includes(value)) return 'mass';
  if (['ml', 'millilitre', 'millilitres', 'cl', 'l', 'litre', 'litres'].includes(value)) return 'volume';
  return value || 'portion';
};

const convertTo = (quantity: number, fromUnit: string, toUnit: string) => {
  const from = normalizeIngredient(fromUnit);
  const to = normalizeIngredient(toUnit);
  if (from === to) return quantity;
  const fromFamily = unitFamily(from);
  if (fromFamily !== unitFamily(to)) return null;

  if (fromFamily === 'mass') {
    const grams = ['kg', 'kilogramme', 'kilogrammes'].includes(from) ? quantity * 1000 : quantity;
    return ['kg', 'kilogramme', 'kilogrammes'].includes(to) ? grams / 1000 : grams;
  }
  if (fromFamily === 'volume') {
    const milliliters = ['l', 'litre', 'litres'].includes(from) ? quantity * 1000 : ['cl'].includes(from) ? quantity * 10 : quantity;
    return ['l', 'litre', 'litres'].includes(to) ? milliliters / 1000 : ['cl'].includes(to) ? milliliters / 10 : milliliters;
  }
  return null;
};

export const compatibleFood = (ingredientName: string, foodName: string) => {
  const ingredient = normalizeIngredient(ingredientName);
  const food = normalizeIngredient(foodName);
  if (!ingredient || !food) return false;
  if (ingredient === food || food.includes(ingredient) || ingredient.includes(food)) return true;
  const ingredientWords = ingredient.split(' ').filter((word) => word.length >= 4);
  const foodWords = new Set(food.split(' ').filter((word) => word.length >= 4));
  return ingredientWords.length > 0 && ingredientWords.every((word) => foodWords.has(word));
};

const round = (value: number) => Math.round(value * 1000) / 1000;

export const inferRecipeCategory = (name: string): FoodCategory => {
  const value = normalizeIngredient(name);
  if (/tofu|pois|lentille|haricot|oeuf|poulet|poisson|saumon/.test(value)) return 'Protéines';
  if (/riz|pate|quinoa|semoule|huile|farine|epice|graine|pain/.test(value)) return 'Épicerie sèche';
  if (/lait|fromage|yaourt|creme/.test(value)) return 'Frais';
  if (/surgel|glace/.test(value)) return 'Surgelé';
  return 'Fruits & légumes';
};

export const plannedRecipeItems = (plan: MealPlanItem[], recipes: ImportedRecipe[]) => plan
  .filter((item) => item.recipeId && !item.cookedAt)
  .map((item) => ({ item, recipe: findRecipe(recipes, item.recipeId) }))
  .filter((entry): entry is { item: MealPlanItem; recipe: ImportedRecipe } => Boolean(entry.recipe));

export const calculatePlannedNeeds = (plan: MealPlanItem[], recipes: ImportedRecipe[], foods: FoodItem[]): RecipeIngredientNeed[] => {
  const grouped = new Map<string, RecipeIngredientNeed>();

  plannedRecipeItems(plan, recipes).forEach(({ item, recipe }) => {
    const baseServings = recipe.baseServings || 1;
    const factor = (item.servings || baseServings) / baseServings;

    recipe.ingredients.forEach((ingredient) => {
      const unit = ingredient.unit || 'portion';
      const quantity = ingredient.quantity ? round(ingredient.quantity * factor) : 1;
      const key = `${normalizeIngredient(ingredient.name)}:${unitFamily(unit)}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.quantity = round(existing.quantity + quantity);
        if (!existing.recipeIds.includes(recipe.id)) {
          existing.recipeIds.push(recipe.id);
          existing.recipeTitles.push(recipe.title);
        }
        return;
      }
      grouped.set(key, {
        key,
        name: ingredient.name,
        quantity,
        unit,
        availableQuantity: 0,
        missingQuantity: quantity,
        availability: ingredient.quantity && ingredient.unit ? 'manquant' : 'a-verifier',
        recipeIds: [recipe.id],
        recipeTitles: [recipe.title],
      });
    });
  });

  return Array.from(grouped.values()).map((need) => {
    const matchingFoods = foods.filter((food) => compatibleFood(need.name, food.name));
    let availableQuantity = 0;
    let hasUnclearUnit = false;
    matchingFoods.forEach((food) => {
      const converted = convertTo(food.quantity, food.unit, need.unit);
      if (converted === null) hasUnclearUnit = true;
      else availableQuantity += converted;
    });

    const missingQuantity = Math.max(0, round(need.quantity - availableQuantity));
    const availability: IngredientAvailability = hasUnclearUnit && !availableQuantity
      ? 'a-verifier'
      : missingQuantity === 0
        ? 'disponible'
        : availableQuantity > 0
          ? 'partiel'
          : 'manquant';

    return { ...need, availableQuantity: round(availableQuantity), missingQuantity, availability };
  });
};

export const recipeAvailability = (recipe: ImportedRecipe, foods: FoodItem[], servings = recipe.baseServings || 1) => {
  const needs = calculatePlannedNeeds([
    {
      id: 'preview',
      mealType: 'dîner',
      title: recipe.title,
      plannedFor: '',
      foodItemIds: [],
      notes: '',
      recipeId: recipe.id,
      servings,
      source: 'recette',
    },
  ], [recipe], foods);
  return {
    needs,
    availableCount: needs.filter((need) => need.availability === 'disponible').length,
    missingCount: needs.filter((need) => need.availability !== 'disponible').length,
    completionPercent: needs.length ? Math.round(100 * needs.filter((need) => need.availability === 'disponible').length / needs.length) : 0,
    unclearCount: needs.filter((need) => need.availability === 'a-verifier').length,
  };
};

export const rebuildRecipeShopping = (shoppingItems: ShoppingItem[], plan: MealPlanItem[], recipes: ImportedRecipe[], foods: FoodItem[], profile: UserProfile) => {
  const compatiblePlan = plan.filter((item) => {
    const recipe = findRecipe(recipes, item.recipeId);
    return recipe && isRecipeReady(recipe, profile);
  });
  const recipeNeeds = calculatePlannedNeeds(compatiblePlan, recipes, foods).filter((need) => need.missingQuantity > 0 || need.availability === 'a-verifier');
  const retainedItems = shoppingItems.filter((item) => item.source !== 'recette' || item.purchased);
  const retainedNames = new Set(retainedItems.map((item) => normalizeIngredient(item.name)));
  const nextRecipeItems = recipeNeeds
    .filter((need) => !retainedNames.has(normalizeIngredient(need.name)))
    .map<ShoppingItem>((need) => ({
      id: newId('shop-recipe'),
      name: need.name,
      category: inferRecipeCategory(need.name),
      quantity: need.missingQuantity || need.quantity,
      unit: need.unit,
      priority: need.availability === 'partiel' ? 'moyenne' : 'haute',
      suggestedStore: profile.favoriteStores[0] ?? '',
      organicRecommended: profile.preferences.organic,
      reason: need.availability === 'a-verifier'
        ? `Quantité à vérifier pour ${need.recipeTitles.join(', ')}.`
        : `Manquant pour ${need.recipeTitles.join(', ')}.`,
      source: 'recette',
      recipeIds: need.recipeIds,
      purchased: false,
      createdAt: new Date().toISOString(),
    }));

  return [...retainedItems, ...nextRecipeItems];
};

export const recipeSuggestionFromPlan = (planItem: MealPlanItem, recipe: ImportedRecipe, foods: FoodItem[]) => ({
  id: `recipe-session-${planItem.id}`,
  title: recipe.title,
  type: 'Repas équilibré' as const,
  prepTimeMinutes: recipe.prepTimeMinutes ?? 30,
  foodItemIds: foods.filter((food) => recipe.ingredients.some((ingredient) => compatibleFood(ingredient.name, food.name))).map((food) => food.id),
  foodsUsed: recipe.ingredients.map((ingredient) => ingredient.name),
  missingIngredients: recipeAvailability(recipe, foods, planItem.servings).needs
    .filter((need) => need.availability !== 'disponible')
    .map((need) => need.name),
  healthCue: 'Repas simple et équilibré' as const,
  reason: `Recette planifiée pour le ${planItem.plannedFor}.`,
  steps: recipe.steps,
  planItemId: planItem.id,
  recipeId: recipe.id,
});
