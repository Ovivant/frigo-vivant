import { Camera, CheckCircle2, ClipboardCopy, ExternalLink, FileText, Loader2, Plus, RefreshCcw, Share2, ShoppingBag, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FoodCategory, FoodItem, GroceryStore, OpeningTimeRange, PurchaseHistoryEntry, ShoppingItem, StorageLocation, StorePriceRecord, UserProfile, Weekday } from '../types';
import { formatCurrency, formatDecimal, newId, parseFrenchDecimal } from '../lib/format';
import { isoInDays } from '../lib/date';
import { EmptyState } from '../components/EmptyState';
import { ShoppingRun } from '../components/ShoppingRun';
import { Toast } from '../components/Toast';
import { getNextOpening, isFrenchPublicHoliday, isStoreOpen, weekdayLabels } from '../lib/stores';
import { parseInvoiceText, readInvoiceFile, verifyInvoiceItemsOnline } from '../lib/invoiceImport';
import { recognizeTicketImage, type OcrMode } from '../lib/ocr';
import { analyzeTicketPhoto, analyzeTicketWithAi } from '../lib/ticketAi';
import { parseTicketText, type ParsedTicketItem } from '../lib/ticketParser';
import { quantityCoversShopping, suggestTicketMatches, type TicketMatches } from '../lib/ticketMatching';
import { ticketAlreadyImported, ticketFileFingerprint } from '../lib/ticketFingerprint';
import { cropTicketImage, fullImageCrop, type ImageCrop } from '../lib/imageCrop';

