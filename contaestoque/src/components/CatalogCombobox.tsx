import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, QrCode, AlertCircle, AlertTriangle, X } from 'lucide-react';
import { normalizeText } from '../lib/starterCatalog';

export interface ComboboxOption<T> {
  id: string;
  primaryLabel: string;
  secondaryLabel?: string;
  searchTokens: string;
  disabled?: boolean;
  disabledReason?: string;
  raw: T;
}

interface CatalogComboboxProps<T> {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  options: ComboboxOption<T>[];
  selectedOption: ComboboxOption<T> | null;
  allowCustomValue?: boolean;
  customNoticeText?: string;
  error?: string;
  helperText?: string;
  onInputChange: (val: string) => void;
  onSelect: (option: ComboboxOption<T>) => void;
  onClear: () => void;
  onOpenScanner?: () => void;
  scannerTitle?: string;
}

export function CatalogCombobox<T>({
  id,
  label,
  placeholder,
  value,
  options,
  selectedOption,
  allowCustomValue = false,
  customNoticeText = 'Item fora do catálogo · será pedida confirmação ao salvar',
  error,
  helperText,
  onInputChange,
  onSelect,
  onClear,
  onOpenScanner,
  scannerTitle = 'Ler código pela câmera',
}: CatalogComboboxProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = normalizeText(value);
    if (!q) return options.slice(0, 40);
    const matches = options.filter((opt) =>
      normalizeText(opt.searchTokens).includes(q)
    );
    matches.sort((a, b) => {
      const aStarts = normalizeText(a.primaryLabel).startsWith(q) ? 0 : 1;
      const bStarts = normalizeText(b.primaryLabel).startsWith(q) ? 0 : 1;
      return aStarts - bStarts;
    });
    return matches.slice(0, 40);
  }, [options, value]);

  useEffect(() => {
    setActiveIndex(0);
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(prev + 1, Math.max(0, filtered.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      if (filtered.length > 0 && filtered[activeIndex] && !filtered[activeIndex].disabled) {
        e.preventDefault();
        onSelect(filtered[activeIndex]);
        setOpen(false);
      } else if (allowCustomValue) {
        setOpen(false);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const hasError = Boolean(error);
  const isValidated = Boolean(selectedOption) && !hasError;
  const isCustomTyped =
    allowCustomValue && value.trim().length >= 2 && !selectedOption && !hasError;

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="block text-sm font-medium text-slate-800"
        >
          {label}
        </label>
        {isValidated ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            No catálogo
          </span>
        ) : isCustomTyped ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Fora do catálogo
          </span>
        ) : null}
      </div>

      <div className="flex items-stretch gap-2">
        <div className="relative flex-1">
          <input
            id={id}
            type="text"
            value={value}
            autoComplete="off"
            placeholder={placeholder}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              onInputChange(e.target.value);
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            aria-expanded={open}
            aria-autocomplete="list"
            aria-invalid={hasError}
            className={`w-full min-h-[46px] rounded-xl border bg-white pl-3.5 pr-16 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 ${
              hasError
                ? 'border-red-400 focus:border-red-500 focus:ring-red-100'
                : isValidated
                ? 'border-emerald-400 focus:border-blue-600 focus:ring-blue-100'
                : isCustomTyped
                ? 'border-amber-400 focus:border-amber-500 focus:ring-amber-100'
                : 'border-slate-300 focus:border-blue-600 focus:ring-blue-100'
            }`}
          />

          <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
            {value && (
              <button
                type="button"
                onClick={() => {
                  onClear();
                  setOpen(true);
                }}
                aria-label="Limpar campo"
                className="p-2 text-slate-400 hover:text-slate-700 rounded-lg min-w-[36px] min-h-[36px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-label="Mostrar opções"
              className="p-2 text-slate-500 hover:text-slate-800 rounded-lg min-w-[36px] min-h-[36px] flex items-center justify-center"
            >
              <ChevronDown
                className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>

        {onOpenScanner && (
          <button
            type="button"
            onClick={onOpenScanner}
            title={scannerTitle}
            aria-label={scannerTitle}
            className="inline-flex items-center justify-center gap-2 px-3.5 min-h-[46px] rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-400 transition-colors shrink-0 text-sm font-medium"
          >
            <QrCode className="w-4 h-4 text-blue-700" />
            <span className="hidden sm:inline whitespace-nowrap">Ler</span>
          </button>
        )}
      </div>

      {hasError ? (
        <p className="flex items-start gap-1.5 text-xs text-red-700 font-medium">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </p>
      ) : isCustomTyped ? (
        <p className="text-xs text-amber-800">{customNoticeText}</p>
      ) : helperText ? (
        <p className="text-xs text-slate-500">{helperText}</p>
      ) : null}

      {open && (
        <div
          role="listbox"
          className="absolute z-30 left-0 right-0 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg divide-y divide-slate-100"
        >
          {filtered.length === 0 ? (
            <div className="px-4 py-3 text-xs text-slate-600">
              {options.length === 0
                ? 'Catálogo vazio no momento. Digite o valor desejado ou cadastre itens na aba Catálogo.'
                : allowCustomValue
                ? `Nenhum item encontrado no catálogo para "${value}". Você pode continuar digitando para inserir fora do catálogo.`
                : `Nenhum item encontrado no catálogo para "${value}".`}
            </div>
          ) : (
            filtered.map((opt, idx) => {
              const isSelected = selectedOption?.id === opt.id;
              const isHighlighted = idx === activeIndex;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={opt.disabled}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (!opt.disabled) {
                      onSelect(opt);
                      setOpen(false);
                    }
                  }}
                  className={`w-full text-left px-3.5 py-3 min-h-[48px] flex items-center justify-between gap-3 transition-colors ${
                    opt.disabled
                      ? 'bg-slate-50 text-slate-400 cursor-not-allowed'
                      : isHighlighted
                      ? 'bg-blue-50 text-slate-900'
                      : 'hover:bg-slate-50 text-slate-900'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">
                      {opt.primaryLabel}
                    </div>
                    {opt.secondaryLabel && (
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {opt.secondaryLabel}
                      </div>
                    )}
                    {opt.disabled && opt.disabledReason && (
                      <div className="text-xs text-red-600 mt-0.5">
                        {opt.disabledReason}
                      </div>
                    )}
                  </div>
                  {isSelected && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
