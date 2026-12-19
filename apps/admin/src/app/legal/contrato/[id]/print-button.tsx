"use client";
export function PrintButton() {
  return <button type="button" className="secondary no-print" onClick={() => window.print()}>Imprimir / guardar PDF</button>;
}
