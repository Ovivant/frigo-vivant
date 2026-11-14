import type { FoodItem, ImportedRecipe } from '../types';
import { compatibleFood, normalizeIngredient } from './recipePlanning';

// Commandes vocales du mode cuisine, minuteurs et quantités par défaut.

const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, ' ').replace(/[^a-z0-9,. ]+/g, ' ').replace(/\s+/g, ' ').trim();

const numberWords: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14,
  quinze: 15, seize: 16, vingt: 20, 'vingt cinq': 25, trente: 30, quarante: 40, 'quarante cinq': 45, cinquante: 50, soixante: 60,
};
const numberPattern = `(\\d+(?:[.,]\\d+)?|${Object.keys(numberWords).sort((a, b) => b.length - a.length).join('|')})`;
const toNumber = (value: string) => numberWords[value] ?? Number(value.replace(',', '.'));

/** Durée mentionnée dans une étape (« 10 minutes », « 1 h 30 », « 45 s »), en minutes. */
export const stepDurationMinutes = (step: string): number | null => {
  const text = plain(step);
  const hours = text.match(new RegExp(`${numberPattern}\\s*(?:h|heures?)\\s*(\\d{1,2})?\\b`));
  if (hours) return Math.round(toNumber(hours[1]) * 60 + (hours[2] ? Number(hours[2]) : 0));
  const range = text.match(/(\d+)\s*(?:a|à|-)\s*(\d+)\s*(?:min|minutes?|mn)\b/);
  if (range) return Number(range[2]);
  const minutes = text.match(new RegExp(`${numberPattern}\\s*(?:min|minutes?|mn)\\b`));
  if (minutes) return toNumber(minutes[1]);
  const seconds = text.match(new RegExp(`${numberPattern}\\s*(?:s|sec|secondes?)\\b`));
  if (seconds) return Math.max(1, Math.round(toNumber(seconds[1]))) / 60;
  return null;
};

export type CookingCommand =
  | { type: 'next' } | { type: 'previous' } | { type: 'repeat' } | { type: 'where' } | { type: 'goto'; step: number }
  | { type: 'timer'; minutes: number | null } | { type: 'timer_left' } | { type: 'stop_timer' }
  | { type: 'how_much'; ingredient: string } | { type: 'ingredients' } | { type: 'quiet' } | { type: 'finish' };

/** Reconnaît une commande dans une phrase parlée, ou null si ce n'en est pas une. */
export const parseCookingCommand = (raw: string): CookingCommand | null => {
  const text = plain(raw);
  if (!text) return null;
  if (/\b(minuteur|chrono|timer|minuterie)\b/.test(text)) {
    if (/\b(arrete|stop|annule|coupe)\b/.test(text)) return { type: 'stop_timer' };
    if (/\b(reste|combien de temps|ou en est)\b/.test(text)) return { type: 'timer_left' };
    return { type: 'timer', minutes: stepDurationMinutes(text) };
  }
  if (/\b(combien de temps reste|il reste combien)\b/.test(text)) return { type: 'timer_left' };
  const howMuch = text.match(/\b(?:combien|quelle quantite)\s+(?:de |d |du |des |de la |de l )?(?:faut il |il faut |je mets |j en mets |mettre )?(?:de |d |du |des |de la |de l )?(.+?)\s*(?:\?|il faut|faut il|je mets|$)/);
  if (howMuch && howMuch[1] && !/\b(temps|etape)\b/.test(howMuch[1])) return { type: 'how_much', ingredient: howMuch[1].trim() };
  if (/\b(ingredients|qu est ce qu il faut|liste)\b/.test(text)) return { type: 'ingredients' };
  const goto = text.match(new RegExp(`\\betape\\s*(?:numero\\s*)?${numberPattern}\\b`));
  if (goto && !/\b(quelle|ou)\b/.test(text)) return { type: 'goto', step: Math.round(toNumber(goto[1])) };
  if (/\b(suivant|suivante|continue|continuer|avance|c est fait|ok c est bon|j ai fini l etape|apres|prochaine)\b/.test(text)) return { type: 'next' };
  if (/\b(precedent|precedente|retour|reviens|recule|avant)\b/.test(text)) return { type: 'previous' };
  if (/\b(repete|repeter|relis|redis|encore|pardon|j ai pas compris)\b/.test(text)) return { type: 'repeat' };
  if (/\b(ou j en suis|quelle etape|ou en suis je|on en est ou)\b/.test(text)) return { type: 'where' };
  if (/\b(tais toi|silence|chut|stop|pause|arrete de parler)\b/.test(text)) return { type: 'quiet' };
  if (/\b(termine|terminer|c est pret|on a fini|recapitulatif|bon appetit)\b/.test(text)) return { type: 'finish' };
  return null;
};

