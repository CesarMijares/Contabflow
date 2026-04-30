export function normalizeEcuadorRuc(value: string) {
  return value.replace(/\D/g, '').slice(0, 13);
}

export function validateEcuadorRuc(value: string) {
  const normalized = normalizeEcuadorRuc(value);

  if (!normalized) {
    return { ok: true, value: normalized, message: null };
  }

  if (!/^\d{13}$/.test(normalized)) {
    return {
      ok: false,
      value: normalized,
      message: 'El RUC ecuatoriano debe tener 13 caracteres numericos.',
    };
  }

  if (normalized.slice(10) === '000') {
    return {
      ok: false,
      value: normalized,
      message: 'Los ultimos 3 digitos del RUC corresponden al establecimiento y no pueden ser 000.',
    };
  }

  const thirdDigit = Number(normalized[2]);
  const isNaturalPerson = thirdDigit < 6;
  const isPublicEntity = thirdDigit === 6;
  const isPrivateCompany = thirdDigit === 9;

  if (!isNaturalPerson && !isPublicEntity && !isPrivateCompany) {
    return {
      ok: false,
      value: normalized,
      message: 'El tercer digito del RUC no corresponde a persona natural, entidad publica o sociedad.',
    };
  }

  return { ok: true, value: normalized, message: null };
}
