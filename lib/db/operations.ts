import { createClient } from '../supabase/client';
import { Customer, Asset, ServiceRecord, ServiceCatalogItem, WhatsAppTemplate, BusinessProfile, FollowUpStatus, IntervalUnit, CompletedServiceRecord } from '../types';
import { calculateDueStatus, calculateNextDueDate } from '../due-date-engine';
import { getCategoryMetadata, getInitialTemplatesForCategory, getCanonicalCategoryLabel } from '../catalog-presets';
import { DbCustomer, DbAsset, DbServiceType, DbServiceSchedule, DbReminder, DbMessageTemplate, DbBusiness, DbServiceRecord } from './types';
import {
  checkBusinessCustomerCapacity,
  CustomerLimitReachedError,
  TrialNotStartedError,
  TrialExpiredError,
} from '../billing/limits';

/**
 * Fetch all operational data for a given business from Supabase.
 */
export async function fetchBusinessData(businessId: string) {
  const supabase = createClient();

  const [
    custRes,
    assetRes,
    typeRes,
    schedRes,
    remindRes,
    tplRes,
    bizRes,
    historyRes,
  ] = await Promise.all([
    supabase.from('customers').select('*').eq('business_id', businessId).is('archived_at', null).order('created_at', { ascending: false }),
    supabase.from('assets').select('*').eq('business_id', businessId),
    supabase.from('service_types').select('*').eq('business_id', businessId).order('created_at', { ascending: true }),
    supabase.from('service_schedules').select('*').eq('business_id', businessId),
    supabase.from('reminders').select('*').eq('business_id', businessId),
    supabase.from('message_templates').select('*').eq('business_id', businessId),
    supabase.from('businesses').select('*').eq('id', businessId).maybeSingle(),
    supabase.from('service_records').select('*').eq('business_id', businessId).order('service_date', { ascending: false }),
  ]);

  if (custRes.error) throw custRes.error;
  if (assetRes.error) throw assetRes.error;
  if (typeRes.error) throw typeRes.error;
  if (schedRes.error) throw schedRes.error;
  if (remindRes.error) throw remindRes.error;
  if (tplRes.error) throw tplRes.error;
  if (bizRes.error) throw bizRes.error;
  if (historyRes.error) throw historyRes.error;
  if (!bizRes.data) {
    throw new Error('The active business workspace could not be found. Please sign in again or select a valid workspace.');
  }

  const dbCustomers: DbCustomer[] = custRes.data || [];
  const dbAssets: DbAsset[] = assetRes.data || [];
  const dbTypes: DbServiceType[] = typeRes.data || [];
  const dbSchedules: DbServiceSchedule[] = schedRes.data || [];
  const dbReminders: DbReminder[] = remindRes.data || [];
  const dbTemplates: DbMessageTemplate[] = tplRes.data || [];
  const dbBiz: DbBusiness | null = bizRes.data;
  const dbRecords: DbServiceRecord[] = historyRes.data || [];

  // Map to frontend Customer model
  const customers: Customer[] = dbCustomers.map(mapDbCustomerToApp);

  // Map to frontend Asset model
  const assets: Asset[] = dbAssets.map(mapDbAssetToApp);

  // Map to frontend Catalog model
  const catalog: ServiceCatalogItem[] = dbTypes.map(mapDbServiceTypeToApp);

  // Map to frontend ServiceRecord / Follow-up list
  const services: ServiceRecord[] = dbSchedules.map((s) => {
    const reminder = dbReminders.find((r) => r.schedule_id === s.id);
    return mapDbScheduleToApp(s, reminder, catalog);
  });

  // Map to frontend WhatsApp Templates
  const templates: WhatsAppTemplate[] = dbTemplates.map((tpl) => ({
    id: tpl.id,
    name: tpl.name,
    type: tpl.template_type,
    templateText: tpl.message_body,
  }));

  // Map to frontend Service History (completed records)
  const serviceHistory: CompletedServiceRecord[] = dbRecords.map((r) => ({
    id: r.id,
    customerId: r.customer_id,
    assetId: r.asset_id || undefined,
    serviceTypeId: r.service_type_id || undefined,
    serviceName: r.service_name,
    serviceDate: r.service_date,
    feeCharged: Number(r.fee_charged) || 0,
    status: r.status,
    notes: r.notes || undefined,
    createdAt: r.created_at,
  }));

  // Map to frontend Business profile
  const business: BusinessProfile = {
    name: dbBiz?.name || 'My Service Business',
    phone: dbBiz?.phone || '',
    email: dbBiz?.email || '',
    industry: getCanonicalCategoryLabel(dbBiz?.business_type),
    city: dbBiz?.address || 'Kochi',
    currency: dbBiz?.currency || '₹',
    defaultIntervalMonths: dbBiz?.default_interval_months || 6,
    timezone: dbBiz?.timezone || 'Asia/Kolkata',
  };

  return {
    customers,
    assets,
    services,
    catalog,
    templates,
    business,
    serviceHistory,
  };
}