const categories: FoodCategory[] = ['Fruits & légumes', 'Frais', 'Épicerie sèche', 'Condiments & essentiels', 'Protéines', 'Surgelé', 'Autre'];
const priorityOrder = { haute: 0, moyenne: 1, douce: 2 };
const weekdayOrder: Weekday[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const parseHoursInput = (value: string): OpeningTimeRange[] =>
  value.split('/').map((part) => part.trim()).filter(Boolean)
    .map((part) => { const [open, close] = part.split('-').map((item) => item.trim()); return open && close ? { open, close } : undefined; })
    .filter(Boolean) as OpeningTimeRange[];

const getStoreStatusLabel = (store: GroceryStore, now: Date, isHoliday: boolean): { label: string; isOpen: boolean } => {
  const hasHours = weekdayOrder.some((day) => store.openingHours[day]?.length);
  if (!hasHours) return { label: 'Horaires à renseigner', isOpen: false };
  if (isHoliday) return { label: 'Jour férié : vérifier', isOpen: false };
  const open = isStoreOpen(store, now);
  if (open) {
    // Calculate closing time
    const weekdays: Weekday[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const ranges = store.openingHours[weekdays[now.getDay()]] ?? [];
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const currentRange = ranges.find((r) => {
      const [oh, om] = r.open.split(':').map(Number);
      const [ch, cm] = r.close.split(':').map(Number);
      return nowMinutes >= oh * 60 + om && nowMinutes < ch * 60 + cm;
    });
    if (currentRange) {
      const [ch, cm] = currentRange.close.split(':').map(Number);
      const minutesLeft = ch * 60 + cm - nowMinutes;
      if (minutesLeft <= 60) return { label: `Ferme dans ${minutesLeft} min`, isOpen: true };
    }
    return { label: 'Ouvert', isOpen: true };
  }
  const next = getNextOpening(store, now);
  return { label: next !== 'non renseignée' ? `Ouvre ${next}` : 'Fermé', isOpen: false };
};

const detectStoreFromTicket = (text: string, stores: GroceryStore[]): GroceryStore | undefined => {
  const upper = text.toUpperCase();
  for (const store of stores) {
    for (const alias of store.aliases ?? []) {
      if (upper.includes(alias.toUpperCase())) return store;
    }
  }
  return undefined;
};

const getOcrQualityCue = (text: string) => {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const productLikeLines = lines.filter((line) => /[a-zA-ZÀ-ÿ]{3,}/.test(line) && /(\d+[,.]\d+|\d+\s*(kg|g|l|ml)|€|prix)/i.test(line));
  const weirdChars = (text.match(/[�$@#{}[\]|~^<>]/g) ?? []).length;

  if (!text.trim()) return 'Aucun texte lisible';
  if (productLikeLines.length >= 4 && weirdChars < 8) return 'Lecture exploitable';
  if (productLikeLines.length >= 2) return 'Lecture à vérifier';
  return 'Lecture faible : corrige le texte ou relance en mode renforcé';
};

interface ShoppingPageProps {
  profile: UserProfile;
  foods: FoodItem[];
  locations: StorageLocation[];
  items: ShoppingItem[];
  stores: GroceryStore[];
  storePriceRecords: StorePriceRecord[];
  onTogglePurchased: (id: string) => void;
  onAddManualItem: (name: string, category: FoodCategory) => void;
  onAddPurchasedToInventory: () => void;
  onUpdateStoreHours: (storeId: string, day: Weekday, ranges: OpeningTimeRange[]) => void;
  onImportTicketItems: (items: ParsedTicketItem[], matches?: TicketMatches, fingerprint?: string) => void;
  onUpdateShoppingItemStore: (itemId: string, storeName: string) => void;
  onUpdateShoppingItem: (itemId: string, patch: Partial<Pick<ShoppingItem, 'name' | 'quantity' | 'unit' | 'category'>>) => void;
  onRemoveShoppingItem: (itemId: string) => void;
  purchaseHistory: PurchaseHistoryEntry[];
  onReusePurchaseList: (entry: PurchaseHistoryEntry) => void;
}

interface ItemDraft {
  name: string;
  quantity: string;
  unit: string;
  category: FoodCategory;
}

export function ShoppingPage({
  profile,
  foods,
  locations,
  items,
  stores,
  storePriceRecords,
  onTogglePurchased,
  onAddManualItem,
  onAddPurchasedToInventory,
  onUpdateStoreHours,
  onImportTicketItems,
  onUpdateShoppingItemStore,
  onUpdateShoppingItem,
  onRemoveShoppingItem,
  purchaseHistory,
  onReusePurchaseList,
}: ShoppingPageProps) {
  const [name, setName] = useState('');
  const [listMode, setListMode] = useState<'detail' | 'course'>('detail');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ItemDraft | null>(null);
  const [category, setCategory] = useState<FoodCategory>('Fruits & légumes');
  const [copied, setCopied] = useState(false);
  const [ticketText, setTicketText] = useState('');
  const [ticketItems, setTicketItems] = useState<ParsedTicketItem[]>([]);
  const [ticketMatches, setTicketMatches] = useState<TicketMatches>({});
  const [ticketReviewed, setTicketReviewed] = useState(false);
  const [ticketFingerprint, setTicketFingerprint] = useState<string>();
  const [scanMessage, setScanMessage] = useState('');
  const [isTicketPanelOpen, setIsTicketPanelOpen] = useState(false);
  const [documentMode, setDocumentMode] = useState<'ticket' | 'facture'>('ticket');
  const [isVerifyingInvoice, setIsVerifyingInvoice] = useState(false);
  const [isScanningImage, setIsScanningImage] = useState(false);
  const [isAnalyzingTicket, setIsAnalyzingTicket] = useState(false);
  const [photoConsent, setPhotoConsent] = useState(false);
  const [ocrMode, setOcrMode] = useState<OcrMode>('normal');
  const [ocrPreviewUrl, setOcrPreviewUrl] = useState('');
  const [ocrQualityCue, setOcrQualityCue] = useState('');
  const [lastTicketFile, setLastTicketFile] = useState<File | null>(null);
  const [originalTicketFile, setOriginalTicketFile] = useState<File | null>(null);
  const [crop, setCrop] = useState<ImageCrop>(fullImageCrop);
  const [invoiceWarning, setInvoiceWarning] = useState('');
  const [invoicePreview, setInvoicePreview] = useState('');
  const [detectedStore, setDetectedStore] = useState<GroceryStore | undefined>();
  const [storePickerItemId, setStorePickerItemId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const invoiceFileInputRef = useRef<HTMLInputElement>(null);
  const uncheckedCount = items.filter((item) => !item.purchased).length;
  const purchasedCount = items.filter((item) => item.purchased).length;
  const recipeItems = items.filter((item) => item.source === 'recette' && !item.purchased);
  const plannedRecipeCount = new Set(recipeItems.flatMap((item) => item.recipeIds ?? [])).size;
  const inventoryNames = useMemo(() => new Set(foods.map((food) => food.name.toLowerCase())), [foods]);
  const now = new Date();
  const isHoliday = isFrenchPublicHoliday(now);
  const activeStores = useMemo(() => stores.filter((s) => s.isActive !== false), [stores]);
  const favoriteStores = useMemo(() => activeStores.filter((s) => s.isFavorite), [activeStores]);
  const resolveStorage = (hint: string) => {
    const value = hint.trim().toLocaleLowerCase('fr-FR');
    if (!value) return undefined;
    return locations.find((location) => location.id === hint) ?? locations.find((location) => location.visible && location.name.toLocaleLowerCase('fr-FR').includes(value));
  };

  useEffect(() => () => {
    if (ocrPreviewUrl) URL.revokeObjectURL(ocrPreviewUrl);
  }, [ocrPreviewUrl]);

  useEffect(() => { setTicketReviewed(false); }, [ticketItems, ticketMatches]);

  // Best price lookup
  const getBestPrice = (productName: string): { store: string; price: number; date: string } | null => {
    const normalName = productName.toLowerCase().trim();
    const records = storePriceRecords.filter((r) => r.productName.toLowerCase().trim() === normalName || r.normalizedProductName?.toLowerCase().trim() === normalName);
    if (!records.length) return null;
    const best = records.reduce((a, b) => (a.pricePerUnit < b.pricePerUnit ? a : b));
    return { store: best.store, price: best.pricePerUnit, date: best.purchaseDate };
  };

  const shoppingListText = items
    .filter((item) => !item.purchased)
    .map((item) => `- ${item.name} (${item.quantity} ${item.unit}) · ${item.suggestedStore || profile.favoriteStores[0] || 'magasin à choisir'}`)
    .join('\n');

  const copyText = async (text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }

      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.append(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      textarea.remove();
      return copied;
    } catch {
      return false;
    }
  };

  const copyShoppingList = async () => {
    const copiedList = await copyText(shoppingListText || 'Liste de courses vide.');
    setCopied(copiedList);
    setToast(copiedList ? 'Liste copiée' : 'Copie impossible sur cet appareil');
    if (copiedList) window.setTimeout(() => setCopied(false), 1600);
  };

  const shareShoppingList = async () => {
    const text = shoppingListText || 'Liste de courses vide.';
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Liste de courses - Frigo Vivant', text });
        setToast('Liste partagée');
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }

    await copyShoppingList();
  };

  const parseTicket = (text: string, mode = documentMode) => {
    setTicketReviewed(false);
    const detected = detectStoreFromTicket(text, stores);
    setDetectedStore(detected);
    const fallbackStore = detected?.shortName ?? profile.favoriteStores[0] ?? '';
    const parsed = mode === 'facture' ? parseInvoiceText(text, fallbackStore) : parseTicketText(text, fallbackStore);
    if (detected) {
      parsed.forEach((item) => { item.store = detected.shortName; item.storeId = detected.id; });
    }
    const lineCount = text.match(/nombre\s+de\s+lignes\s*:\s*(\d+)/i);
    const countWarning = lineCount && Number(lineCount[1]) !== parsed.length ? ` Attention : le ticket indique ${lineCount[1]} lignes ; ${parsed.length} produits ont été proposés. Compare avec la photo avant validation.` : '';
    setTicketItems(parsed);
    setTicketMatches(suggestTicketMatches(parsed, items));
    setScanMessage(
      (parsed.length ? `${parsed.length} produit${parsed.length > 1 ? 's' : ''} détecté${parsed.length > 1 ? 's' : ''}.` : 'Aucun produit détecté.') +
      (detected ? ` Magasin détecté : ${detected.shortName}.` : '') + countWarning,
    );
  };

  const scanTicketImage = async (file: File, mode: OcrMode = ocrMode, original: File = file) => {
    setDocumentMode('ticket');
    setTicketItems([]);
    setTicketMatches({});
    setTicketText('');
    setTicketReviewed(false);
    setTicketFingerprint(undefined);
    setInvoiceWarning('');
    setInvoicePreview('');
    setLastTicketFile(file);
    setOriginalTicketFile(original);
    setPhotoConsent(false);
    setOcrMode(mode);
    setOcrQualityCue('');
    setOcrPreviewUrl(URL.createObjectURL(original));
    setIsTicketPanelOpen(true);
    setIsScanningImage(true);
    setScanMessage(mode === 'renforce' ? 'Analyse renforcée de la photo du ticket...' : 'Analyse de la photo du ticket...');

    try {
      const fingerprint = await ticketFileFingerprint(original);
      setTicketFingerprint(fingerprint);
      if (ticketAlreadyImported(fingerprint, purchaseHistory)) {
        setScanMessage('Cette photo de ticket a déjà été importée. Aucun produit ne sera ajouté une seconde fois.');
        return;
      }
      const text = await recognizeTicketImage(file, (p) => {
        setScanMessage(p.progress > 0 ? `${p.status} ${Math.round(p.progress * 100)} %` : p.status);
      }, { mode });
      if (!text) {
        setScanMessage('Aucun texte lisible sur cette photo. Reprends la photo bien à plat, ou saisis le texte ci-dessous.');
        return;
      }
      setOcrQualityCue(getOcrQualityCue(text));
      setTicketText(text);
      parseTicket(text, 'ticket');
    } catch {
      setScanMessage('OCR impossible sur cette photo (connexion requise au premier scan). Tu peux saisir ou coller le texte du ticket ci-dessous.');
    } finally {
      setIsScanningImage(false);
    }
  };

  const importInvoiceFile = async (file: File) => {
    setDocumentMode('facture');
    setTicketFingerprint(undefined);
    setIsTicketPanelOpen(true);
    setIsVerifyingInvoice(true);
    setInvoiceWarning('');
    setInvoicePreview('');
    setTicketText('');
    setTicketItems([]);
    setTicketMatches({});
    setScanMessage(`Lecture de la facture ${file.name}...`);

    try {
      const readResult = await readInvoiceFile(file);
      const text = readResult.text;
      setInvoiceWarning(readResult.warning ?? '');
      setInvoicePreview(readResult.previewText);
      setTicketText(text);

      if (!readResult.isReadable) {
        setScanMessage(readResult.warning ?? 'Facture illisible. L\'import automatique est bloqué pour éviter les erreurs.');
        return;
      }

      const detected = detectStoreFromTicket(text, stores);
      setDetectedStore(detected);
      const fallbackStore = detected?.shortName ?? profile.favoriteStores[0] ?? '';
      const parsed = parseInvoiceText(text, fallbackStore);
      if (detected) parsed.forEach((item) => { item.store = detected.shortName; item.storeId = detected.id; });
      setTicketItems(parsed);
      setTicketMatches(suggestTicketMatches(parsed, items));

      if (!parsed.length) {
        setScanMessage('Texte lisible, mais aucun produit détecté. Tu peux corriger le texte ci-dessous ou coller les lignes utiles de la facture.');
        return;
      }

      setScanMessage(`${parsed.length} produit${parsed.length > 1 ? 's' : ''} détecté${parsed.length > 1 ? 's' : ''}. Vérification du site correspondant...`);
      const verified = await verifyInvoiceItemsOnline(parsed);
      setTicketItems(verified.items);
      setTicketMatches(suggestTicketMatches(verified.items, items));
      setScanMessage(`${verified.items.length} produit${verified.items.length > 1 ? 's' : ''} prêt${verified.items.length > 1 ? 's' : ''}. ${verified.message}`);
    } catch {
      setScanMessage('Lecture de la facture impossible. Essaie un fichier texte, CSV, ou un PDF contenant du texte sélectionnable.');
    } finally {
      setIsVerifyingInvoice(false);
    }
  };

  const analyzeCurrentTicketWithAi = async () => {
    if (!ticketText.trim()) return;

    setIsAnalyzingTicket(true);
    setScanMessage('Analyse IA du ticket...');

    try {
      const fallbackStore = detectedStore?.shortName ?? profile.favoriteStores[0] ?? '';
      const result = await analyzeTicketWithAi(ticketText, fallbackStore);
      const analyzedItems = detectedStore
        ? result.items.map((item) => ({ ...item, store: detectedStore.shortName, storeId: detectedStore.id }))
        : result.items;

      if (!analyzedItems.length) {
        setScanMessage(`${result.message} Le parser local reste disponible dans la zone de texte.`);
        return;
      }

      setTicketItems(analyzedItems);
      setTicketReviewed(false);
      setTicketMatches(suggestTicketMatches(analyzedItems, items));
      setInvoiceWarning('');
      setScanMessage(result.message);
    } catch (error) {
      setScanMessage(error instanceof Error ? error.message : 'Analyse IA impossible. Le parser local reste disponible.');
    } finally {
      setIsAnalyzingTicket(false);
    }
  };

  const ticketFreshCount = ticketItems.filter((item) => ['Fruits & légumes', 'Frais', 'Protéines'].includes(item.category)).length;
  const ticketLimitedCount = ticketItems.filter((item) => item.hasGluten).length;
  const ticketTotal = ticketItems.reduce((total, item) => total + (item.purchasePrice ?? 0), 0);

  const setPurchasedMany = (ids: string[], purchased: boolean) => {
    ids.forEach((id) => {
      const item = items.find((entry) => entry.id === id);
      if (item && item.purchased !== purchased) onTogglePurchased(id);
    });
  };

  const startEditing = (item: ShoppingItem) => {
    setEditingItemId(item.id);
    setDraft({ name: item.name, quantity: String(item.quantity), unit: item.unit, category: item.category });
  };

  const stopEditing = () => {
    setEditingItemId(null);
    setDraft(null);
  };

  const saveEditing = (item: ShoppingItem) => {
    if (!draft) return;
    const trimmedName = draft.name.trim();
    if (!trimmedName) return;
    const quantity = parseFrenchDecimal(draft.quantity);
    onUpdateShoppingItem(item.id, {
      name: trimmedName,
      quantity: quantity && quantity > 0 ? quantity : item.quantity,
      unit: draft.unit.trim(),
      category: draft.category,
    });
    stopEditing();
    setToast('Article modifié');
  };

  const removeItem = (item: ShoppingItem) => {
    onRemoveShoppingItem(item.id);
    stopEditing();
    setToast('Article retiré des courses');
  };

  const openAppOrWebsite = (store: GroceryStore) => {
    const destination = store.appUrl || store.website;
    if (destination) window.open(destination, '_blank', 'noopener,noreferrer');
  };

  return (
    <>
      <section className="app-panel p-4">
        <p className="text-sm font-bold text-leaf-700">Courses</p>
        <h2 className="text-2xl font-black text-stone-950">Liste intelligente</h2>
        <p className="mt-2 text-sm leading-6 text-stone-600">
          Les doublons avec l'inventaire sont évités. Le meilleur prix connu est affiché quand disponible.
        </p>
        {recipeItems.length ? (
          <p className="mt-3 inline-flex rounded-[8px] border border-leaf-200 bg-leaf-50 px-2.5 py-1.5 text-xs font-black text-leaf-700">
            {recipeItems.length} ingrédient{recipeItems.length > 1 ? 's' : ''} pour {plannedRecipeCount} recette{plannedRecipeCount > 1 ? 's' : ''} planifiée{plannedRecipeCount > 1 ? 's' : ''}
          </p>
        ) : null}

        <form
          className="mt-4 grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim()) return;
            onAddManualItem(name.trim(), category);
            setName('');
            setToast('Article ajouté à la liste');
          }}
        >
          <input className="field" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ajouter un article" aria-label="Ajouter un article aux courses" />
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <select className="field" value={category} onChange={(event) => setCategory(event.target.value as FoodCategory)}>
              {categories.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
            <button type="submit" className="primary-button !px-3" aria-label="Ajouter aux courses">
              <Plus aria-hidden className="h-5 w-5" />
            </button>
          </div>
        </form>

        <button type="button" className="secondary-button mt-4 w-full" onClick={onAddPurchasedToInventory} disabled={!purchasedCount}>
          <ShoppingBag aria-hidden className="h-5 w-5" />
          Ajouter les courses achetées à l'inventaire
        </button>

        <button type="button" className="secondary-button mt-2 w-full" onClick={copyShoppingList}>
          <ClipboardCopy aria-hidden className="h-5 w-5" />
          {copied ? 'Liste copiée' : 'Copier la liste de courses'}
        </button>
        <button type="button" className="secondary-button mt-2 w-full" onClick={() => void shareShoppingList()}>
          <Share2 aria-hidden className="h-5 w-5" />
          Partager la liste
        </button>

        <button type="button" className="primary-button mt-2 w-full" disabled={isScanningImage} onClick={() => fileInputRef.current?.click()}>
          {isScanningImage ? <Loader2 aria-hidden className="h-5 w-5 animate-spin" /> : <Camera aria-hidden className="h-5 w-5" />}
          {isScanningImage ? 'Lecture en cours...' : 'Scanner un ticket'}
        </button>
        <button type="button" className="secondary-button mt-2 w-full" onClick={() => invoiceFileInputRef.current?.click()}>
          <FileText aria-hidden className="h-5 w-5" />
          Ajouter une facture
        </button>
        <input
          ref={fileInputRef}
          className="hidden"
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) { setCrop(fullImageCrop); void scanTicketImage(file); }
            event.currentTarget.value = '';
          }}
        />
        <input
          ref={invoiceFileInputRef}
          className="hidden"
          type="file"
          accept=".txt,.csv,.tsv,.pdf,text/plain,text/csv,application/pdf"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importInvoiceFile(file);
            event.currentTarget.value = '';
          }}
        />
      </section>

      {isTicketPanelOpen ? (
        <section className="app-panel space-y-4 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-leaf-700">{documentMode === 'facture' ? 'Facture' : 'Ticket'}</p>
              <h2 className="text-2xl font-black text-stone-950">Validation avant import</h2>
              <p className="mt-2 text-sm leading-6 text-stone-600">{scanMessage}</p>
              {documentMode === 'ticket' && ocrQualityCue ? (
                <p className="mt-2 inline-flex rounded-[8px] border border-leaf-100 bg-white px-2 py-1 text-xs font-black text-stone-700">
                  {ocrQualityCue}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className="secondary-button !min-h-10 !px-3"
              onClick={() => {
                setIsTicketPanelOpen(false);
                setOcrPreviewUrl('');
              }}
              aria-label="Fermer"
            >
              <X aria-hidden className="h-5 w-5" />
            </button>
          </div>

          {detectedStore ? (
            <div className="rounded-[8px] border border-leaf-200 bg-leaf-50 p-3 text-sm text-leaf-700">
              Magasin détecté : <span className="font-black">{detectedStore.name}</span>
            </div>
          ) : null}

          {documentMode === 'ticket' && ocrPreviewUrl ? (
            <details className="rounded-[8px] border border-leaf-100 bg-white p-3">
              <summary className="min-h-10 cursor-pointer list-none text-sm font-black text-leaf-700 [&::-webkit-details-marker]:hidden">
                Photo contrôlée par l'OCR
              </summary>
              <div className="mt-3 flex justify-center"><div className="relative inline-block max-w-full"><img className="block max-h-72 max-w-full rounded-[8px]" src={ocrPreviewUrl} alt="Photo originale du ticket" /><div aria-hidden className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" style={{ left: `${crop.left}%`, right: `${100 - crop.right}%`, top: `${crop.top}%`, bottom: `${100 - crop.bottom}%`, clipPath: 'inset(-2px)' }} /></div></div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {([['left', 'Bord gauche'], ['right', 'Bord droit'], ['top', 'Bord haut'], ['bottom', 'Bord bas']] as const).map(([edge, label]) => <label key={edge} className="text-xs font-bold">{label}<input type="range" className="block w-full" min={edge === 'right' || edge === 'bottom' ? 5 : 0} max={edge === 'left' || edge === 'top' ? 95 : 100} value={crop[edge]} onChange={(event) => { const value = Number(event.target.value); setCrop((current) => ({ ...current, [edge]: edge === 'left' ? Math.min(value, current.right - 5) : edge === 'right' ? Math.max(value, current.left + 5) : edge === 'top' ? Math.min(value, current.bottom - 5) : Math.max(value, current.top + 5) })); }} /></label>)}
              </div>
              <button type="button" className="secondary-button mt-2 w-full" disabled={!originalTicketFile || isScanningImage} onClick={async () => { if (!originalTicketFile) return; try { const cropped = await cropTicketImage(originalTicketFile, crop); await scanTicketImage(cropped, 'renforce', originalTicketFile); } catch (error) { setScanMessage(error instanceof Error ? error.message : 'Recadrage impossible.'); } }}>Recadrer et relire</button>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={`secondary-button !min-h-12 !px-3 !text-sm ${ocrMode === 'normal' ? '!border-leaf-500 !bg-leaf-50' : ''}`}
                  disabled={!lastTicketFile || isScanningImage}
                  onClick={() => lastTicketFile && void scanTicketImage(lastTicketFile, 'normal', originalTicketFile ?? lastTicketFile)}
                >
                  Normal
                </button>
                <button
                  type="button"
                  className={`secondary-button !min-h-12 !px-3 !text-sm ${ocrMode === 'renforce' ? '!border-leaf-500 !bg-leaf-50' : ''}`}
                  disabled={!lastTicketFile || isScanningImage}
                  onClick={() => lastTicketFile && void scanTicketImage(lastTicketFile, 'renforce', originalTicketFile ?? lastTicketFile)}
                >
                  {isScanningImage && ocrMode === 'renforce' ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <RefreshCcw aria-hidden className="h-4 w-4" />}
                  Renforcé
                </button>
              </div>
            </details>
          ) : null}

          {documentMode === 'ticket' && lastTicketFile ? (
            <div className="rounded-[8px] border border-leaf-100 bg-white p-3">
              <label className="flex items-start gap-2 text-sm text-stone-700"><input type="checkbox" checked={photoConsent} onChange={(event) => setPhotoConsent(event.target.checked)} /> J'accepte l'envoi de cette photo à OpenRouter et au fournisseur du modèle configuré pour l'analyser.</label>
              <button type="button" className="secondary-button mt-3 w-full" disabled={!photoConsent || isAnalyzingTicket || isScanningImage} onClick={async () => {
                setIsAnalyzingTicket(true);
                setScanMessage('Analyse de la photo en cours...');
                try {
                  const result = await analyzeTicketPhoto(lastTicketFile, detectedStore?.shortName ?? profile.favoriteStores[0] ?? '');
                  if (!result.items.length) { setScanMessage('Aucun produit reconnu. Corrige le texte ou réessaie avec une photo plus lisible.'); return; }
                  setTicketItems(result.items);
                  setTicketMatches(suggestTicketMatches(result.items, items));
                  setScanMessage(`${result.items.length} produits proposés par OpenRouter. Vérifie chaque ligne et les dates estimées avant validation.`);
                } catch (error) { setScanMessage(error instanceof Error ? error.message : 'Analyse photo impossible.'); }
                finally { setIsAnalyzingTicket(false); }
              }}><Camera className="h-5 w-5" /> Analyser la photo avec IA</button>
            </div>
          ) : null}
          {ticketAlreadyImported(ticketFingerprint, purchaseHistory) ? <p role="alert" className="rounded-[8px] bg-orange-50 p-3 text-sm text-orange-900">Cette photo a déjà été importée : l’import est bloqué pour éviter les doublons.</p> : null}
          {documentMode === 'ticket' && lastTicketFile && !isScanningImage && !ticketFingerprint ? <p role="status" className="rounded-[8px] bg-orange-50 p-3 text-sm text-orange-900">Vérification des doublons indisponible sur cet appareil. Vérifie que ce ticket n’a pas déjà été importé.</p> : null}

          {invoiceWarning ? (
            <div className="rounded-[8px] border border-orange-200 bg-orange-50 p-3 text-sm leading-6 text-orange-900">
              <p className="font-black">Facture non exploitable automatiquement</p>
              <p className="mt-1">{invoiceWarning}</p>
              <p className="mt-2">
                Solution simple : ouvre la facture chez le marchand, exporte ou copie les lignes produits en texte/CSV, puis colle-les ici.
              </p>
            </div>
          ) : null}

          {documentMode === 'facture' && invoicePreview ? (
            <details className="rounded-[8px] border border-leaf-100 bg-white p-3" open={Boolean(invoiceWarning)}>
              <summary className="min-h-10 cursor-pointer list-none text-sm font-black text-leaf-700 [&::-webkit-details-marker]:hidden">
                Aperçu lisible pour vérification humaine
              </summary>
              <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap rounded-[8px] bg-oat-50 p-3 text-xs leading-5 text-stone-700">
                {invoicePreview}
              </pre>
            </details>
          ) : null}

          <textarea
            className="field min-h-32 py-3"
            value={ticketText}
            aria-label="Texte du ticket ou de la facture"
            onChange={(event) => {
              setTicketText(event.target.value);
              setInvoiceWarning('');
              parseTicket(event.target.value);
            }}
            placeholder={'Texte détecté, corrigé ou collé\nEx. endives bio 0,350kg frigo DDM 6j bio MagasinA prix 2,07 prixkg 5,90'}
          />

          {documentMode === 'facture' ? (
            <button
              type="button"
              className="secondary-button w-full"
              disabled={!ticketItems.length || isVerifyingInvoice}
              onClick={async () => {
                setIsVerifyingInvoice(true);
                setScanMessage('Vérification du site correspondant...');
                try {
                  const verified = await verifyInvoiceItemsOnline(ticketItems);
                  setTicketItems(verified.items);
                  setTicketReviewed(false);
                  setTicketMatches(suggestTicketMatches(verified.items, items));
                  setScanMessage(`${verified.items.length} produit${verified.items.length > 1 ? 's' : ''} prêt${verified.items.length > 1 ? 's' : ''}. ${verified.message}`);
                } catch {
                  setScanMessage('Vérification impossible. Les produits détectés restent disponibles pour contrôle et import.');
                } finally {
                  setIsVerifyingInvoice(false);
                }
              }}
            >
              {isVerifyingInvoice ? <Loader2 aria-hidden className="h-5 w-5 animate-spin" /> : <FileText aria-hidden className="h-5 w-5" />}
              Vérifier les données manquantes
            </button>
          ) : (
            <button
              type="button"
              className="secondary-button w-full"
              disabled={!ticketText.trim() || isAnalyzingTicket}
              onClick={() => void analyzeCurrentTicketWithAi()}
            >
              {isAnalyzingTicket ? <Loader2 aria-hidden className="h-5 w-5 animate-spin" /> : <FileText aria-hidden className="h-5 w-5" />}
              Analyser avec IA
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-[8px] border border-leaf-100 bg-white p-3">
              <p className="text-xs font-bold uppercase text-stone-500">Détectés</p>
              <p className="text-xl font-black text-stone-950">{ticketItems.length}</p>
            </div>
            <div className="rounded-[8px] border border-leaf-100 bg-white p-3">
              <p className="text-xs font-bold uppercase text-stone-500">Frais</p>
              <p className="text-xl font-black text-stone-950">{ticketFreshCount}</p>
            </div>
            <div className="rounded-[8px] border border-orange-100 bg-orange-50 p-3">
              <p className="text-xs font-bold uppercase text-orange-700">À limiter</p>
              <p className="text-xl font-black text-orange-900">{ticketLimitedCount}</p>
            </div>
            <div className="rounded-[8px] border border-leaf-100 bg-white p-3">
              <p className="text-xs font-bold uppercase text-stone-500">Total ticket</p>
              <p className="text-xl font-black text-stone-950">{formatCurrency(ticketTotal)}</p>
            </div>
          </div>

          <p className="text-sm text-stone-600">À la validation, les articles rapprochés en quantité suffisante sont retirés des courses et ajoutés au stock. Les autres restent à prévoir.</p>
          <button type="button" className="secondary-button w-full" onClick={() => { setTicketReviewed(false); setTicketItems((current) => [...current, { id: newId('ticket'), rawLine: '', name: '', category: 'Autre', quantity: 0, unit: '', isOrganic: false, hasGluten: false, storageHint: 'frigo', store: detectedStore?.shortName ?? '', expirationDate: isoInDays(14), dateType: 'DLC', notes: 'Ajout manuel. Date à vérifier.' }]); }}><Plus className="h-4 w-4" /> Ajouter un produit manquant</button>
          {ticketItems.length ? <button type="button" className="secondary-button w-full" onClick={() => { setTicketItems([]); setTicketMatches({}); setTicketReviewed(false); setScanMessage('Propositions effacées. La photo et le texte restent disponibles.'); }}>Effacer les propositions</button> : null}
          <div className="space-y-2">
            {ticketItems.map((item) => (
              <article key={item.id} className="rounded-[8px] border border-leaf-100 bg-white p-3 text-sm">
                <label className="field-label">Produit<input className="field mt-1" value={item.name} onChange={(event) => setTicketItems((current) => current.map((row) => row.id === item.id ? { ...row, name: event.target.value } : row))} /></label>
                <div className="mt-2 flex gap-2">
                  <label className="field-label min-w-0 flex-1">Quantité<input className="field mt-1" type="number" min="0.001" step="any" value={item.quantity} onChange={(event) => setTicketItems((current) => current.map((row) => row.id === item.id ? { ...row, quantity: event.target.valueAsNumber } : row))} /></label>
                  <label className="field-label min-w-0 flex-1">Unité<input className="field mt-1" value={item.unit} onChange={(event) => setTicketItems((current) => current.map((row) => row.id === item.id ? { ...row, unit: event.target.value } : row))} /></label>
                </div>
                <label className="field-label mt-2 block">Catégorie<select className="field mt-1" value={item.category} onChange={(event) => setTicketItems((current) => current.map((row) => row.id === item.id ? { ...row, category: event.target.value as FoodCategory } : row))}>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
                <div className="mt-2 flex gap-2">
                  <label className="field-label min-w-0 flex-1">Prix payé (€)<input className="field mt-1" type="number" min="0" step="0.01" value={item.purchasePrice ?? ''} onChange={(event) => setTicketItems((current) => current.map((row) => row.id === item.id ? { ...row, purchasePrice: event.target.value === '' ? undefined : event.target.valueAsNumber } : row))} /></label>
                  <label className="field-label min-w-0 flex-1">Date estimée à vérifier<input className="field mt-1" type="date" value={item.expirationDate} onChange={(event) => setTicketItems((current) => current.map((row) => row.id === item.id ? { ...row, expirationDate: event.target.value } : row))} /></label>
                </div>
                <label className="field-label mt-2 block">Rangement<select className="field mt-1" value={resolveStorage(item.storageHint)?.id ?? ''} onChange={(event) => setTicketItems((current) => current.map((row) => row.id === item.id ? { ...row, storageHint: event.target.value } : row))}><option value="">À choisir</option>{locations.filter((location) => location.visible || location.id === item.storageHint).map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
                <label className="field-label mt-2 block">Correspondance dans les courses
                  <select className="field mt-1" value={ticketMatches[item.id] ?? ''} onChange={(event) => setTicketMatches((current) => ({ ...current, [item.id]: event.target.value }))}>
                    <option value="">Aucune : achat imprévu</option>
                    {items.filter((entry) => !entry.purchased && (!Object.entries(ticketMatches).some(([lineId, id]) => lineId !== item.id && id === entry.id))).map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {entry.quantity} {entry.unit}</option>)}
                  </select>
                </label>
                {ticketMatches[item.id] && (() => { const match = items.find((entry) => entry.id === ticketMatches[item.id]); return match && !quantityCoversShopping(item, match) ? <p className="mt-1 text-xs text-orange-800">Quantité insuffisante ou unité différente : cet article restera dans la liste.</p> : null; })()}
                <button type="button" className="secondary-button mt-2 !min-h-10" onClick={() => setTicketItems((current) => current.filter((row) => row.id !== item.id))}>Retirer</button>
                <p className="mt-1 text-stone-600">
                  {item.purchasePrice ? `${formatCurrency(item.purchasePrice)} · ` : ''}
                  {item.pricePerUnit ? `${formatCurrency(item.pricePerUnit)}/${item.unit === 'L' || item.unit === 'ml' ? 'L' : 'kg'} ${item.pricePerUnitKind === 'calculé' ? '(calculé)' : ''}` : ''}
                </p>
                <p className="mt-1 text-xs font-semibold text-stone-500">{item.store || 'Magasin non reconnu'} · {item.notes}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {item.isOrganic ? <span className="rounded-[8px] bg-leaf-50 px-2 py-1 text-xs font-bold text-leaf-700">Bio / AB</span> : null}
                  {item.hasGluten ? <span className="rounded-[8px] bg-orange-50 px-2 py-1 text-xs font-bold text-orange-800">Gluten à limiter</span> : null}
                </div>
              </article>
            ))}
          </div>

          <label className="flex items-start gap-2 rounded-[8px] border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900"><input type="checkbox" checked={ticketReviewed} onChange={(event) => setTicketReviewed(event.target.checked)} /> J’ai comparé les produits, quantités et dates avec le ticket ; je confirme les corrections avant l’ajout au stock.</label>
          <button
            type="button"
            className="primary-button w-full"
            disabled={!ticketReviewed || isScanningImage || ticketAlreadyImported(ticketFingerprint, purchaseHistory) || !ticketItems.length || Boolean(invoiceWarning) || ticketItems.some((item) => !item.name.trim() || !item.unit.trim() || !item.expirationDate || !resolveStorage(item.storageHint) || !Number.isFinite(item.quantity) || item.quantity <= 0)}
            onClick={() => {
              onImportTicketItems(ticketItems, ticketMatches, ticketFingerprint);
              setTicketText('');
              setTicketItems([]);
              setTicketMatches({});
              setTicketFingerprint(undefined);
              setTicketReviewed(false);
              setInvoiceWarning('');
              setInvoicePreview('');
              setDetectedStore(undefined);
              setIsTicketPanelOpen(false);
              setToast('Produits importés dans l\'inventaire');
            }}
          >
            <Upload aria-hidden className="h-5 w-5" />
            Valider les achats et l'inventaire
          </button>
        </section>
      ) : null}

      {/* Compact store cards */}
      <section className="app-panel p-4">
        <p className="text-sm font-bold text-leaf-700">Magasins</p>
        <h3 className="text-lg font-black text-stone-950">Ouverture avant de partir</h3>
        {isHoliday ? (
          <p className="mt-2 rounded-[8px] border border-orange-200 bg-orange-50 px-3 py-2 text-sm font-bold text-orange-800">
            Jour férié. Vérifie l'ouverture avant de te déplacer.
          </p>
        ) : null}
        <div className="mt-3 space-y-2">
          {activeStores.map((store) => {
            const status = getStoreStatusLabel(store, now, isHoliday);
            return (
              <details key={store.id} className="rounded-[8px] border border-leaf-100 bg-white">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-3 [&::-webkit-details-marker]:hidden">
                  <span className="font-black text-stone-950">{store.shortName}</span>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-[8px] px-2 py-1 text-xs font-black ${status.isOpen ? 'bg-leaf-100 text-leaf-700' : 'bg-stone-100 text-stone-700'}`}>
                      {status.label}
                    </span>
                  </div>
                </summary>
                <div className="space-y-3 border-t border-leaf-100 p-3">
                  {store.address ? <p className="text-sm text-stone-600">{store.address}</p> : null}
                  {store.notes ? <p className="text-sm text-stone-600">{store.notes}</p> : null}
                  <p className="text-sm font-semibold text-stone-700">Prochaine ouverture : {getNextOpening(store, now)}</p>
                  <div className="flex flex-wrap gap-2">
                    {store.phone ? (
                      <a className="chip !min-h-10 !px-3 !text-sm" href={`tel:${store.phone.replace(/\s/g, '')}`}>Appeler</a>
                    ) : null}
                    {(store.appUrl || store.website) ? (
                      <button type="button" className="chip !min-h-10 !px-3 !text-sm" onClick={() => openAppOrWebsite(store)}>
                        <ExternalLink aria-hidden className="h-4 w-4" />
                        Ouvrir {store.shortName}
                      </button>
                    ) : null}
                  </div>
                  {store.appUrl ? (
                    <p className="text-xs text-stone-500">
                      Si l'app est installée, elle peut s'ouvrir automatiquement. Sinon, le site s'ouvrira.
                    </p>
                  ) : null}
                  <div className="space-y-2">
                    {weekdayOrder.map((day) => (
                      <label key={day} className="grid gap-1 text-sm">
                        <span className="font-bold text-stone-700">{weekdayLabels[day]}</span>
                        <input
                          className="field !min-h-12"
                          defaultValue={store.openingHours[day]?.length ? store.openingHours[day].map((r) => `${r.open}-${r.close}`).join(' / ') : 'fermé'}
                          onBlur={(event) => onUpdateStoreHours(store.id, day, event.target.value.toLowerCase().includes('fermé') ? [] : parseHoursInput(event.target.value))}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </details>
            );
          })}
        </div>
      </section>

      {items.length ? (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={`chip justify-center ${listMode === 'detail' ? 'chip-active' : ''}`} onClick={() => setListMode('detail')} aria-pressed={listMode === 'detail'}>Liste détaillée</button>
          <button type="button" className={`chip justify-center ${listMode === 'course' ? 'chip-active' : ''}`} onClick={() => setListMode('course')} aria-pressed={listMode === 'course'}>Mode course</button>
        </div>
      ) : null}

      {items.length && listMode === 'course' ? (
        <ShoppingRun items={items} categories={categories} onSetPurchased={setPurchasedMany} />
      ) : null}

      {items.length && listMode === 'detail' ? (
        categories.map((group) => {
          const groupItems = items.filter((item) => item.category === group).sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
          if (!groupItems.length) return null;

          return (
            <section key={group} className="space-y-3">
              <h3 className="px-1 text-sm font-black uppercase tracking-[0.12em] text-clay-500">{group}</h3>
              {groupItems.map((item) => {
                const duplicate = inventoryNames.has(item.name.toLowerCase());
                const bestPrice = getBestPrice(item.name);
                const displayStore = item.suggestedStore || profile.favoriteStores[0] || 'Magasin à choisir';
                return (
                  <article key={item.id} className={`app-panel p-4 ${item.purchased ? 'opacity-70' : ''}`}>
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        className={`grid h-12 w-12 shrink-0 place-items-center rounded-[8px] border ${
                          item.purchased ? 'border-leaf-400 bg-leaf-100 text-leaf-700' : 'border-leaf-200 bg-white text-stone-400'
                        }`}
                        onClick={() => onTogglePurchased(item.id)}
                        aria-label={item.purchased ? 'Marquer non acheté' : 'Marquer acheté'}
                      >
                        <CheckCircle2 aria-hidden className="h-5 w-5" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h4 className="text-lg font-black text-stone-950">{item.name}</h4>
                            <p className="text-sm font-semibold text-stone-600">
                              {item.quantity} {item.unit} · priorité {item.priority}
                            </p>
                          </div>
                          {item.organicRecommended ? (
                            <span className="rounded-[8px] border border-leaf-200 bg-leaf-50 px-2 py-1 text-xs font-bold text-leaf-700">Bio</span>
                          ) : null}
                        </div>
                        <p className="mt-2 text-sm leading-6 text-stone-600">
                          {item.reason}
                          {duplicate ? ' Déjà présent dans l\'inventaire.' : ''}
                        </p>
                        {item.source === 'recette' ? (
                          <span className="mt-2 inline-flex rounded-[8px] bg-leaf-100 px-2 py-1 text-xs font-black text-leaf-700">Recette planifiée</span>
                        ) : null}

                        {/* Store selector */}
                        <div className="mt-2">
                          {storePickerItemId === item.id ? (
                            <div className="flex flex-wrap gap-2">
                              {favoriteStores.map((s) => (
                                <button
                                  key={s.id}
                                  type="button"
                                  className={`chip !min-h-9 !px-3 !text-xs ${displayStore === s.shortName ? 'chip-active' : ''}`}
                                  onClick={() => {
                                    onUpdateShoppingItemStore(item.id, s.shortName);
                                    setStorePickerItemId(null);
                                    setToast(`Magasin mis à jour`);
                                  }}
                                >
                                  {s.shortName}
                                </button>
                              ))}
                              <button
                                type="button"
                                className="chip !min-h-9 !px-3 !text-xs"
                                onClick={() => setStorePickerItemId(null)}
                              >
                                Annuler
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="text-sm font-semibold text-leaf-700 underline decoration-dotted underline-offset-2"
                              onClick={() => setStorePickerItemId(item.id)}
                            >
                              {displayStore}
                            </button>
                          )}
                        </div>

                        {/* Best price */}
                        {bestPrice ? (
                          <p className="mt-1 text-xs text-leaf-700">
                            Meilleur prix connu : {formatCurrency(bestPrice.price)}/kg chez {bestPrice.store}
                            {bestPrice.date ? ` · ${new Date(bestPrice.date).toLocaleDateString('fr-FR')}` : ''}
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-stone-400">Prix inconnu</p>
                        )}

                        {item.price ? (
                          <p className="mt-1 text-sm font-semibold text-stone-700">{formatCurrency(item.price)}</p>
                        ) : null}

                        {editingItemId === item.id && draft ? (
                          <form
                            className="mt-3 grid gap-2 rounded-[8px] border border-leaf-100 bg-white p-3"
                            onSubmit={(event) => { event.preventDefault(); saveEditing(item); }}
                          >
                            <input className="field" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} aria-label="Nom de l'article" required />
                            <div className="grid grid-cols-[1fr_1fr] gap-2">
                              <input className="field" inputMode="decimal" value={draft.quantity} onChange={(event) => setDraft({ ...draft, quantity: event.target.value })} aria-label="Quantité" />
                              <input className="field" value={draft.unit} onChange={(event) => setDraft({ ...draft, unit: event.target.value })} aria-label="Unité" placeholder="g, pièce…" />
                            </div>
                            <select className="field" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as FoodCategory })} aria-label="Rayon">
                              {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                            </select>
                            <div className="grid grid-cols-3 gap-2">
                              <button type="submit" className="primary-button !px-2 !text-sm">Enregistrer</button>
                              <button type="button" className="secondary-button !px-2 !text-sm" onClick={stopEditing}>Annuler</button>
                              <button type="button" className="secondary-button !px-2 !text-sm !text-clay-500" onClick={() => removeItem(item)}>Supprimer</button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            className="mt-2 text-sm font-semibold text-stone-500 underline decoration-dotted underline-offset-2"
                            onClick={() => startEditing(item)}
                          >
                            Modifier
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          );
        })
      ) : null}
      {!items.length ? (
        <EmptyState title="Liste vide">Ajoute les ingrédients manquants depuis une suggestion de repas ou saisis un article.</EmptyState>
      ) : null}

      <p className="px-1 text-center text-sm text-stone-500">
        {uncheckedCount} article{uncheckedCount > 1 ? 's' : ''} restant{uncheckedCount > 1 ? 's' : ''}.
      </p>

      {/* Historique des achats */}
      {purchaseHistory.length ? (
        <section className="app-panel p-4">
          <p className="text-sm font-bold text-leaf-700">Historique</p>
          <h3 className="text-lg font-black text-stone-950">Derniers achats</h3>
          <div className="mt-3 space-y-2">
            {purchaseHistory.slice(0, 10).map((entry) => (
              <article key={entry.id} className="rounded-[8px] border border-leaf-100 bg-white p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-black text-stone-950">
                      {new Date(entry.date).toLocaleDateString('fr-FR')} · {entry.storeName}
                    </p>
                    <p className="mt-1 text-xs text-stone-600">
                      {entry.items.length} produit{entry.items.length > 1 ? 's' : ''}
                      {typeof entry.totalPaid === 'number' ? ` · ${formatCurrency(entry.totalPaid)}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="chip !min-h-9 !px-3 !text-xs shrink-0"
                    onClick={() => {
                      onReusePurchaseList(entry);
                      setToast('Liste rechargée');
                    }}
                  >
                    <RefreshCcw aria-hidden className="h-3 w-3" />
                    Réutiliser
                  </button>
                </div>
                {entry.ticketText ? (
                  <details className="mt-2">
                    <summary className="cursor-pointer list-none text-xs font-semibold text-leaf-700 [&::-webkit-details-marker]:hidden">
                      Voir le ticket
                    </summary>
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-[8px] bg-oat-50 p-2 text-xs text-stone-600">
                      {entry.ticketText}
                    </pre>
                  </details>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {toast ? <Toast message={toast} onDone={() => setToast('')} /> : null}
    </>
  );
}
