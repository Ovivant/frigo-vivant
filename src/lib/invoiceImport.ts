import { parseTicketText, type ParsedTicketItem } from './ticketParser';

export interface InvoiceReadResult {
  text: string;
  previewText: string;
  isReadable: boolean;
  sourceKind: 'text' | 'pdf-text' | 'pdf-scan' | 'image' | 'unknown';
  warning?: string;
}

type StoreWebsiteConfig = {
  storePattern: RegExp;
  storeName: string;
  searchUrl: (query: string) => string;
};

const storeWebsites: StoreWebsiteConfig[] = [
  {
    storePattern: /fourche/i,
    storeName: 'La Fourche',
    searchUrl: (query) => `https://lafourche.fr/search?q=${encodeURIComponent(query)}`,
  },
  {
    storePattern: /biocoop/i,
    storeName: 'Biocoop',
    searchUrl: (query) => `https://www.biocoop.fr/recherche?text=${encodeURIComponent(query)}`,
  },
  {
    storePattern: /super\s*u|systeme\s*u|système\s*u/i,
    storeName: 'Super U',
    searchUrl: (query) => `https://www.coursesu.com/recherche?text=${encodeURIComponent(query)}`,
  },
  {
    storePattern: /lidl/i,
    storeName: 'Lidl',
    searchUrl: (query) => `https://www.lidl.fr/search?query=${encodeURIComponent(query)}`,
  },
];

const detectStoreFromText = (text: string, fallbackStore = '') => {
  const match = storeWebsites.find((store) => store.storePattern.test(text));
  if (match) return match.storeName;
  if (/rayols|fermes des rayols|aux fermes/i.test(text)) return 'Les Rayols';
  return fallbackStore;
};

const cleanInvoiceText = (text: string) =>
  text
    .replace(/\u0000/g, ' ')
    .replace(/\\r/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/[^\S\r\n]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

const decodeLatin1 = (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer);
  let output = '';
  const chunkSize = 8192;

  for (let index = 0; index < bytes.length; index += chunkSize) {
    output += String.fromCharCode(...bytes.slice(index, index + chunkSize));
  }

  return output;
};

const decodePdfString = (value: string) =>
  value
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/\\\d{1,3}/g, ' ')
    .trim();

const decodePdfHexString = (value: string) => {
  const normalized = value.replace(/\s+/g, '');
  if (normalized.length < 4 || normalized.length % 2 !== 0) return '';

  const bytes = normalized.match(/.{2}/g)?.map((hex) => Number.parseInt(hex, 16)) ?? [];
  if (!bytes.length || bytes.some((byte) => !Number.isFinite(byte))) return '';

  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    const chars: string[] = [];
    for (let index = 2; index < bytes.length - 1; index += 2) {
      chars.push(String.fromCharCode(bytes[index] * 256 + bytes[index + 1]));
    }
    return chars.join('').trim();
  }

  return String.fromCharCode(...bytes).trim();
};

const extractPdfText = (buffer: ArrayBuffer) => {
  const raw = decodeLatin1(buffer);
  const textParts: string[] = [];

  for (const match of raw.matchAll(/\((?:\\.|[^\\)]){2,}\)\s*Tj/g)) {
    textParts.push(decodePdfString(match[0].replace(/\)\s*Tj$/, '').slice(1)));
  }

  for (const match of raw.matchAll(/\[(.*?)\]\s*TJ/gs)) {
    for (const stringMatch of match[1].matchAll(/\((?:\\.|[^\\)]){2,}\)/g)) {
      textParts.push(decodePdfString(stringMatch[0].slice(1, -1)));
    }
    for (const hexMatch of match[1].matchAll(/<([0-9a-fA-F\s]{4,})>/g)) {
      textParts.push(decodePdfHexString(hexMatch[1]));
    }
  }

  for (const match of raw.matchAll(/<([0-9a-fA-F\s]{8,})>\s*Tj/g)) {
    textParts.push(decodePdfHexString(match[1]));
  }

  return cleanInvoiceText(textParts.join('\n'));
};

const getReadableQuality = (text: string) => {
  const visible = text.replace(/\s/g, '');
  if (visible.length < 20) return 0;

  const lettersAndNumbers = visible.match(/[a-zA-ZÀ-ÿ0-9€.,:%/-]/g)?.length ?? 0;
  const replacementChars = visible.match(/[�]/g)?.length ?? 0;
  const productLikeLines = text
    .split('\n')
    .filter((line) => /[a-zA-ZÀ-ÿ]{3,}/.test(line) && /(\d+[,.]\d+|\d+\s*(kg|g|l|ml)|€)/i.test(line)).length;

  return lettersAndNumbers / visible.length - replacementChars / Math.max(visible.length, 1) + Math.min(productLikeLines / 12, 0.25);
};

const buildPreview = (text: string) => cleanInvoiceText(text).split('\n').slice(0, 80).join('\n');