/**
 * Add a new customer, their appliance asset, and initial service schedule in Supabase.
 */
export async function createCustomerInDb(
  businessId: string,
  custData: Omit<Customer, 'id' | 'createdAt'>,
  assetData: Omit<Asset, 'id' | 'customerId'>,
  serviceData: Omit<ServiceRecord, 'id' | 'customerId' | 'assetId' | 'urgency'>
) {
  const supabase = createClient();

  // 0. Enforce active-customer capacity and trial entitlement limit
  const capacity = await checkBusinessCustomerCapacity(supabase, businessId, 1);
  if (!capacity.allowed) {
    if (capacity.trialStatus === 'not_started') {
      throw new TrialNotStartedError();
    }
    if (capacity.isTrialExpired || capacity.trialStatus === 'expired') {
      throw new TrialExpiredError();
    }
    throw new CustomerLimitReachedError(capacity.currentCount, capacity.maxCapacity, capacity.planName);
  }

  // 1. Insert customer
  const { data: customerRow, error: custErr } = await supabase
    .from('customers')
    .insert({
      business_id: businessId,
      name: custData.name.trim(),
      phone: custData.phone.trim(),
      email: custData.email?.trim() || null,
      address: custData.address?.trim() || null,
      locality: custData.locality?.trim() || null,
      city: custData.city?.trim() || null,
      pincode: custData.pincode?.trim() || null,
      landmark: custData.landmark?.trim() || null,
    })
    .select()
    .single();

  if (custErr) throw custErr;

  let assetRow: any = null;
  let scheduleRow: any = null;

  try {
    // 2. Insert asset
    const { data: createdAsset, error: assetErr } = await supabase
      .from('assets')
      .insert({
        business_id: businessId,
        customer_id: customerRow.id,
        asset_type: assetData.name || 'Air Conditioner',
        capacity: assetData.capacity || null,
        location: assetData.location || null,
      })
      .select()
      .single();

    if (assetErr) throw assetErr;
    assetRow = createdAsset;

    // 3. Find service type if available
    const { data: serviceTypeRow } = await supabase
      .from('service_types')
      .select('id')
      .eq('business_id', businessId)
      .ilike('name', serviceData.serviceName.trim())
      .maybeSingle();

    // 4. Insert service schedule
    const { data: createdSchedule, error: schedErr } = await supabase
      .from('service_schedules')
      .insert({
        business_id: businessId,
        customer_id: customerRow.id,
        asset_id: assetRow.id,
        service_type_id: serviceTypeRow?.id || null,
        service_name: serviceData.serviceName,
        last_service_date: serviceData.lastServiceDate || null,
        next_due_date: serviceData.nextDueDate,
        interval_value: serviceData.intervalValue || serviceData.intervalMonths || 6,
        interval_unit: serviceData.intervalUnit || 'MONTHS',
        status: 'ACTIVE',
      })
      .select()
      .single();

    if (schedErr) throw schedErr;
    scheduleRow = createdSchedule;

    // 5. Insert initial reminder
    const { error: remindErr } = await supabase
      .from('reminders')
      .insert({
        business_id: businessId,
        customer_id: customerRow.id,
        schedule_id: scheduleRow.id,
        due_date: serviceData.nextDueDate,
        status: 'NOT_CONTACTED',
      });

    if (remindErr) throw remindErr;

    // 6. Log activity
    await supabase.from('activities').insert({
      business_id: businessId,
      customer_id: customerRow.id,
      action_type: 'CUSTOMER_CREATED',
      description: `Added customer ${customerRow.name} with ${scheduleRow.service_name} due on ${scheduleRow.next_due_date}`,
    });

    return { customerRow, assetRow, scheduleRow };
  } catch (err) {
    // Best-effort compensating cleanup in reverse dependency order. Client-side
    // Supabase calls cannot provide a multi-table transaction, so report any
    // cleanup failure rather than silently claiming rollback was complete.
    const cleanupErrors: string[] = [];

    try {
      if (scheduleRow?.id) {
        const { error } = await supabase
          .from('reminders')
          .delete()
          .eq('schedule_id', scheduleRow.id)
          .eq('business_id', businessId);
        if (error) cleanupErrors.push(`reminders: ${error.message}`);

        const { error: scheduleDeleteError } = await supabase
          .from('service_schedules')
          .delete()
          .eq('id', scheduleRow.id)
          .eq('business_id', businessId);
        if (scheduleDeleteError) cleanupErrors.push(`service schedule: ${scheduleDeleteError.message}`);
      }

      if (assetRow?.id) {
        const { error } = await supabase
          .from('assets')
          .delete()
          .eq('id', assetRow.id)
          .eq('business_id', businessId);
        if (error) cleanupErrors.push(`asset: ${error.message}`);
      }

      const { error: customerDeleteError } = await supabase
        .from('customers')
        .delete()
        .eq('id', customerRow.id)
        .eq('business_id', businessId);
      if (customerDeleteError) cleanupErrors.push(`customer: ${customerDeleteError.message}`);
    } catch (cleanupError: any) {
      cleanupErrors.push(cleanupError?.message || 'Unexpected cleanup failure');
    }

    if (cleanupErrors.length > 0) {
      const originalMessage = err instanceof Error ? err.message : String(err);
      throw new Error(`${originalMessage}. Cleanup may be incomplete; refresh the workspace and review this customer before retrying. ${cleanupErrors.join('; ')}`);
    }
    throw err;
  }
}

