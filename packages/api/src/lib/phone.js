// ── lib/phone.js ────────────────────────────────────────
// Normalização E.164 via google-libphonenumber.
// Retorna '+55...' ou null se o número for inválido.

import libpkg from 'google-libphonenumber';

const { PhoneNumberUtil, PhoneNumberFormat } = libpkg;
const phoneUtil = PhoneNumberUtil.getInstance();

// Telefone para ler numa mensagem ou na OS: '5588977772222' → '+55 88 97777-2222'.
// Fora do padrão brasileiro devolve o que veio, sem inventar.
export function foneLegivel(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  const n = d.length === 12 || d.length === 13 ? (d.startsWith('55') ? d.slice(2) : '') : d.length === 10 || d.length === 11 ? d : '';
  return n ? `+55 ${n.slice(0, 2)} ${n.slice(2, -4)}-${n.slice(-4)}` : String(raw || '');
}

/**
 * Converte um número cru para E.164.
 * @param {string} raw            - Número digitado (com ou sem +, DDI, etc.)
 * @param {string} defaultCountry - ISO 3166-1 alpha-2, padrão 'BR'
 * @returns {string|null}         - '+5588999999999' ou null
 */
export function normalizeToE164(raw, defaultCountry = 'BR') {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = phoneUtil.parseAndKeepRawInput(raw.trim(), defaultCountry);
    if (!phoneUtil.isValidNumber(parsed)) return null;
    return phoneUtil.format(parsed, PhoneNumberFormat.E164);
  } catch {
    return null;
  }
}
