'use client';

import { useEffect, useRef } from 'react';

/** Un lector escribe cada carácter en pocos milisegundos; una persona, no. */
const MAX_MS_POR_TECLA = 45;
const MIN_LARGO = 6;

/**
 * Escucha un lector USB en toda la pantalla (O-28). Si el cursor estaba en otro campo —por ejemplo, la
 * cantidad—, le devuelve el valor que tenía: el código no debe quedar escrito como cantidad.
 */
export function useBarcodeScanner(onScan: (codigo: string) => void, activo = true) {
  const callback = useRef(onScan);
  callback.current = onScan;

  useEffect(() => {
    if (!activo) return;
    let texto = '';
    let inicio = 0;
    let ultima = 0;
    let campo: HTMLInputElement | HTMLTextAreaElement | null = null;
    let valorPrevio = '';

    const reiniciar = () => {
      texto = '';
      campo = null;
    };

    const alTeclear = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return reiniciar();
      const ahora = performance.now();
      if (e.key.length === 1) {
        if (!texto || ahora - ultima > MAX_MS_POR_TECLA * 2) {
          texto = '';
          inicio = ahora;
          const el = document.activeElement;
          campo = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : null;
          valorPrevio = campo?.value ?? '';
        }
        texto += e.key;
        ultima = ahora;
        return;
      }
      if (e.key !== 'Enter' && e.key !== 'Tab') return;
      const codigo = texto;
      const rapido = codigo.length >= MIN_LARGO && ahora - ultima <= MAX_MS_POR_TECLA * 4 && (ultima - inicio) / (codigo.length - 1) <= MAX_MS_POR_TECLA;
      const destino = campo;
      reiniciar();
      // Con una ventana abierta el código es para esa ventana.
      if (!rapido || document.querySelector('[role="dialog"],[role="alertdialog"]')) return;
      e.preventDefault();
      e.stopPropagation();
      if (destino?.isConnected) {
        const proto = destino instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(destino, valorPrevio);
        destino.dispatchEvent(new Event('input', { bubbles: true }));
      }
      // Después de que la pantalla recupere el valor del campo: si no, contaría el código como cantidad.
      window.setTimeout(() => callback.current(codigo), 0);
    };

    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [activo]);
}
