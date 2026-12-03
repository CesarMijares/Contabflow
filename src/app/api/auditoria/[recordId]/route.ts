import { NextResponse } from 'next/server';

/**
 * La auditoría es inmutable: sus registros no se editan ni se eliminan.
 * Antes, un dueño o administrador podía cambiar o borrar el rastro de lo que hizo.
 */
const inmutable = () =>
  NextResponse.json(
    { error: 'Los registros de auditoría no se pueden editar ni eliminar.' },
    { status: 405, headers: { Allow: 'GET, POST' } }
  );

export async function PATCH() {
  return inmutable();
}

export async function DELETE() {
  return inmutable();
}