export const readInvoiceFile = async (file: File): Promise<InvoiceReadResult> => {
  const lowerName = file.name.toLowerCase();

  if (file.type.startsWith('image/')) {
    return {
      text: '',
      previewText: '',
      isReadable: false,
      sourceKind: 'image',
      warning: 'Cette facture est une image. Utilise plutôt “Scanner un ticket” pour lancer l’OCR local, ou exporte la facture en texte/CSV.',
    };
  }

  if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
    const buffer = await file.arrayBuffer();
    const text = extractPdfText(buffer);
    const quality = getReadableQuality(text);

    if (quality < 0.45) {
      return {
        text: '',
        previewText: text || '',
        isReadable: false,
        sourceKind: 'pdf-scan',
        warning: 'Ce PDF ne contient pas assez de texte lisible. C’est probablement un PDF scanné ou compressé. L’import automatique est bloqué pour éviter les faux produits.',
      };
    }

    return {
      text,
      previewText: buildPreview(text),
      isReadable: true,
      sourceKind: 'pdf-text',
    };
  }

  const text = cleanInvoiceText(await file.text());
  const quality = getReadableQuality(text);

  if (quality < 0.35) {
    return {
      text: '',
      previewText: buildPreview(text),
      isReadable: false,
      sourceKind: lowerName.endsWith('.txt') || lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') ? 'text' : 'unknown',
      warning: 'Le fichier est trop peu lisible pour être importé automatiquement. Vérifie qu’il s’agit d’un export texte ou CSV.',
    };
  }

  return {
    text,
    previewText: buildPreview(text),
    isReadable: true,
    sourceKind: 'text',
  };
};

export const readInvoiceFileText = async (file: File) => {
  const result = await readInvoiceFile(file);
  return result.text;
};

export const parseInvoiceText = (text: string, fallbackStore = '') => {
  const store = detectStoreFromText(text, fallbackStore);
  return parseTicketText(text, store).map((item) => ({
    ...item,
    store: item.store || store,
    notes: item.notes.replace('Import ticket.', 'Import facture.'),
  }));
};

const inferFromPageText = (item: ParsedTicketItem, pageText: string): Partial<ParsedTicketItem> => {
  const lowerPage = pageText.toLowerCase();
  const completion: Partial<ParsedTicketItem> = {};

  if (!item.isOrganic && /\b bio\b|\bab\b|agriculture biologique/i.test(pageText)) {
    completion.isOrganic = true;
  }

  if (!item.hasGluten && /blé|ble|épeautre|epeautre|gluten|pain|pâtes|pates/i.test(pageText)) {
    completion.hasGluten = true;
  }

  if (item.category === 'Autre' || item.category === 'Fruits & légumes') {
    if (/tofu|lentille|pois chiche|œuf|oeuf|poisson|poulet/i.test(pageText)) completion.category = 'Protéines';
    if (/fromage|yaourt|lait|crème|creme/i.test(pageText)) completion.category = 'Frais';
    if (/riz|pâtes|pates|pain|farine|conserve|bocal|céréale|cereale/i.test(pageText)) completion.category = 'Épicerie sèche';
  }

  if (!item.pricePerUnit) {
    const pricePerKg = pageText.match(/(\d+(?:[,.]\d+)?)\s*€\s*\/\s*kg/i)?.[1];
    const value = pricePerKg ? Number(pricePerKg.replace(',', '.')) : undefined;
    if (Number.isFinite(value)) {
      completion.pricePerUnit = value;
      completion.pricePerUnitKind = 'ticket';
    }
  }

  if (lowerPage.includes(item.name.toLowerCase().slice(0, 12))) {
    completion.notes = `${item.notes} Vérifié sur le site du magasin.`;
  }

  return completion;
};

export const verifyInvoiceItemsOnline = async (items: ParsedTicketItem[]) => {
  const enriched: ParsedTicketItem[] = [];
  const messages: string[] = [];

  for (const item of items) {
    const website = storeWebsites.find((store) => store.storePattern.test(item.store));
    const searchUrl = website?.searchUrl(item.name);

    if (!website || !searchUrl) {
      enriched.push({
        ...item,
        notes: `${item.notes} Vérification site non configurée pour ce magasin.`,
      });
      continue;
    }

    try {
      const response = await fetch(searchUrl, { method: 'GET' });
      const pageText = await response.text();
      const completion = inferFromPageText(item, pageText);
      enriched.push({
        ...item,
        ...completion,
        notes: completion.notes ?? `${item.notes} Site consulté, aucune donnée manquante évidente trouvée.`,
      });
    } catch {
      enriched.push({
        ...item,
        notes: `${item.notes} Vérification automatique bloquée par le site. Recherche : ${searchUrl}`,
      });
      messages.push(`${item.name} : vérification automatique bloquée, lien de recherche conservé.`);
    }
  }

  return {
    items: enriched,
    message: messages.length
      ? messages.slice(0, 3).join(' ')
      : 'Vérification terminée quand le site autorise la consultation depuis l’app.',
  };
};