const toUnitAmount = (quantity: number, fromUnit: string | undefined, toUnit: string) => {
  const from = normalizeIngredient(fromUnit ?? '');
  const to = normalizeIngredient(toUnit);
  if (!from || from === to) return quantity;
  const mass: Record<string, number> = { kg: 1000, g: 1, gramme: 1, grammes: 1 };
  const volume: Record<string, number> = { l: 1000, litre: 1000, litres: 1000, cl: 10, ml: 1 };
  if (mass[from] && mass[to]) return quantity * mass[from] / mass[to];
  if (volume[from] && volume[to]) return quantity * volume[from] / volume[to];
  return null;
};

/** Quantités consommées pré-remplies d'après la recette : il n'y a plus qu'à valider. */
export const defaultConsumptions = (recipe: ImportedRecipe | undefined, servings: number | undefined, foods: FoodItem[]) => {
  const result: Record<string, number> = {};
  if (!recipe) return result;
  const factor = (servings || recipe.baseServings || 1) / (recipe.baseServings || 1);
  recipe.ingredients.forEach((ingredient) => {
    if (!ingredient.quantity) return;
    const food = foods.find((item) => item.quantity > 0 && !(item.id in result) && compatibleFood(ingredient.name, item.name));
    if (!food) return;
    const amount = toUnitAmount(ingredient.quantity * factor, ingredient.unit, food.unit);
    if (amount === null) return;
    result[food.id] = Math.round(Math.min(food.quantity, amount) * 1000) / 1000;
  });
  return result;
};

const formatAmount = (quantity: number | undefined, unit: string | undefined, factor: number) => {
  if (!quantity) return '';
  const value = Math.round(quantity * factor * 100) / 100;
  return `${String(value).replace('.', ',')}${unit && unit !== 'pièce' ? ` ${unit}` : ''}`;
};

/** Réponse parlée à « combien de farine ? ». */
export const ingredientAnswer = (query: string, recipe: ImportedRecipe | undefined, servings?: number) => {
  if (!recipe) return 'Je n’ai pas la liste des ingrédients de ce plat.';
  const factor = (servings || recipe.baseServings || 1) / (recipe.baseServings || 1);
  const found = recipe.ingredients.find((ingredient) => compatibleFood(query, ingredient.name) || compatibleFood(ingredient.name, query));
  if (!found) return `Je ne trouve pas ${query} dans cette recette.`;
  const amount = formatAmount(found.quantity, found.unit, factor);
  return amount ? `${amount} de ${found.name}.` : `${found.name} : la recette ne précise pas la quantité.`;
};

export const ingredientsSpoken = (recipe: ImportedRecipe | undefined, servings?: number) => {
  if (!recipe) return 'Je n’ai pas la liste des ingrédients.';
  const factor = (servings || recipe.baseServings || 1) / (recipe.baseServings || 1);
  return `Il faut : ${recipe.ingredients.map((item) => [formatAmount(item.quantity, item.unit, factor), item.name].filter(Boolean).join(' ')).join(', ')}.`;
};

export const formatRemaining = (ms: number) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
};
