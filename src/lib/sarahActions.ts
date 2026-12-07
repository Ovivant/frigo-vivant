import type { AppData, ConsumptionHistoryItem, FoodItem, ImportedRecipe, MealPlanItem, MealSlotId, ShoppingItem } from '../types';
import type { SarahAction, SarahItem } from './sarahActionSchema';
import { inferFoodCategory } from './foodExpiration';
import { newId } from './format';
import { isRecipeReady } from './health';
import { schedulePlanItem } from './mealRhythm';
import { localIsoDate } from './nextMeal';
import { compatibleFood, normalizeIngredient, rebuildRecipeShopping } from './recipePlanning';

// Sarah agit sur les données par des actions simples, appliquées localement,
// réversibles d'un geste (Annuler). L'IA ne fait que proposer ces actions ;
// sans IA, un analyseur local reconnaît les phrases courantes.

export { sanitizeActions } from './sarahActionSchema';
export type { SarahAction, SarahItem } from './sarahActionSchema';

// ---------- Analyse locale des phrases courantes ----------

const numberWords: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, douze: 12, demi: 0.5, 'une demi': 0.5 };
const unitWords: Array<[RegExp, string]> = [
  [/^(kg|kilos?|kilogrammes?)$/, 'kg'], [/^(g|grammes?)$/, 'g'], [/^(l|litres?)$/, 'l'], [/^(cl|centilitres?)$/, 'cl'], [/^(ml|millilitres?)$/, 'ml'],
  [/^paquets?$/, 'paquet'], [/^(boites?|boîtes?)$/, 'boîte'], [/^bottes?$/, 'botte'], [/^sachets?$/, 'sachet'], [/^pots?$/, 'pot'],
  [/^tranches?$/, 'tranche'], [/^(pieces?|pièces?)$/, 'pièce'], [/^bouteilles?$/, 'bouteille'], [/^briques?$/, 'brique'], [/^barquettes?$/, 'barquette'],
];
const unitOf = (word: string) => unitWords.find(([pattern]) => pattern.test(word))?.[1];

