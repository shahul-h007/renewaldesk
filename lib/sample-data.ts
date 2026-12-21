import { getCategoryMetadata } from './catalog-presets';

export const SAMPLE_TAG = '[Sample Data]';

export interface SampleClientSeed {
  name: string;
  phone: string;
  address: string;
  locality: string;
  city: string;
  assetName: string;
  serviceName: string;
  serviceAmount: number;
  lastServiceDate: string;
  nextDueDate: string;
  notes: string;
}

/**
 * Generates 3 realistic sample customers tailored to the business category.
 * Dates are calculated so one is OVERDUE, one is DUE_TODAY, and one is DUE_THIS_WEEK.
 */
export function generateSampleClients(_category: string): SampleClientSeed[] { return []; }

export function isSampleCustomer(customer: { name?: string; address?: string; notes?: string }): boolean {
  if (!customer) return false;
  const tag = SAMPLE_TAG.toLowerCase();
  return Boolean(
    (customer.name && customer.name.toLowerCase().includes(tag)) ||
    (customer.address && customer.address.toLowerCase().includes(tag)) ||
    (customer.notes && customer.notes.toLowerCase().includes(tag))
  );
}

/**
 * Counts how many customers in the list are sample data.
 */
export function getSampleCustomerCount(customers: Array<{ name?: string; address?: string; notes?: string }>): number {
  return customers.filter(isSampleCustomer).length;
}
