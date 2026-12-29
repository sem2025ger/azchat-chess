import { readLegalOperator } from './readOperator';
export type { LegalOperator } from './readOperator';

export const legalOperator = readLegalOperator({
  VITE_LEGAL_NAME: import.meta.env.VITE_LEGAL_NAME,
  VITE_LEGAL_STREET: import.meta.env.VITE_LEGAL_STREET,
  VITE_LEGAL_CITY: import.meta.env.VITE_LEGAL_CITY,
  VITE_LEGAL_EMAIL: import.meta.env.VITE_LEGAL_EMAIL,
  VITE_LEGAL_PHONE: import.meta.env.VITE_LEGAL_PHONE,
});
