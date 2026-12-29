import type { ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '../../lib/utils';

/** The top of a page: its name, one fact, and at most two buttons. */
export function PageHeader({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="page-title">{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-3 shrink-0">{children}</div>}
    </div>
  );
}

export interface Tab<T extends string> { id: T; label: string; count?: number | null }

/** The row of choices under a title; the picked one is blue. */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Tab<T>[]; value: T; onChange: (id: T) => void }) {
  return (
    <div role="tablist" className="inline-flex flex-wrap gap-1 p-1 bg-card rounded-xl max-w-full">
      {tabs.map(t => (
        <button
          key={t.id}
          role="tab"
          aria-selected={t.id === value}
          onClick={() => onChange(t.id)}
          className={cn(
            'h-9 px-4 rounded-lg text-sm font-semibold transition-colors',
            t.id === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t.label}{typeof t.count === 'number' ? `, ${t.count.toLocaleString()}` : ''}
        </button>
      ))}
    </div>
  );
}

export function SearchField({ value, onChange, placeholder, className }: {
  value: string; onChange: (v: string) => void; placeholder: string; className?: string;
}) {
  return (
    <label className={cn('flex items-center gap-2.5 h-11 px-3.5 rounded-xl border border-input bg-card focus-within:ring-2 focus-within:ring-ring', className)}>
      <Search className="w-4 h-4 shrink-0 text-muted-foreground" />
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="flex-1 min-w-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
      />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Clear the search" className="text-muted-foreground hover:text-foreground">
          <X className="w-4 h-4" />
        </button>
      )}
    </label>
  );
}

/** "ICE245" as a small ICE above a bold 245. */
export function CourseCode({ code }: { code: string | null }) {
  const m = /^([A-Za-z]+)\s*(.+)$/.exec(code ?? '');
  return (
    <div className="w-12 shrink-0" title={code ?? undefined}>
      <div className="text-xs text-muted-foreground leading-4">{m ? m[1] : 'No'}</div>
      <div className="font-bold text-base leading-5 font-display">{m ? m[2] : 'code'}</div>
    </div>
  );
}

/** Numbers in a row, each with a word under it. */
export function Facts({ items }: { items: (readonly [number, string])[] }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
      {items.map(([n, label]) => (
        <div key={label}>
          <div className="font-display font-bold text-[26px] leading-8">{(n ?? 0).toLocaleString()}</div>
          <div className="text-[13px] text-muted-foreground">{label}</div>
        </div>
      ))}
    </div>
  );
}
