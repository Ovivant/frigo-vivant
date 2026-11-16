import { BookOpen, CalendarDays, Home, PackageSearch, ShoppingBasket } from 'lucide-react';
import type { AppView } from '../types';

const navItems: Array<{ id: AppView; label: string; Icon: typeof Home }> = [
  { id: 'home', label: 'Sarah', Icon: Home },
  { id: 'meals', label: 'Agenda', Icon: CalendarDays },
  { id: 'recipes', label: 'Recettes', Icon: BookOpen },
  { id: 'shopping', label: 'Courses', Icon: ShoppingBasket },
  { id: 'inventory', label: 'Stock', Icon: PackageSearch },
];

interface BottomNavProps {
  activeView: AppView;
  onChange: (view: AppView) => void;
  shoppingCount: number;
}

export function BottomNav({ activeView, onChange, shoppingCount }: BottomNavProps) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-leaf-100 bg-oat-50/95 px-2 pb-[calc(env(safe-area-inset-bottom)+0.45rem)] pt-2 backdrop-blur">
      <div className="mx-auto grid max-w-md grid-cols-5 gap-0.5">
        {navItems.map(({ id, label, Icon }) => {
          const active = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              className={`relative flex min-h-[4.15rem] flex-col items-center justify-center rounded-[8px] px-1 text-[0.72rem] font-bold transition active:scale-[0.98] ${
                active ? 'bg-leaf-100 text-leaf-700' : 'text-stone-500'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              <Icon aria-hidden className="mb-1 h-6 w-6" strokeWidth={2.2} />
              <span>{label}</span>
              {id === 'shopping' && shoppingCount > 0 ? (
                <span className="absolute right-2 top-1 min-w-5 rounded-full bg-clay-300 px-1.5 text-center text-[0.65rem] leading-5 text-white">
                  {shoppingCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