const parseItem = (raw: string): SarahItem | null => {
  let text = raw.trim().replace(/[.!?]+$/, '').replace(/^(aussi|encore|puis)\s+/i, '').trim();
  if (!text) return null;
  let quantity: number | null = null;
  const numeric = text.match(/^(\d+(?:[.,]\d+)?)\s*/);
  if (numeric) {
    quantity = Number(numeric[1].replace(',', '.'));
    text = text.slice(numeric[0].length);
  } else {
    const word = text.match(/^(une demi|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|douze|demi)\s+/i);
    if (word) {
      quantity = numberWords[word[1].toLowerCase()];
      text = text.slice(word[0].length);
    }
  }
  let unit = '';
  const unitMatch = text.match(/^([a-zàâçéèêëîïôûùüÿœ]+)\s+(?:de\s+|d['’]\s*)/i);
  if (unitMatch && unitOf(unitMatch[1].toLowerCase())) {
    unit = unitOf(unitMatch[1].toLowerCase())!;
    text = text.slice(unitMatch[0].length);
  } else {
    const glued = text.match(/^(kg|g|l|cl|ml)\s+/i);
    if (glued && quantity !== null) { unit = glued[1].toLowerCase(); text = text.slice(glued[0].length).replace(/^(de\s+|d['’]\s*)/i, ''); }
  }
  text = text.replace(/^(?:(?:du|de la|des|de|le|la|les)\s+|(?:de l|d|l)['’]\s*)/i, '').trim();
  if (!text || text.length > 60) return null;
  return { name: text, quantity, unit };
};

const splitItems = (text: string) => text
  .split(/\s*(?:,|;|\bet puis\b|\bet\b|\bainsi que\b|\bplus\b)\s*/i)
  .map(parseItem)
  .filter((item): item is SarahItem => Boolean(item));

const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, ' ').replace(/\s+/g, ' ').trim();

const weekdayNames = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const resolveWhen = (text: string, now: Date): { date: string; slot: MealSlotId } | null => {
  const value = plain(text);
  const day = new Date(now);
  let found = false;
  if (/apres demain/.test(value)) { day.setDate(day.getDate() + 2); found = true; }
  else if (/demain/.test(value)) { day.setDate(day.getDate() + 1); found = true; }
  else if (/ce soir|ce midi|ce matin|aujourd hui/.test(value)) found = true;
  else {
    const index = weekdayNames.findIndex((name) => new RegExp(`\\b${name}\\b`).test(value));
    if (index >= 0) {
      const delta = (index - day.getDay() + 7) % 7 || 7;
      day.setDate(day.getDate() + delta);
      found = true;
    }
  }
  const slot: MealSlotId | null = /soir|diner/.test(value) ? 'dîner' : /midi|dejeuner/.test(value) ? 'déjeuner' : /matin|petit dej/.test(value) ? 'petit-déjeuner' : null;
  if (!found && !slot) return null;
  return { date: localIsoDate(day), slot: slot ?? (now.getHours() < 14 ? 'déjeuner' : 'dîner') };
};

const whenPhrase = /\s*(?:pour\s+)?(?:(?:ce|demain|apr[eè]s-demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?:\s+(?:soir|midi|matin))?|au (?:d[iî]ner|d[ée]jeuner|petit[- ]d[ée]jeuner)|aujourd['’]hui)\b.*$/i;

/** Comprend sans IA : « j'ai acheté 2 poireaux et du comté », « ajoute du lait aux courses »,
 * « j'ai fini les yaourts », « prévois un curry demain soir », « annule le dîner de ce soir ». */
export const parseSarahCommand = (input: string, now = new Date()): SarahAction[] | null => {
  const text = input.trim();
  const value = plain(text);
  if (!value) return null;

  const cancel = value.match(/^(annule|supprime|enleve)\s+(le\s+)?(repas|diner|dejeuner|petit dejeuner)/);
  if (cancel) {
    const when = resolveWhen(text, now);
    if (when) return [{ type: 'cancel_meal', ...when }];
  }

  const plan = text.match(/^(?:pr[ée]vois|planifie|programme|mets|on mange|je mange|je vais (?:manger|cuisiner)|je cuisine)\s+(?:moi\s+)?(?:un|une|des|du|de la|le|la|les)?\s*(.+)$/i);
  if (plan && !/(courses|liste|stock|frigo|placard|cong[ée]l)/i.test(text)) {
    const when = resolveWhen(text, now);
    const recipe = plan[1].replace(whenPhrase, '').trim();
    if (when && recipe) return [{ type: 'plan_meal', recipe, ...when }];
  }

  const shopping = text.match(/^(?:ajoute|mets|note|rajoute)\s+(.+?)\s+(?:à|a|aux|sur|dans)\s+(?:la\s+|ma\s+|mes\s+)?(?:liste(?:\s+de\s+courses)?|courses)\b/i)
    ?? text.match(/^(?:il (?:me )?faut|je dois|penser? à|pense à)\s+(?:acheter|racheter|prendre)\s+(.+)$/i)
    ?? text.match(/^(?:il n['’]y a plus|y a plus|plus)\s+(?:de\s+|d['’])(.+?)(?:\s*,?\s*ajoute.*)?$/i)
    ?? text.match(/^(?:à|a) acheter\s*:?\s*(.+)$/i);
  if (shopping) {
    const items = splitItems(shopping[1]);
    const consumedToo = /^(?:il n['’]y a plus|y a plus|plus)\b/i.test(text);
    if (items.length) return consumedToo ? [{ type: 'consume_stock', items }, { type: 'add_shopping', items: items.map((item) => ({ name: item.name })) }] : [{ type: 'add_shopping', items }];
  }

  const consume = text.match(/^(?:j['’]ai|on a)\s+(?:mang[ée]|utilis[ée]|fini|termin[ée]|consomm[ée]|jet[ée]|bu)\s+(.+)$/i);
  if (consume) {
    const items = splitItems(consume[1]);
    if (items.length) return [{ type: 'consume_stock', items }];
  }

  const bought = text.match(/^(?:j['’]ai|on a|je viens d['’])\s*(?:achet[ée]r?|pris|ramen[ée]|rapport[ée]|re[çc]u|eu)\s+(.+)$/i)
    ?? text.match(/^(?:ajoute|mets|range|rajoute)\s+(.+?)\s+(?:au|dans le|dans la|en|à la|au)\s+(?:stock|frigo|placard|cong[ée]lateur|cave|cellier)\b/i)
    ?? text.match(/^(?:ajoute|rajoute)\s+(.+)$/i);
  if (bought) {
    const items = splitItems(bought[1]);
    if (items.length) return [{ type: 'add_stock', items }];
  }
  return null;
};

// ---------- Application des actions ----------

const words = (value: string) => new Set(normalizeIngredient(value).split(' ').filter((word) => word.length > 2));
export const bestRecipeMatch = (query: string, recipes: ImportedRecipe[]) => {
  const target = words(query);
  if (!target.size) return undefined;
  let best: { recipe: ImportedRecipe; score: number } | undefined;
  recipes.forEach((recipe) => {
    const title = words(recipe.title);
    const shared = [...target].filter((word) => title.has(word)).length;
    const score = shared / target.size + (shared ? 0.1 * (shared / Math.max(title.size, 1)) : 0);
    if (shared && (!best || score > best.score)) best = { recipe, score };
  });
  return best && best.score >= 0.6 ? best.recipe : undefined;
};

const sameUnitQuantity = (food: FoodItem, item: SarahItem) => {
  if (!item.quantity) return null;
  if (!item.unit || normalizeIngredient(item.unit) === normalizeIngredient(food.unit)) return item.quantity;
  const g = (unit: string) => ({ kg: 1000, g: 1, l: 1000, cl: 10, ml: 1 } as Record<string, number>)[normalizeIngredient(unit)];
  const from = g(item.unit);
  const to = g(food.unit);
  return from && to && (['kg', 'g'].includes(normalizeIngredient(item.unit)) === ['kg', 'g'].includes(normalizeIngredient(food.unit))) ? item.quantity * from / to : null;
};

const fmt = (item: SarahItem) => `${item.quantity ? `${item.quantity}${item.unit ? ` ${item.unit}` : ''} ` : ''}${item.name}`;
const slotText: Record<MealSlotId, string> = { 'petit-déjeuner': 'petit-déjeuner', déjeuner: 'midi', collation: 'goûter', dîner: 'soir' };
const dateText = (date: string, now: Date) => {
  const today = localIsoDate(now);
  const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1);
  if (date === today) return 'aujourd’hui';
  if (date === localIsoDate(tomorrow)) return 'demain';
  return new Date(`${date}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' });
};

export interface ApplyDeps {
  recipes: ImportedRecipe[];
  makeFood: (item: SarahItem) => FoodItem;
  now?: Date;
}

/** Applique les actions et renvoie la nouvelle copie des données et un résumé lisible (et prononçable). */
export const applySarahActions = (data: AppData, actions: SarahAction[], deps: ApplyDeps) => {
  const now = deps.now ?? new Date();
  let next: AppData = { ...data };
  const lines: string[] = [];

  actions.forEach((action) => {
    if (action.type === 'add_stock') {
      const foods = action.items.map(deps.makeFood);
      // Ce qui vient d'être acheté sort de la liste de courses.
      const bought = new Set(action.items.map((item) => normalizeIngredient(item.name)));
      next = {
        ...next,
        foods: [...foods, ...next.foods],
        shoppingItems: next.shoppingItems.map((item) => !item.purchased && [...bought].some((name) => compatibleFood(name, item.name)) ? { ...item, purchased: true } : item),
      };
      lines.push(`Ajouté au stock : ${action.items.map(fmt).join(', ')}.`);
    }

    if (action.type === 'consume_stock') {
      const done: string[] = [];
      const unknown: string[] = [];
      const history: ConsumptionHistoryItem[] = [];
      let foods = [...next.foods];
      action.items.forEach((item) => {
        const food = foods.find((entry) => entry.quantity > 0 && compatibleFood(item.name, entry.name));
        if (!food) { unknown.push(item.name); return; }
        const used = Math.min(food.quantity, sameUnitQuantity(food, item) ?? food.quantity);
        const left = Math.round((food.quantity - used) * 1000) / 1000;
        foods = left > 0 ? foods.map((entry) => entry.id === food.id ? { ...entry, quantity: left, status: 'entamé' } : entry) : foods.filter((entry) => entry.id !== food.id);
        history.push({ id: newId('history'), foodName: food.name, category: food.category, quantity: used, unit: food.unit, action: 'consommé', owner: food.owner, happenedAt: now.toISOString(), reason: 'Dit à Sarah' });
        done.push(left > 0 ? `${food.name} (reste ${left} ${food.unit})` : food.name);
      });
      next = { ...next, foods, consumptionHistory: [...history, ...next.consumptionHistory].slice(0, 80) };
      if (done.length) lines.push(`Retiré du stock : ${done.join(', ')}.`);
      if (unknown.length) lines.push(`Je n’ai pas trouvé ${unknown.join(', ')} dans le stock.`);
    }

    if (action.type === 'add_shopping') {
      const existing = new Set(next.shoppingItems.filter((item) => !item.purchased).map((item) => normalizeIngredient(item.name)));
      const added: ShoppingItem[] = action.items
        .filter((item) => !existing.has(normalizeIngredient(item.name)))
        .map((item) => ({
          id: newId('shop'), name: item.name, category: inferFoodCategory(item.name), quantity: item.quantity ?? 1, unit: item.unit || 'article',
          priority: 'moyenne', suggestedStore: next.profile.favoriteStores[0] ?? '', organicRecommended: next.profile.preferences.organic,
          reason: 'Demandé à Sarah.', source: 'manuel', purchased: false, createdAt: now.toISOString(),
        }));
      next = { ...next, shoppingItems: [...next.shoppingItems, ...added] };
      lines.push(added.length ? `Ajouté aux courses : ${added.map((item) => item.name).join(', ')}.` : 'C’était déjà sur la liste de courses.');
    }

    if (action.type === 'mark_purchased') {
      const checked: string[] = [];
      next = {
        ...next,
        shoppingItems: next.shoppingItems.map((item) => {
          if (item.purchased || !action.names.some((name) => compatibleFood(name, item.name))) return item;
          checked.push(item.name);
          return { ...item, purchased: true };
        }),
      };
      lines.push(checked.length ? `Coché dans les courses : ${checked.join(', ')}.` : 'Je n’ai trouvé aucun de ces articles dans la liste.');
    }

    if (action.type === 'plan_meal') {
      const recipe = bestRecipeMatch(action.recipe, deps.recipes.filter((entry) => isRecipeReady(entry, next.profile)));
      const title = recipe?.title ?? action.recipe.charAt(0).toUpperCase() + action.recipe.slice(1);
      const item: MealPlanItem = schedulePlanItem({
        id: newId('meal'), mealType: action.slot, title, plannedFor: action.date, foodItemIds: [], notes: 'Prévu avec Sarah.',
        recipeId: recipe?.id, servings: recipe?.baseServings, source: recipe ? 'recette' : 'suggestion',
      }, next.profile);
      const mealPlan = [item, ...next.mealPlan.filter((entry) => entry.cookedAt || entry.plannedFor !== action.date || entry.mealType !== action.slot)];
      next = { ...next, mealPlan };
      lines.push(`Prévu ${dateText(action.date, now)} ${slotText[action.slot]} : ${title}${recipe ? '' : ' (sans fiche recette)'}.`);
    }

    if (action.type === 'cancel_meal') {
      const before = next.mealPlan.length;
      next = { ...next, mealPlan: next.mealPlan.filter((entry) => entry.cookedAt || entry.plannedFor !== action.date || entry.mealType !== action.slot) };
      lines.push(next.mealPlan.length < before ? `Repas de ${dateText(action.date, now)} ${slotText[action.slot]} retiré.` : 'Aucun repas n’était prévu à ce moment-là.');
    }
  });

  next = { ...next, shoppingItems: rebuildRecipeShopping(next.shoppingItems, next.mealPlan, next.importedRecipes, next.foods, next.profile) };
  return { data: next, summary: lines.join(' ') };
};
