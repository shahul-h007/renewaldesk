'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRenewalDesk } from '@/lib/store';
import { calculateNextDueDate, formatIntervalDisplay } from '@/lib/due-date-engine';
import { IntervalUnit } from '@/lib/types';
import { getCategoryMetadata } from '@/lib/catalog-presets';
import { normalizePhoneNumber } from '@/lib/csv-import';
import { Modal } from './ui/Modal';
import { Field, Choice } from './WorkspaceFields';
import s from './CustomerForm.module.css';
import { useToast } from './ui/Toast';
import {
  UserPlus,
  AlertCircle,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  MapPin,
  Wrench,
  Plus,
  RefreshCw,
} from 'lucide-react';

interface AddCustomerModalProps {
  suggested?: { name: string; phone: string; appliance: string };
  isOpen: boolean;
  onClose: () => void;
}

export function AddCustomerModal(props: AddCustomerModalProps) {
  return props.isOpen ? <CustomerForm {...props} /> : null;
}

function CustomerForm({ onClose, suggested }: AddCustomerModalProps) {
  const formId = React.useId();
  const [phoneTouched, setPhoneTouched] = useState(false);
  const errorRef = React.useRef<HTMLDivElement>(null);

  const { addCustomer, business, catalog, customers, isDatabaseMode } = useRenewalDesk();

  const categoryMeta = getCategoryMetadata(business?.industry);
  const toast = useToast();

  const sixMonthsAgo = () => {
    const d = new Date();
    d.setMonth(d.getMonth() - 6);
    return d.toISOString().split('T')[0];
  };

  // Section 1: Basics
  const [name, setName] = useState(suggested?.name || '');
  const [phone, setPhone] = useState(suggested?.phone || '');
  const [lastServiceDate, setLastServiceDate] = useState(suggested ? '' : sixMonthsAgo());

  const phoneValid = /^(?:(?:\+?91)|0)?\d{10}$/.test(phone.replace(/[\s()-]/g, ''));
  const normalizedPhone = normalizePhoneNumber(phone);
  const existingCustomerMatch = phoneValid
    ? customers.find((c) => normalizePhoneNumber(c.phone) === normalizedPhone)
    : null;

  const activeCatalog = catalog.filter((c) => c.isActive !== false);
  const choices = activeCatalog.length ? activeCatalog : categoryMeta.services;
  const defaultItem = choices[0];

  const [serviceName, setServiceName] = useState(
    defaultItem?.name || categoryMeta.services[0]?.name || 'Periodic Routine Service',
  );
  const [intervalValue, setIntervalValue] = useState(
    defaultItem?.intervalValue ?? categoryMeta.services[0]?.intervalValue ?? 6,
  );
  const [intervalUnit, setIntervalUnit] = useState<IntervalUnit>(
    defaultItem?.intervalUnit ?? categoryMeta.services[0]?.intervalUnit ?? 'MONTHS',
  );
  const [nextDueDate, setNextDueDate] = useState(() =>
    calculateNextDueDate(
      lastServiceDate,
      defaultItem?.intervalValue ?? categoryMeta.services[0]?.intervalValue ?? 6,
      defaultItem?.intervalUnit ?? categoryMeta.services[0]?.intervalUnit ?? 'MONTHS',
    ),
  );
  const [serviceAmount, setServiceAmount] = useState<number | string>(
    defaultItem?.typicalPrice ?? categoryMeta.services[0]?.typicalPrice ?? 1200,
  );

  // Section 2: More Details (Expandable)
  const [showMoreDetails, setShowMoreDetails] = useState(Boolean(suggested));
  const [address, setAddress] = useState('');
  const [locality, setLocality] = useState('');
  const [city, setCity] = useState(business?.city || '');
  const [pincode, setPincode] = useState('');
  const [landmark, setLandmark] = useState('');
  const [assetName, setAssetName] = useState(suggested?.appliance || '');
  const [capacity, setCapacity] = useState('');
  const [location, setLocation] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleServiceTypeChange = (selectedName: string) => {
    setServiceName(selectedName);
    const item = choices.find((c) => c.name === selectedName);
    if (item) {
      setServiceAmount(item.typicalPrice);
      setIntervalValue(item.intervalValue);
      setIntervalUnit(item.intervalUnit);
      if (lastServiceDate) {
        setNextDueDate(calculateNextDueDate(lastServiceDate, item.intervalValue, item.intervalUnit));
      }
    }
  };

  const handleLastDateChange = (val: string) => {
    setLastServiceDate(val);
    const autoNext = calculateNextDueDate(val, intervalValue, intervalUnit);
    setNextDueDate(autoNext);
  };

  const handleIntervalChange = (val: number, unit: IntervalUnit = intervalUnit) => {
    setIntervalValue(val);
    setIntervalUnit(unit);
    if (lastServiceDate) {
      setNextDueDate(calculateNextDueDate(lastServiceDate, val, unit));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phoneValid || !nextDueDate || isSubmitting) return;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const res = await addCustomer(
        {
          name: name.trim(),
          phone: phone.trim(),
          address: address.trim(),
          locality: locality.trim() || undefined,
          city: city.trim() || undefined,
          pincode: pincode.trim() || undefined,
          landmark: landmark.trim() || undefined,
        },
        {
          name: assetName.trim() || categoryMeta.assetLabel,
          capacity: capacity.trim(),
          location: location.trim(),
        },
        {
          serviceName: serviceName.trim(),
          lastServiceDate,
          nextDueDate,
          intervalMonths:
            intervalUnit === 'YEARS'
              ? intervalValue * 12
              : intervalUnit === 'DAYS'
                ? Math.max(1, Math.round(intervalValue / 30))
                : intervalValue,
          intervalValue,
          intervalUnit,
          serviceAmount: Number(serviceAmount),
          followUpStatus: 'NOT_CONTACTED',
        },
      );

      if (res.success) {
        toast.success(`${name.trim()} added successfully.`);
        onClose();
      } else {
        setSubmitError(res.error || 'Failed to save customer. Please check the details and try again.');
      }
    } catch (err: any) {
      setSubmitError(err?.message || 'An unexpected error occurred while saving.');
    } finally {
      setIsSubmitting(false);
    }
  };

  React.useEffect(() => {
    if (submitError) errorRef.current?.focus();
  }, [submitError]);

  const selected = choices.find((item) => item.name === serviceName) || defaultItem;
  const intervals = [
    { value: selected.intervalValue, unit: selected.intervalUnit },
    ...[3, 6, 12].map((value) => ({ value, unit: 'MONTHS' as const })),
  ].filter(
    ({ value, unit }, i, list) =>
      list.findIndex((opt) => opt.value === value && opt.unit === unit) === i,
  );
  const computedDue = calculateNextDueDate(lastServiceDate, intervalValue, intervalUnit);
  const customDue = Boolean(computedDue && computedDue !== nextDueDate);

  return (
    <Modal
      isOpen
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title="Add New Customer"
      icon={
        <span className={s.headerIcon}>
          <UserPlus size={21} />
        </span>
      }
      size="2xl"
      dataModal="add-customer"
      footer={
        <div className={s.actions}>
          <button type="button" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            disabled={isSubmitting || !name.trim() || !phoneValid || !nextDueDate}
          >
            {!isSubmitting && <Plus aria-hidden="true" size={18} />}
            {isSubmitting ? 'Saving…' : 'Save customer'}
          </button>
        </div>
      }
    >
      {submitError && (
        <div
          role="alert"
          tabIndex={-1}
          ref={errorRef}
          className="mb-4 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5 shadow-2xs"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-bold text-red-900">Unable to save customer</p>
            <p className="text-red-700 mt-0.5">{submitError}</p>
            {(submitError.toLowerCase().includes('capacity') ||
              submitError.toLowerCase().includes('limit') ||
              submitError.toLowerCase().includes('trial')) && (
              <div className="pt-2">
                <Link
                  href={submitError.toLowerCase().includes('start') ? '/billing' : '/billing#plans'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] shadow-xs"
                >
                  <span>
                    {submitError.toLowerCase().includes('start')
                      ? 'Start 14-Day Free Trial'
                      : 'Upgrade Plan'}
                  </span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      <form id={formId} className={s.form} onSubmit={handleSubmit} autoComplete="off">
        <div className={s.pair}>
          <Field
            label="Customer name"
            name="customerName"
            required
            placeholder="e.g. Anand Menon"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            label="Mobile / WhatsApp"
            name="phone"
            type="tel"
            required
            placeholder="10-digit number"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            onBlur={() => setPhoneTouched(true)}
            aria-invalid={phoneTouched && !!phone && !phoneValid}
            aria-describedby={phoneTouched && !!phone && !phoneValid ? formId + '-invalid' : undefined}
          />
        </div>
        {phoneTouched && phone && !phoneValid && (
          <p id={formId + '-invalid'} className={s.invalid} role="alert">
            Enter a 10-digit mobile number, with or without +91.
          </p>
        )}
        {existingCustomerMatch && (
          <p className={s.duplicate} role="status">
            <AlertCircle size={17} />
            <span>
              <strong>{existingCustomerMatch.name}</strong> already uses this number. Continue if it’s
              shared or for another appliance.
            </span>
          </p>
        )}
        <section className={s.schedule}>
          <h3>
            <CalendarDays size={18} />
            Service schedule
          </h3>
          <div className={s.service}>
            <Choice
              label="Service type"
              name="service"
              required
              value={serviceName}
              display={serviceName}
              onChange={(e) => handleServiceTypeChange(e.target.value)}
            >
              {choices.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </Choice>
            <Choice
              label="Repeat every"
              name="interval"
              display={formatIntervalDisplay(intervalValue, intervalUnit)}
              value={intervals.findIndex((t) => t.value === intervalValue && t.unit === intervalUnit)}
              onChange={(e) => {
                const next = intervals[Number(e.target.value)];
                handleIntervalChange(next.value, next.unit);
              }}
            >
              {intervals.map((item, i) => (
                <option key={i} value={i}>
                  {formatIntervalDisplay(item.value, item.unit)}
                </option>
              ))}
            </Choice>
          </div>
          <div className={s.pair}>
            <Field
              label="Last service date"
              name="lastService"
              type="date"
              value={lastServiceDate}
              onChange={(e) => handleLastDateChange(e.target.value)}
            />
            <Field
              label="Next due date"
              name="nextDue"
              type="date"
              required
              value={nextDueDate}
              onChange={(e) => setNextDueDate(e.target.value)}
            />
          </div>
          <div className={s.hint} aria-live="polite">
            {customDue ? (
              <>
                <span>Custom due date</span>
                <button type="button" onClick={() => setNextDueDate(computedDue)}>
                  <RefreshCw size={14} />
                  Use calculated date
                </button>
              </>
            ) : !lastServiceDate ? (
              'If the last service date is unknown, enter the next due date.'
            ) : (
              'Next due date is calculated for you. Edit it anytime.'
            )}
          </div>
        </section>
        <section className={s.details}>
          <button
            type="button"
            aria-expanded={showMoreDetails}
            aria-controls={formId + '-more'}
            onClick={() => setShowMoreDetails(!showMoreDetails)}
          >
            <span>Address, equipment &amp; fee</span>
            <small>Optional</small>
            <ChevronDown size={17} />
          </button>
          <div id={formId + '-more'} hidden={!showMoreDetails}>
            {showMoreDetails && (
              <div className={s.extra}>
                <h3>
                  <MapPin size={17} />
                  Service address
                </h3>
                <Field
                  label="Street address or building"
                  placeholder="e.g. Flat 4B, Skyline Ivy Apartments"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
                <div className={s.pair}>
                  <Field
                    label="Locality"
                    placeholder="e.g. Edappally"
                    value={locality}
                    onChange={(e) => setLocality(e.target.value)}
                  />
                  <Field
                    label="Landmark"
                    placeholder="e.g. Near Metro Pillar 380"
                    value={landmark}
                    onChange={(e) => setLandmark(e.target.value)}
                  />
                  <Field
                    label="City or town"
                    placeholder="e.g. Kochi"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                  />
                  <Field
                    label="PIN code"
                    inputMode="numeric"
                    placeholder="e.g. 682024"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value)}
                  />
                </div>
                <h3>
                  <Wrench size={17} />
                  Service details
                </h3>
                <div className={s.pair}>
                  <Field
                    label={categoryMeta.assetLabel}
                    placeholder={categoryMeta.assetPlaceholder}
                    value={assetName}
                    onChange={(e) => setAssetName(e.target.value)}
                  />
                  <Field
                    label={categoryMeta.capacityLabel}
                    placeholder={categoryMeta.capacityPlaceholder}
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                  />
                  <Field
                    label={categoryMeta.locationLabel}
                    placeholder={categoryMeta.locationPlaceholder}
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                  />
                  <Field
                    label={`${isDatabaseMode ? 'Standard' : 'Expected'} fee (${business.currency})`}
                    readOnly={isDatabaseMode}
                    min={0}
                    step="0.01"
                    type="number"
                    inputMode="decimal"
                    value={serviceAmount}
                    onChange={(e) => setServiceAmount(e.target.value)}
                  />
                </div>
                {isDatabaseMode && (
                  <p className={s.hint}>
                    The standard fee comes from Services. Enter the actual amount when you complete the
                    visit.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      </form>
    </Modal>
  );
}
