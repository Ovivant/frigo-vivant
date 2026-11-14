import type { BookRecipe, FoodCategory, FoodItem, MealSuggestion, PreferenceMemory, ShoppingItem, UserProfile } from '../types';
import { createDefaultPreferenceMemory, ingredientAffinity } from './behavior';
import { sortByExpiration } from './date';
import { isBlockedFoodName, mealHealthCue } from './health';

const findFood = (foods: FoodItem[], category: FoodCategory, fallback?: (food: FoodItem) => boolean) =>
  foods.find((food) => food.category === category && (fallback ? fallback(food) : true));

const uniqueFoods = (foods: Array<FoodItem | undefined>) => {
  const byId = new Map<string, FoodItem>();
  foods.forEach((food) => {
    if (food) byId.set(food.id, food);
  });
  return Array.from(byId.values());
};

const listFoods = (foods: FoodItem[]) => {
  const names = foods.map((food) => food.name.toLowerCase());
  if (!names.length) return 'les ingrédients prévus';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} et ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`;
};

const buildCookingSteps = (foods: FoodItem[], type: MealSuggestion['type']) => {
  const ingredients = listFoods(foods);
  const finish = type === 'Repas anti-gaspi'
    ? 'Mélange les restes avec délicatesse pour les réchauffer sans les dessécher.'
    : 'Assemble les éléments en gardant une texture agréable.';

  return [
    `Prépare ${ingredients} et sors les assaisonnements que tu souhaites utiliser.`,
    'Commence par les ingrédients qui demandent le plus de cuisson, à feu moyen.',
    finish,
    'Goûte, ajuste l’assaisonnement et ajoute une touche fraîche si tu en as envie.',
    'Dresse et prends un instant pour valider les quantités réellement utilisées.',
  ];
};

const buildSuggestion = (
  id: string,
  type: MealSuggestion['type'],
  title: string,
  prepTimeMinutes: number,
  foods: FoodItem[],
  missingIngredients: string[],
  reason: string,
  profile: UserProfile,
  extra?: Pick<MealSuggestion, 'inspiration' | 'balanceCue' | 'noveltyCue'>,
): MealSuggestion => ({
  id,
  type,
  title,
  prepTimeMinutes,
  foodItemIds: foods.map((food) => food.id),
  foodsUsed: foods.map((food) => food.name),
  missingIngredients,
  healthCue: mealHealthCue(foods, missingIngredients, profile),
  reason,
  steps: buildCookingSteps(foods, type),
  ...extra,
});

const scoreFood = (food: FoodItem, memory: PreferenceMemory) => {
  const organicLocalBonus = Number(food.isOrganic) + Number(food.isLocal);
  return ingredientAffinity(memory, food.name) + organicLocalBonus;
};

const preferredFood = (foods: FoodItem[], category: FoodCategory, memory: PreferenceMemory) =>
  foods
    .filter((food) => food.category === category)
    .sort((a, b) => scoreFood(b, memory) - scoreFood(a, memory))[0];

const bookRecipeMatch = (recipes: BookRecipe[], foods: FoodItem[], profile: UserProfile) => {
  const foodNames = foods.map((food) => food.name.toLowerCase());
  return recipes
    .filter((recipe) => !isBlockedFoodName(recipe.ingredients.join(' '), profile))
    .map((recipe) => ({
      recipe,
      matches: recipe.ingredients.filter((ingredient) =>
        foodNames.some((foodName) => foodName.includes(ingredient.toLowerCase()) || ingredient.toLowerCase().includes(foodName)),
      ),
    }))
    .sort((a, b) => b.matches.length - a.matches.length)[0];
};

export const generateMealSuggestions = (
  allFoods: FoodItem[],
  profile: UserProfile,
  existingShoppingItems: ShoppingItem[],
  memory: PreferenceMemory = createDefaultPreferenceMemory(),
  bookRecipes: BookRecipe[] = [],
): MealSuggestion[] => {
  const edibleFoods = sortByExpiration(allFoods).filter((food) => !isBlockedFoodName(food.name, profile));
  const urgentFoods = edibleFoods.slice(0, 4);
  const urgentVegetable = findFood(urgentFoods, 'Fruits & légumes') ?? findFood(edibleFoods, 'Fruits & légumes');
  const protein = preferredFood(edibleFoods, 'Protéines', memory) ?? findFood(edibleFoods, 'Protéines');
  const pantry = preferredFood(edibleFoods, 'Épicerie sèche', memory) ?? findFood(edibleFoods, 'Épicerie sèche', (food) => !isBlockedFoodName(food.name, profile));
  const fresh = findFood(edibleFoods, 'Frais', (food) => !/fromage|yaourt|lait/i.test(food.name));
  const frozen = findFood(edibleFoods, 'Surgelé');
  const bookMatch = bookRecipeMatch(bookRecipes, edibleFoods, profile);
  const shoppingNames = existingShoppingItems.map((item) => item.name.toLowerCase());

  const missingIfAbsent = (candidate: string, present: boolean) =>
    present || shoppingNames.includes(candidate.toLowerCase()) ? [] : [candidate];

  const expressFoods = uniqueFoods([urgentVegetable, protein, pantry, frozen]).slice(0, 3);
  const balancedFoods = uniqueFoods([urgentVegetable, protein, pantry]).slice(0, 3);
  const antiWasteFoods = uniqueFoods([...urgentFoods.slice(0, 3), fresh]).slice(0, 4);
  const bookFoods = uniqueFoods([
    ...edibleFoods.filter((food) => bookMatch?.recipe.ingredients.some((ingredient) => food.name.toLowerCase().includes(ingredient.toLowerCase()))),
    urgentVegetable,
    protein,
  ]).slice(0, 4);

  const suggestions = [
    buildSuggestion(
      'suggestion-express',
      'Repas express',
      expressFoods.length ? `Bol minute ${expressFoods[0].name.toLowerCase()}` : 'Bol minute légumes et pois chiches',
      15,
      expressFoods,
      [
        ...missingIfAbsent('pois chiches', Boolean(protein)),
        ...missingIfAbsent('citron', Boolean(pantry)),
      ],
      'Rapide, peu transformé, et basé sur ce qui demande le moins de préparation.',
      profile,
      {
        balanceCue: 'Base simple : légume, protéine, féculent ou légumineuse.',
        noveltyCue: 'Variation courte pour les soirs où il faut décider vite.',
      },
    ),
    buildSuggestion(
      'suggestion-equilibree',
      'Repas équilibré',
      balancedFoods.length ? `Assiette complète ${balancedFoods[0].name.toLowerCase()}` : 'Assiette complète légumes, riz et tofu',
      25,
      balancedFoods,
      [
        ...missingIfAbsent('herbes fraîches', false),
        ...missingIfAbsent('huile d’olive', Boolean(pantry)),
      ],
      'Combine légumes, protéine et base rassasiante, avec une place claire pour le végétal.',
      profile,
      {
        balanceCue: 'Repère variété : au moins un légume, une protéine et une base rassasiante.',
        noveltyCue: 'La garniture peut changer selon les herbes, graines ou sauce.',
      },
    ),
    buildSuggestion(
      'suggestion-antigaspi',
      'Repas anti-gaspi',
      antiWasteFoods.length ? `Poêlée anti-gaspi ${antiWasteFoods[0].name.toLowerCase()}` : 'Poêlée anti-gaspi de fin de frigo',
      20,
      antiWasteFoods,
      missingIfAbsent('graines de courge', false),
      'Priorise les aliments proches de leur date limite et les restes déjà ouverts.',
      profile,
      {
        balanceCue: 'Anti-gaspi sans sacrifier l’équilibre : complète avec une protéine si besoin.',
        noveltyCue: 'Transforme les restes en poêlée, soupe épaisse ou galette.',
      },
    ),
    buildSuggestion(
      'suggestion-livre-creatif',
      'Repas équilibré',
      bookMatch ? `Inspiration livre : ${bookMatch.recipe.title}` : 'Assiette créative légumes, protéines et sauce vive',
      bookMatch?.recipe.prepTimeMinutes ?? 35,
      bookFoods,
      bookMatch
        ? bookMatch.recipe.ingredients.filter((ingredient) => !bookMatch.matches.includes(ingredient)).slice(0, 4)
        : ['épices douces', 'herbes fraîches'],
      bookMatch
        ? `Suggestion inspirée d’une recette de ta bibliothèque : ${bookMatch.recipe.title}.`
        : 'Suggestion volontairement différente pour casser la routine tout en gardant une base équilibrée.',
      profile,
      {
        inspiration: bookMatch?.recipe.notes,
        balanceCue: 'Objectif variété : changer la sauce, la texture ou l’épice principale.',
        noveltyCue: 'Casse-routine : une idée moins automatique que le bol habituel.',
      },
    ),
  ];

  return suggestions
    .filter((suggestion) => !isBlockedFoodName([...suggestion.foodsUsed, ...suggestion.missingIngredients].join(' '), profile))
    .filter((suggestion) => !memory.recentlyCookedTitles.includes(suggestion.title))
    .slice(0, 4);
};
