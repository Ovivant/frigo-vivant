import type { FoodCategory } from '../types';
import { isoInDays } from './date';
import type { ParsedTicketItem } from './ticketParser';
import { getCurrentSession } from './supabaseClient';

interface AiTicketItem {
  name: string;
  quantity?: number;
  unit?: string;
  purchasePrice?: number;
  pricePerUnit?: number;
  isOrganic?: boolean;
  hasGluten?: boolean;
  category?: FoodCategory;
  storageHint?: string;
  store?: string;
  rawLine?: string;
}

interface AnalyzeTicketResponse {
  items?: AiTicketItem[];
  message?: string;
  error?: string;
}

const allowedCategories: FoodCategory[] = ['Fruits & légumes', 'Frais', 'Épicerie sèche', 'Protéines', 'Surgelé', 'Autre'];

const normalizeCategory = (value?: string): FoodCategory =>
  allowedCategories.includes(value as FoodCategory) ? (value as FoodCategory) : 'Autre';

const ticketItemsFromResponse = (payload: AnalyzeTicketResponse, fallbackStore: string) => {
  const items: ParsedTicketItem[] = (payload.items ?? [])
    .filter((item) => item.name?.trim())
    .map((item, index) => {
      const category = normalizeCategory(item.category);
      const quantity = typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 0;
      const unit = item.unit?.trim() || '';
      const hasGluten = Boolean(item.hasGluten);

      return {
        id: `ticket-ai-${Date.now()}-${index}`,
        rawLine: item.rawLine || item.name,
        name: item.name.trim(),
        category,
        quantity,
        unit,
        purchasePrice: typeof item.purchasePrice === 'number' ? item.purchasePrice : undefined,
        pricePerUnit: typeof item.pricePerUnit === 'number' ? item.pricePerUnit : undefined,
        pricePerUnitKind: typeof item.pricePerUnit === 'number' ? 'ticket' : undefined,
        isOrganic: Boolean(item.isOrganic),
        hasGluten,
        storageHint: item.storageHint || (category === 'Épicerie sèche' ? 'placards' : 'frigo'),
        store: item.store || fallbackStore,
        expirationDate: isoInDays(category === 'Épicerie sèche' ? 365 : 6),
        dateType: category === 'Épicerie sèche' ? 'DDM' : 'DLC',
        notes: hasGluten ? 'Gluten à limiter. Date estimée, à vérifier. Analyse IA ticket.' : 'Date estimée, à vérifier. Analyse IA ticket.',
      };
    });

  return {
    items,
    message: payload.message || `${items.length} produit(s) analysé(s).`,
  };
};

export const analyzeTicketWithAi = async (text: string, fallbackStore = '') => {
  const session = await getCurrentSession();
  if (!session?.access_token) throw new Error('Connecte-toi à ton compte pour utiliser l’analyse IA.');
  const response = await fetch('/.netlify/functions/analyze-ticket', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ text }) });
  const payload = (await response.json()) as AnalyzeTicketResponse;
  if (!response.ok) throw new Error(payload.error || 'Analyse IA impossible.');
  return ticketItemsFromResponse(payload, fallbackStore);
};

const analyzePhoto = async (file: File, kind?: 'recipe') => {
  const session = await getCurrentSession();
  if (!session?.access_token) throw new Error('Connecte-toi à ton compte avant d’utiliser l’analyse photo.');
  const url = URL.createObjectURL(file);
  let imageData: string;
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 3000 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo illisible.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    imageData = canvas.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
  if (imageData.length > 4500000) throw new Error('Photo trop volumineuse. Recadre-la ou utilise plusieurs photos.');
  const response = await fetch('/.netlify/functions/analyze-ticket-image', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ image: imageData, kind }) });
  const payload = (await response.json()) as AnalyzeTicketResponse & { text?: string };
  if (!response.ok) throw new Error(payload.error || 'Analyse photo impossible.');
  return payload;
};

export const transcribeRecipePhoto = async (file: File) => {
  const payload = await analyzePhoto(file, 'recipe');
  if (!payload.text?.trim()) throw new Error('Aucun texte de recette lisible.');
  return payload.text;
};

export const analyzeTicketPhoto = async (file: File, fallbackStore = '') => {
  const payload = await analyzePhoto(file);
  return ticketItemsFromResponse(payload, fallbackStore);
};
