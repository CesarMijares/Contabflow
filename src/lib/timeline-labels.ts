/**
 * Ubica las etiquetas de una línea de tiempo para que no se encimen.
 * Cada etiqueta prefiere una fila (arriba o abajo); si choca con otra ya ubicada,
 * prueba la otra fila; si tampoco cabe, se oculta (el punto sigue visible con su título).
 * Las etiquetas se procesan en el orden recibido: las primeras tienen prioridad.
 */
export type TimelineLabelInput = {
  id: string;
  /** Posición en la línea, de 0 a 1. */
  pos: number;
  text: string;
  prefer: 'top' | 'bottom';
  /** Si es true, solo usa su fila preferida (si no cabe, se oculta). */
  strict?: boolean;
};

export type TimelineLabelPlaced = TimelineLabelInput & {
  row: 'top' | 'bottom' | null;
  align: 'left' | 'center' | 'right';
};

export function layoutTimelineLabels(
  labels: TimelineLabelInput[],
  width: number,
  { charWidth = 6.6, gap = 10 } = {}
): TimelineLabelPlaced[] {
  const placed: Record<'top' | 'bottom', Array<[number, number]>> = { top: [], bottom: [] };

  return labels.map((label) => {
    const w = label.text.length * charWidth;
    const x = Math.min(1, Math.max(0, label.pos)) * width;
    let align: TimelineLabelPlaced['align'] = 'center';
    let start = x - w / 2;
    if (start < 0) {
      align = 'left';
      start = x;
    }
    if (start + w > width) {
      align = 'right';
      start = x - w;
    }
    const span: [number, number] = [start, start + w];
    const free = (row: 'top' | 'bottom') =>
      placed[row].every(([a, b]) => span[1] + gap <= a || span[0] >= b + gap);

    const other = label.prefer === 'top' ? 'bottom' : 'top';
    const order: Array<'top' | 'bottom'> = label.strict ? [label.prefer] : [label.prefer, other];
    const row = order.find(free) ?? null;
    if (row) placed[row].push(span);
    return { ...label, row, align };
  });
}
