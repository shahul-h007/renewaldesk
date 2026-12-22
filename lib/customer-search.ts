import type { Customer } from './types';
import { sanitizeWhatsAppPhone } from './whatsapp';

// Build once per query. Keep partial numbers useful and compare complete pasted
// numbers in the same international format as the WhatsApp handoff.
export function customerSearch(input: string) {
  const text = input.trim().toLowerCase();
  const number = sanitizeWhatsAppPhone(text);
  const digits = /^\+?[\d\s().-]+$/.test(text) ? text.replace(/\D/g, '') : '';
  return (customer?: Customer, ...extra: (string | undefined)[]) => {
    if (!text) return true;
    const fields = [
      customer?.name,
      customer?.locality,
      customer?.address,
      customer?.landmark,
      customer?.city,
      customer?.pincode,
      ...extra,
    ];
    if (fields.some((value) => value?.toLowerCase().includes(text))) return true;
    if (!customer?.phone || !digits) return false;
    if (number) return number === sanitizeWhatsAppPhone(customer.phone);
    return customer.phone.replace(/\D/g, '').includes(digits);
  };
}
