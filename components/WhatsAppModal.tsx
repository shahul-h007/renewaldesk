'use client';

import { ActionDialog } from './ui/ActionDialog';

import React, { useState } from 'react';
import { Customer, Asset, ServiceRecord } from '@/lib/types';
import { useRenewalDesk } from '@/lib/store';
import { interpolateTemplate, whatsappDestinations } from '@/lib/whatsapp';
import { getCategoryMetadata } from '@/lib/catalog-presets';
import { X, Send, Copy, Check, MessageSquare } from 'lucide-react';

interface WhatsAppModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer?: Customer;
  asset?: Asset;
  service?: ServiceRecord;
  sample?: { templates: import('@/lib/types').WhatsAppTemplate[]; business: import('@/lib/types').BusinessProfile; contacted: () => void };
}

export function WhatsAppModal(props: WhatsAppModalProps) {
  if (!props.isOpen || !props.customer) return null;
  return <ReminderDraft key={JSON.stringify([props.customer.id, props.service?.id, !!props.sample])}
    {...props} customer={props.customer}/>;
}

function ReminderDraft({ onClose, customer, asset, service, sample }: WhatsAppModalProps & { customer: Customer }) {
  const store = useRenewalDesk();
  const { templates, business } = sample || store;
  const type = service?.urgency === 'OVERDUE' ? 'OVERDUE'
    : service?.urgency === 'DUE_TODAY' ? 'DUE_TODAY' : 'DUE_SOON';
  const preferred = service && (templates.find(t=>t.type === type)
    || templates.find(t=>t.type !== 'CUSTOM') || templates[0]);

  function compose(text: string) {
    return interpolateTemplate(text, {
      customer_name: customer.name,
      service_name: service?.serviceName,
      asset_name: asset
        ? `${asset.name}${asset.capacity ? ` (${asset.capacity})` : ''}`
        : getCategoryMetadata(business.industry).assetLabel,
      due_date: service?.nextDueDate,
      business_name: business.name,
      business_phone: business.phone,
      phone: business.phone,
      booking_date: service?.bookingDate,
      next_due_date: service?.nextDueDate,
    }, { category: business.industry });
  }

  // Initialise once. Returning from WhatsApp may refresh the auth session and
  // reload the store, which should never overwrite a manually edited draft.
  const [selectedTemplateId, setSelectedTemplateId] = useState(preferred?.id ?? '');
  const [messageText, setMessageText] = useState(() =>
    compose(preferred?.templateText || 'Hi {{customer_name}}, this is {{business_name}}.'));
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const links = sample ? null : whatsappDestinations(customer.phone, messageText);
  const mobile = typeof navigator !== 'undefined' &&
    (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  const confirmContact = () => {
    if (service?.followUpStatus === 'NOT_CONTACTED') {
      if (sample) sample.contacted();
      else store.updateFollowUpStatus(service.id, 'CONTACTED');
    }
    onClose();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
    } catch {
      setCopyError(true);
      return;
    }
    setCopyError(false);
    setCopied(true);
    if (!sample) setAttempted(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <ActionDialog label="WhatsApp follow-up" onClose={onClose}>
      <div data-modal="whatsapp" className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600">
              <MessageSquare className="w-5 h-5 text-[#25D366]" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-900">WhatsApp Follow-up</h2>
              <p className="text-xs text-gray-500">
                To: <span className="font-semibold text-gray-700">{customer.name}</span> ({customer.phone})
              </p>
            </div>
          </div>
          <button aria-label="Close dialog"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {service && templates.length > 0 && <div>
            <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2">
              Choose Reminder Template
            </label>
            <div className="flex flex-wrap gap-2">
              {templates.map(tpl => (
                <button
                  key={tpl.id}
                  onClick={() => {
                    setSelectedTemplateId(tpl.id);
                    setMessageText(compose(tpl.templateText));
                    setCopied(false);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    selectedTemplateId === tpl.id
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {tpl.name}
                </button>
              ))}
            </div>
          </div>}

          {/* WhatsApp Preview Box */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2">
              {sample ? 'Preview only · Nothing will be sent' : 'Message preview'}
            </label>
            <div className="bg-[#EFEAE2] p-4 rounded-xl border border-gray-200 relative">
              <div className="max-w-[85%] bg-white rounded-lg rounded-tl-none p-3.5 shadow-sm space-y-2 border border-black/5">
                <p className="text-xs font-semibold text-emerald-800">
                  {business.name}
                </p>
                <textarea
                  aria-label="Reminder message" value={messageText}
                  onChange={(e) => { setMessageText(e.target.value); setCopied(false); }}
                  rows={6}
                  className="w-full text-sm text-gray-800 bg-transparent border-0 focus:ring-0 resize-none p-0 outline-none leading-relaxed font-sans"
                />
              </div>
            </div>
            <p className="text-[11px] text-gray-500 mt-1.5">
              {sample ? 'This draft stays in the demo.' : service?.followUpStatus !== 'NOT_CONTACTED' ? 'Review and send in WhatsApp.' : 'Review and send in WhatsApp. Return here to mark the customer contacted.'}
            </p>
          </div>
        </div>

        <div className="rd-chat-footer">
          {copyError && <p role="alert">Select the message and copy it manually.</p>}
          {!sample && !links && <p role="alert">Check the phone number in Customers. Enter 10 digits for India or include the international calling code.</p>}
          <div className="rd-chat-actions">
            <button type="button" onClick={handleCopy}>
              {copied ? <Check size={16}/> : <Copy size={16}/>}
              {copied ? 'Copied!' : 'Copy text'}
            </button>
            {sample ? <button type="button" className="rd-chat-primary" onClick={confirmContact}>
              <Send size={16}/>Simulate sending
            </button> : links && <a className="rd-chat-primary" href={links.app}
              onClick={()=>setAttempted(true)}>
              <MessageSquare size={17}/>Open WhatsApp
            </a>}
          </div>
          {links && <div className="rd-chat-options">
            <a href={mobile ? links.browser : links.web} target="_blank" rel="noopener noreferrer"
              onClick={()=>setAttempted(true)}>{mobile ? 'Try browser link' : 'Use WhatsApp Web'}</a>
            {attempted && service?.followUpStatus==='NOT_CONTACTED' &&
              <button type="button" onClick={confirmContact}><Check size={16}/>Mark contacted</button>}
          </div>}
        </div>
      </div>
    </ActionDialog>
  );
}
