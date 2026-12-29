export interface LegalOperator { name: string; street: string; city: string; email: string; phone: string }

/**
 * The repository is public, so the operator's name and address never live in it.
 * They come from the build settings. Without all required values there are no legal
 * pages and no links to them, instead of a page with gaps.
 */
export function readLegalOperator(env: Record<string, unknown>): LegalOperator | null {
  const value = (key: string) => String(env[key] ?? '').trim();
  const operator = {
    name: value('VITE_LEGAL_NAME'),
    street: value('VITE_LEGAL_STREET'),
    city: value('VITE_LEGAL_CITY'),
    email: value('VITE_LEGAL_EMAIL'),
    phone: value('VITE_LEGAL_PHONE'),
  };
  const complete = operator.name && operator.street && /^\d{5} \S/.test(operator.city) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(operator.email);
  return complete ? operator : null;
}

export const legalOperator = readLegalOperator({
  VITE_LEGAL_NAME: import.meta.env.VITE_LEGAL_NAME,
  VITE_LEGAL_STREET: import.meta.env.VITE_LEGAL_STREET,
  VITE_LEGAL_CITY: import.meta.env.VITE_LEGAL_CITY,
  VITE_LEGAL_EMAIL: import.meta.env.VITE_LEGAL_EMAIL,
  VITE_LEGAL_PHONE: import.meta.env.VITE_LEGAL_PHONE,
});
