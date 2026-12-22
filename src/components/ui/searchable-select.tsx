'use client';

import { useState } from 'react';
import type React from 'react';
import { Check, ChevronsUpDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { matchScore } from '@/lib/navigation';
import { cn } from '@/lib/utils';

export type SearchableSelectItem = {
  value: string;
  label: string;
  description?: string;
  keywords?: string;
  disabled?: boolean;
};

type SearchableSelectProps = {
  items: SearchableSelectItem[];
  value?: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onTriggerKeyDown?: React.KeyboardEventHandler<HTMLButtonElement>;
  ariaLabel?: string;
};

/**
 * Lista con buscador interno (O-24). Busca como el buscador del menú: por palabras, en cualquier orden
 * y sin importar tildes ni mayúsculas.
 */
export function SearchableSelect({
  items,
  value,
  onValueChange,
  placeholder = 'Seleccionar...',
  searchPlaceholder = 'Buscar...',
  emptyMessage = 'No se encontraron resultados.',
  disabled = false,
  className,
  triggerClassName,
  open,
  onOpenChange,
  onTriggerKeyDown,
  ariaLabel,
}: SearchableSelectProps) {
  const [abierto, setAbierto] = useState(false);
  const isOpen = open ?? abierto;
  const cambiar = (next: boolean) => {
    setAbierto(next);
    onOpenChange?.(next);
  };
  const selectedItem = items.find((item) => item.value === value);

  return (
    <Popover modal open={isOpen} onOpenChange={cambiar}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={isOpen}
          aria-label={ariaLabel ? `${ariaLabel}: ${selectedItem?.label ?? placeholder}` : undefined}
          className={cn('w-full justify-between font-normal', triggerClassName)}
          disabled={disabled}
          onKeyDown={onTriggerKeyDown}
        >
          <span className="min-w-0 truncate text-left">
            {selectedItem?.label ?? placeholder}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className={cn('w-[--radix-popover-trigger-width] min-w-[min(320px,calc(100vw-24px))] p-0', className)}>
        <Command
          // El valor es la posición: así dos opciones con el mismo nombre no se confunden.
          filter={(posicion, consulta) => {
            const item = items[Number(posicion)];
            return item ? matchScore(item.label, `${item.description ?? ''} ${item.keywords ?? ''}`, consulta) : 0;
          }}
        >
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyMessage}</CommandEmpty>
            <CommandGroup>
              {items.map((item, index) => (
                <CommandItem
                  key={item.value}
                  value={String(index)}
                  disabled={item.disabled}
                  onSelect={() => {
                    onValueChange(item.value);
                    cambiar(false);
                  }}
                >
                  <Check
                    className={cn(
                      'mr-2 h-4 w-4',
                      value === item.value ? 'opacity-100' : 'opacity-0'
                    )}
                  />
                  <div className="min-w-0">
                    <p className="break-words">{item.label}</p>
                    {item.description && (
                      <p className="truncate text-xs text-muted-foreground">
                        {item.description}
                      </p>
                    )}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