/**
 * Update customer details in the database.
 */
export async function updateCustomerInDb(businessId: string, customer: Customer) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('customers')
    .update({
      name: customer.name.trim(),
      phone: customer.phone.trim(),
      email: customer.email?.trim() || null,
      address: customer.address?.trim() || null,
      locality: customer.locality?.trim() || null,
      city: customer.city?.trim() || null,
      pincode: customer.pincode?.trim() || null,
      landmark: customer.landmark?.trim() || null,
      notes: customer.notes?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', customer.id)
    .eq('business_id', businessId)
    .select('id')
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('Customer was not found in this workspace or cannot be updated.');
}

/**
 * Archive (soft-delete) a customer and cancel their active schedules in the database.
 */
export async function archiveCustomerInDb(businessId: string, customerId: string) {
  const supabase = createClient();
  
  // 1. Mark customer as archived
  const { data: archivedCustomer, error: custErr } = await supabase
    .from('customers')
    .update({
      archived_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', customerId)
    .eq('business_id', businessId)
    .select('id')
    .maybeSingle();

  if (custErr) throw custErr;
  if (!archivedCustomer) throw new Error('Customer was not found in this workspace or cannot be archived.');

  // 2. Mark active schedules as cancelled
  const { error: scheduleErr } = await supabase
    .from('service_schedules')
    .update({
      status: 'CANCELLED',
      updated_at: new Date().toISOString(),
    })
    .eq('customer_id', customerId)
    .eq('business_id', businessId);

  if (scheduleErr) throw scheduleErr;

  // 3. Log activity
  await supabase.from('activities').insert({
    business_id: businessId,
    customer_id: customerId,
    action_type: 'CUSTOMER_ARCHIVED',
    description: `Archived customer ${customerId}`,
  });
}

/**
 * Hard-delete a customer and all related records (assets, schedules, reminders, activities).
 * Used for removing sample data so it never counts toward capacity or shows in Archived.
 */
export async function hardDeleteCustomerInDb(businessId: string, customerId: string) {
  const supabase = createClient();

  // 1. Delete activities referencing this customer
  try {
    await supabase
      .from('activities')
      .delete()
      .eq('business_id', businessId)
      .eq('customer_id', customerId);
  } catch (err) {
    console.warn('Could not clean activities before customer deletion:', err);
  }

  // 2. Delete customer record. ON DELETE CASCADE cleans up assets, service_schedules, reminders, and service_records.
  const { error } = await supabase
    .from('customers')
    .delete()
    .eq('business_id', businessId)
    .eq('id', customerId);

  if (error) {
    console.error('Error hard-deleting customer from DB:', error);
    throw error;
  }

  return { success: true };
}

/**
 * Reactivate an archived customer (subject to active capacity check).
 */
export async function reactivateCustomerInDb(businessId: string, customerId: string) {
  const supabase = createClient();

  // Enforce customer capacity and trial entitlement check
  const capacity = await checkBusinessCustomerCapacity(supabase, businessId, 1);
  if (!capacity.allowed) {
    if (capacity.trialStatus === 'not_started') {
      throw new TrialNotStartedError();
    }
    if (capacity.isTrialExpired || capacity.trialStatus === 'expired') {
      throw new TrialExpiredError();
    }
    throw new CustomerLimitReachedError(capacity.currentCount, capacity.maxCapacity, capacity.planName);
  }

  // 1. Unarchive customer record
  const { data: reactivatedCustomer, error: custErr } = await supabase
    .from('customers')
    .update({
      archived_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', customerId)
    .eq('business_id', businessId)
    .select('id')
    .maybeSingle();

  if (custErr) throw custErr;
  if (!reactivatedCustomer) throw new Error('Customer was not found in this workspace or cannot be reactivated.');

  // 2. Restore their service schedules back to ACTIVE
  const { data: restoredSchedules, error: schedErr } = await supabase
    .from('service_schedules')
    .update({
      status: 'ACTIVE',
      updated_at: new Date().toISOString(),
    })
    .eq('customer_id', customerId)
    .eq('business_id', businessId)
    .select('id, next_due_date');

  if (schedErr) throw schedErr;

  // 3. Ensure corresponding reminder rows exist and are active for these schedules
  if (restoredSchedules && restoredSchedules.length > 0) {
    for (const sched of restoredSchedules) {
      const { data: existingReminders } = await supabase
        .from('reminders')
        .select('id')
        .eq('schedule_id', sched.id)
        .eq('business_id', businessId);

      if (!existingReminders || existingReminders.length === 0) {
        await supabase.from('reminders').insert({
          business_id: businessId,
          customer_id: customerId,
          schedule_id: sched.id,
          due_date: sched.next_due_date,
          status: 'NOT_CONTACTED',
        });
      }
    }
  }

  // 4. Log activity
  await supabase.from('activities').insert({
    business_id: businessId,
    customer_id: customerId,
    action_type: 'CUSTOMER_REACTIVATED',
    description: `Reactivated customer ${customerId}`,
  });
}

/**
 * Fetch archived customers for the active business workspace.
 */
export async function fetchArchivedCustomersInDb(businessId: string): Promise<Customer[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('customers')
    .select('*')
    .eq('business_id', businessId)
    .not('archived_at', 'is', null)
    .order('archived_at', { ascending: false });

  if (error) throw error;
  return (data || []).map(mapDbCustomerToApp);
}

/**
 * Bulk import normalized customers, assets, and service schedules from CSV rows into the database.
 */
export interface CsvImportOutcome {
  importedCount: number;
  failedCount: number;
  errors: string[];
}

export async function importCustomersFromCSVInDb(
  businessId: string,
  validRows: any[]
): Promise<CsvImportOutcome> {
  const supabase = createClient();
  const capacity = await checkBusinessCustomerCapacity(supabase, businessId, validRows.length);

  // If trial not started or expired, or already at capacity, reject early with clear message
  if (!capacity.allowed || capacity.remainingCapacity <= 0) {
    let reason = `Active customer plan limit reached (${capacity.currentCount}/${capacity.maxCapacity} in ${capacity.planName}). Upgrade your plan or archive inactive records to import customer records.`;
    if (capacity.trialStatus === 'not_started') {
      reason = 'Free trial has not been activated. Click "Start 14-Day Free Trial" before importing customer records.';
    } else if (capacity.isTrialExpired || capacity.trialStatus === 'expired') {
      reason = 'Your 14-day free trial has expired. Upgrade to a paid plan to import customer records.';
    }
    return {
      importedCount: 0,
      failedCount: validRows.length,
      errors: [reason],
    };
  }

  let importedCount = 0;
  let failedCount = 0;
  const errors: string[] = [];
  const maxCanImport = capacity.remainingCapacity;

  // Resolve business category and catalog defaults to avoid AC-specific hardcoding
  let defaultServiceName = 'Periodic Routine Service';
  let defaultAssetLabel = 'Primary Asset';
  let defaultAmount = 1200;
  let defaultInterval = 6;

  try {
    const [bizRes, sTypeRes] = await Promise.all([
      supabase.from('businesses').select('business_type').eq('id', businessId).maybeSingle(),
      supabase.from('service_types').select('name, typical_fee, interval_value').eq('business_id', businessId).eq('is_active', true).limit(1),
    ]);

    const categoryMeta = getCategoryMetadata(bizRes.data?.business_type);
    defaultAssetLabel = categoryMeta.assetLabel;

    if (sTypeRes.data && sTypeRes.data.length > 0) {
      defaultServiceName = sTypeRes.data[0].name;
      defaultAmount = Number(sTypeRes.data[0].typical_fee) || 1200;
      defaultInterval = Number(sTypeRes.data[0].interval_value) || 6;
    } else if (categoryMeta.services.length > 0) {
      defaultServiceName = categoryMeta.services[0].name;
      defaultAmount = categoryMeta.services[0].typicalPrice;
      defaultInterval = categoryMeta.services[0].intervalValue;
    }
  } catch (lookupErr) {
    console.warn('Could not resolve business service types for CSV defaults:', lookupErr);
  }

  for (let index = 0; index < validRows.length; index++) {
    const row = validRows[index];
    const norm = row.normalized;
    if (!norm) continue;

    // Check if remaining capacity for this batch is exhausted
    if (importedCount >= maxCanImport) {
      failedCount++;
      if (errors.length < 5) {
        errors.push(`CSV row ${index + 1}: Skipped because active customer limit (${capacity.maxCapacity} in ${capacity.planName}) was reached. Upgrade your plan to import remaining customers.`);
      }
      continue;
    }

    try {
      await createCustomerInDb(
        businessId,
        {
          name: norm.name,
          phone: norm.phone,
          address: norm.address || '',
          locality: norm.locality || norm.address || undefined,
          city: norm.city || undefined,
          pincode: norm.pincode || undefined,
          landmark: norm.landmark || undefined,
        },
        {
          name: norm.assetName || defaultAssetLabel,
        },
        {
          serviceName: norm.serviceName || defaultServiceName,
          lastServiceDate: norm.lastServiceDate || '',
          nextDueDate: norm.nextDueDate,
          intervalMonths: defaultInterval,
          serviceAmount: norm.serviceAmount || defaultAmount,
          followUpStatus: 'NOT_CONTACTED',
        }
      );
      importedCount++;
    } catch (err: any) {
      failedCount++;
      if (errors.length < 5) {
        errors.push(`CSV row ${index + 1}: ${err?.message || 'Unable to save this customer.'}`);
      }
    }
  }

  return { importedCount, failedCount, errors };
}

/**
 * Update follow-up status on a reminder/schedule.
 */
export async function updateFollowUpStatusInDb(
  businessId: string,
  scheduleId: string,
  status: FollowUpStatus
) {
  const supabase = createClient();

  const updates: Record<string, any> = {
    status,
    updated_at: new Date().toISOString(),
  };

  if (status === 'CONTACTED') {
    updates.contacted_at = new Date().toISOString();
  } else if (status === 'BOOKED') {
    updates.booked_at = new Date().toISOString();
  }

  const { data, error } = await supabase
    .from('reminders')
    .update(updates)
    .eq('business_id', businessId)
    .eq('schedule_id', scheduleId)
    .select('id')
    .limit(1);

  if (error) throw error;
  if (!data || data.length === 0) throw new Error('No reminder was found for this service cycle in the active workspace.');
}

/**
 * Mark a service completed, record history, and push next due date forward.
 */
export async function markServiceCompletedInDb(
  businessId: string,
  scheduleId: string,
  completedDate: string,
  amountCollected: number,
  intervalVal: number,
  intervalUnit: IntervalUnit
) {
  const supabase = createClient();

  // 1. Fetch the schedule
  const { data: schedule, error: schedFetchErr } = await supabase
    .from('service_schedules')
    .select('*')
    .eq('business_id', businessId)
    .eq('id', scheduleId)
    .single();

  if (schedFetchErr) throw schedFetchErr;

  // Calculate next due date
  const nextDueDate = calculateNextDueDate(completedDate, intervalVal, intervalUnit);

  // 2. Insert service record
  const { error: recErr } = await supabase
    .from('service_records')
    .insert({
      business_id: businessId,
      customer_id: schedule.customer_id,
      asset_id: schedule.asset_id,
      service_type_id: schedule.service_type_id,
      service_name: schedule.service_name,
      service_date: completedDate,
      fee_charged: amountCollected,
      status: 'COMPLETED',
      notes: `Service marked complete. Fee collected: ${amountCollected}`,
    });

  if (recErr) throw recErr;

  // 3. Update the schedule with new due date
  const { error: schedUpdateErr } = await supabase
    .from('service_schedules')
    .update({
      last_service_date: completedDate,
      next_due_date: nextDueDate,
      interval_value: intervalVal,
      interval_unit: intervalUnit,
      updated_at: new Date().toISOString(),
    })
    .eq('id', scheduleId);

  if (schedUpdateErr) throw schedUpdateErr;

  // 4. Update reminder
  const { error: remErr } = await supabase
    .from('reminders')
    .update({
      due_date: nextDueDate,
      status: 'NOT_CONTACTED',
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('schedule_id', scheduleId);

  if (remErr) throw remErr;

  // 5. Log activity
  await supabase.from('activities').insert({
    business_id: businessId,
    customer_id: schedule.customer_id,
    action_type: 'SERVICE_COMPLETED',
    description: `Completed ${schedule.service_name} (₹${amountCollected}). Next due on ${nextDueDate}.`,
  });

  return { nextDueDate };
}

/**
 * Add a new service type to the database with duplicate name prevention.
 */
export async function addServiceTypeInDb(
  businessId: string,
  data: Omit<ServiceCatalogItem, 'id'>
) {
  const supabase = createClient();
  const trimmedName = data.name.trim();

  // Duplicate check
  const { data: existing } = await supabase
    .from('service_types')
    .select('id')
    .eq('business_id', businessId)
    .ilike('name', trimmedName)
    .maybeSingle();

  if (existing) {
    throw new Error(`A service type named "${trimmedName}" already exists.`);
  }

  const { data: created, error } = await supabase
    .from('service_types')
    .insert({
      business_id: businessId,
      name: trimmedName,
      description: data.description?.trim() || null,
      interval_value: data.intervalValue,
      interval_unit: data.intervalUnit,
      typical_fee: data.typicalPrice,
      is_active: data.isActive,
    })
    .select()
    .single();

  if (error) throw error;

  return {
    id: created.id,
    name: created.name,
    description: created.description || undefined,
    intervalValue: created.interval_value,
    intervalUnit: created.interval_unit,
    defaultIntervalMonths: created.interval_unit === 'YEARS' ? created.interval_value * 12 : (created.interval_unit === 'DAYS' ? Math.max(1, Math.round(created.interval_value / 30)) : created.interval_value),
    typicalPrice: Number(created.typical_fee),
    isActive: created.is_active,
  };
}

/**
 * Update an existing service type in the database.
 */
export async function updateServiceTypeInDb(
  businessId: string,
  updatedItem: ServiceCatalogItem,
  updateExistingSchedules = false
) {
  const supabase = createClient();
  const trimmedName = updatedItem.name.trim();

  // Check duplicate
  const { data: existing } = await supabase
    .from('service_types')
    .select('id')
    .eq('business_id', businessId)
    .neq('id', updatedItem.id)
    .ilike('name', trimmedName)
    .maybeSingle();

  if (existing) {
    throw new Error(`Another service type named "${trimmedName}" already exists.`);
  }

  const { error } = await supabase
    .from('service_types')
    .update({
      name: trimmedName,
      description: updatedItem.description?.trim() || null,
      interval_value: updatedItem.intervalValue,
      interval_unit: updatedItem.intervalUnit,
      typical_fee: updatedItem.typicalPrice,
      is_active: updatedItem.isActive,
      updated_at: new Date().toISOString(),
    })
    .eq('id', updatedItem.id)
    .eq('business_id', businessId);

  if (error) throw error;

  // Optional: Update existing upcoming schedules if explicitly opted in
  if (updateExistingSchedules) {
    const { data: schedules } = await supabase
      .from('service_schedules')
      .select('id, last_service_date')
      .eq('business_id', businessId)
      .eq('service_type_id', updatedItem.id)
      .eq('status', 'ACTIVE');

    if (schedules && schedules.length > 0) {
      for (const s of schedules) {
        const baseDate = s.last_service_date || new Date().toISOString().split('T')[0];
        const newDue = calculateNextDueDate(baseDate, updatedItem.intervalValue, updatedItem.intervalUnit);
        await supabase
          .from('service_schedules')
          .update({
            next_due_date: newDue,
            interval_value: updatedItem.intervalValue,
            interval_unit: updatedItem.intervalUnit,
            updated_at: new Date().toISOString(),
          })
          .eq('id', s.id);

        await supabase
          .from('reminders')
          .update({ due_date: newDue })
          .eq('schedule_id', s.id);
      }
    }
  }
}

/**
 * Delete or deactivate service type (safety rule: deactivate if referenced).
 */
export async function deleteServiceTypeInDb(businessId: string, id: string) {
  const supabase = createClient();

  // Check if referenced
  const { count: recordCount } = await supabase
    .from('service_records')
    .select('id', { count: 'exact', head: true })
    .eq('service_type_id', id);

  const { count: scheduleCount } = await supabase
    .from('service_schedules')
    .select('id', { count: 'exact', head: true })
    .eq('service_type_id', id);

  const isReferenced = (recordCount && recordCount > 0) || (scheduleCount && scheduleCount > 0);

  if (isReferenced) {
    // Deactivate instead
    await supabase
      .from('service_types')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('business_id', businessId);

    return {
      success: false,
      reason: 'Cannot delete because it is referenced by existing customer records. It has been deactivated instead.',
    };
  }

  const { error } = await supabase
    .from('service_types')
    .delete()
    .eq('id', id)
    .eq('business_id', businessId);

  if (error) throw error;
  return { success: true };
}

/**
 * Toggle active status of a service type.
 */
export async function toggleServiceTypeStatusInDb(businessId: string, id: string, currentStatus: boolean) {
  const supabase = createClient();
  const { error } = await supabase
    .from('service_types')
    .update({ is_active: !currentStatus, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('business_id', businessId);

  if (error) throw error;
}

/**
 * Update an existing message template in Supabase.
 */
export async function updateMessageTemplateInDb(businessId: string, template: WhatsAppTemplate) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('message_templates')
    .update({
      name: template.name.trim(),
      message_body: template.templateText,
      updated_at: new Date().toISOString(),
    })
    .eq('id', template.id)
    .eq('business_id', businessId)
    .select('id')
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('Message template was not found in this workspace or cannot be updated.');
}

/**
 * Create a new message template in Supabase scoped to the active workspace.
 */
export async function createMessageTemplateInDb(
  businessId: string,
  template: Omit<WhatsAppTemplate, 'id'>
): Promise<WhatsAppTemplate> {
  const supabase = createClient();
  let insertType = template.type;

  let { data, error } = await supabase
    .from('message_templates')
    .insert({
      business_id: businessId,
      name: template.name.trim(),
      template_type: insertType,
      message_body: template.templateText,
      is_active: true,
    })
    .select()
    .single();

  // If the remote check constraint rejects 'CUSTOM' before migration 20261021 is applied,
  // provide a clear error message without silently saving as DUE_SOON.
  if (error && error.code === '23514' && insertType === 'CUSTOM') {
    throw new Error(
      'Custom template support requires database migration 20261021_allow_custom_template_type.sql. Please run this migration in your Supabase SQL Editor.'
    );
  }

  if (error) throw error;
  if (!data) throw new Error('Failed to create message template in database.');

  return {
    id: data.id,
    name: data.name,
    type: data.template_type,
    templateText: data.message_body,
  };
}

/**
 * Delete a message template from Supabase scoped to the active workspace.
 */
export async function deleteMessageTemplateInDb(businessId: string, templateId: string): Promise<void> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('message_templates')
    .delete()
    .eq('id', templateId)
    .eq('business_id', businessId)
    .select('id')
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new Error('Message template was not found in this workspace or cannot be deleted.');
  }
}

/**
 * Restores category default templates for the workspace, updating the 5 core lifecycle templates
 * while safely preserving any user-created custom templates.
 */
export async function restoreDefaultMessageTemplatesInDb(
  businessId: string,
  category?: string | null
): Promise<WhatsAppTemplate[]> {
  const supabase = createClient();
  const starterPresets = getInitialTemplatesForCategory(category);

  // Fetch current workspace templates
  const { data: existing, error: fetchErr } = await supabase
    .from('message_templates')
    .select('*')
    .eq('business_id', businessId);

  if (fetchErr) throw fetchErr;

  const currentList = existing || [];

  for (const starter of starterPresets) {
    const found = currentList.find((t) => t.template_type === starter.type);
    if (found) {
      const { error: updErr } = await supabase
        .from('message_templates')
        .update({
          name: starter.name,
          message_body: starter.templateText,
          updated_at: new Date().toISOString(),
        })
        .eq('id', found.id)
        .eq('business_id', businessId);
      if (updErr) throw updErr;
    } else {
      const { error: insErr } = await supabase
        .from('message_templates')
        .insert({
          business_id: businessId,
          name: starter.name,
          template_type: starter.type,
          message_body: starter.templateText,
          is_active: true,
        });
      if (insErr) throw insErr;
    }
  }

  // Fetch and return the updated workspace list
  const { data: refreshed, error: refErr } = await supabase
    .from('message_templates')
    .select('*')
    .eq('business_id', businessId)
    .order('created_at', { ascending: true });

  if (refErr) throw refErr;

  return (refreshed || []).map((t) => ({
    id: t.id,
    name: t.name,
    type: t.template_type,
    templateText: t.message_body,
  }));
}

/**
 * Update business profile settings.
 */
export async function updateBusinessInDb(businessId: string, biz: BusinessProfile) {
  const supabase = createClient();
  const canonicalCategory = getCanonicalCategoryLabel(biz.industry);
  const { data, error } = await supabase
    .from('businesses')
    .update({
      name: biz.name.trim(),
      phone: biz.phone?.trim() || null,
      email: biz.email?.trim() || null,
      business_type: canonicalCategory,
      address: biz.city,
      currency: biz.currency,
      default_interval_months: biz.defaultIntervalMonths,
      updated_at: new Date().toISOString(),
    })
    .eq('id', businessId)
    .select('id')
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('Business profile was not found or cannot be updated.');
}

/**
 * Map a database customer row to the application Customer domain model.
 */
export function mapDbCustomerToApp(c: DbCustomer): Customer {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    email: c.email || undefined,
    address: c.address || '',
    locality: c.locality || undefined,
    city: c.city || undefined,
    pincode: c.pincode || undefined,
    landmark: c.landmark || undefined,
    notes: c.notes || undefined,
    createdAt: c.created_at ? c.created_at.split('T')[0] : new Date().toISOString().split('T')[0],
  };
}

/**
 * Map a database asset row to the application Asset domain model.
 */
export function mapDbAssetToApp(a: DbAsset): Asset {
  return {
    id: a.id,
    customerId: a.customer_id,
    name: a.brand ? `${a.brand} ${a.asset_type}` : a.asset_type,
    model: a.model || undefined,
    capacity: a.capacity || undefined,
    location: a.location || undefined,
    installDate: a.installation_date || undefined,
    notes: a.notes || undefined,
  };
}

/**
 * Map a database service type row to the application ServiceCatalogItem model.
 */
export function mapDbServiceTypeToApp(t: DbServiceType): ServiceCatalogItem {
  return {
    id: t.id,
    name: t.name,
    description: t.description || undefined,
    intervalValue: t.interval_value,
    intervalUnit: t.interval_unit,
    defaultIntervalMonths:
      t.interval_unit === 'YEARS'
        ? t.interval_value * 12
        : t.interval_unit === 'DAYS'
        ? Math.max(1, Math.round(t.interval_value / 30))
        : t.interval_value,
    typicalPrice: Number(t.typical_fee),
    isActive: t.is_active,
  };
}

/**
 * Map a database service schedule row to the application ServiceRecord domain model.
 */
export function mapDbScheduleToApp(
  s: DbServiceSchedule,
  reminder?: DbReminder,
  catalog?: ServiceCatalogItem[]
): ServiceRecord {
  const dueDate = s.next_due_date;
  const catItem = catalog?.find((c) => c.name.toLowerCase() === s.service_name.toLowerCase());

  return {
    id: s.id,
    customerId: s.customer_id,
    assetId: s.asset_id || '',
    serviceName: s.service_name,
    lastServiceDate: s.last_service_date || '',
    nextDueDate: dueDate,
    intervalMonths:
      s.interval_unit === 'YEARS'
        ? s.interval_value * 12
        : s.interval_unit === 'DAYS'
        ? Math.max(1, Math.round(s.interval_value / 30))
        : s.interval_value,
    intervalValue: s.interval_value,
    intervalUnit: s.interval_unit,
    serviceAmount: catItem ? catItem.typicalPrice : 1200,
    urgency: calculateDueStatus(dueDate).urgency,
    followUpStatus: (reminder?.status || 'NOT_CONTACTED') as FollowUpStatus,
    lastContactedAt: reminder?.contacted_at || undefined,
    bookingDate: reminder?.booked_at || undefined,
    completedDate: reminder?.completed_at || undefined,
    notes: reminder?.notes || undefined,
  };
}

export { generateWhatsAppLink as buildWhatsAppFollowUpLink } from '../whatsapp';
