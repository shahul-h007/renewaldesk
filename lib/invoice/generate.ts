/**
 * HTML/Print Invoice Generation for RenewalDesk
 */

// We'll use a simple approach: generate HTML and convert via a service
// For now, provide a robust HTML template that can be:
// 1. Rendered in browser and printed to PDF (client-side)
// 2. Sent to a PDF generation API (pdfmonkey, docraptor, etc.)
// 3. Used with @react-pdf/renderer if added as dependency

export interface InvoiceData {
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  businessName: string;
  businessAddress: string;
  businessPhone: string;
  businessEmail: string;
  businessGSTIN?: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  customerEmail?: string;
  customerGSTIN?: string;
  lineItems: InvoiceLineItem[];
  subtotal: number;
  taxRate: number; // e.g., 18 for 18% GST
  taxAmount: number;
  total: number;
  currency: string; // ₹
  paymentStatus: 'paid' | 'pending' | 'failed' | 'refunded';
  paymentMethod?: string;
  paymentDate?: string;
  razorpayPaymentId?: string;
  razorpayOrderId?: string;
  notes?: string;
}

export interface InvoiceLineItem {
  description: string;
  hsnCode?: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface BusinessInvoiceSettings {
  businessName: string;
  address: string;
  phone: string;
  email: string;
  gstin?: string;
  pan?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  upiId?: string;
}

/**
 * Generate professional invoice HTML
 * Can be printed to PDF from browser or sent to PDF generation service
 */
export function generateInvoiceHtml(data: InvoiceData, settings: BusinessInvoiceSettings): string {
  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
    }).format(amount);
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const statusBadgeColor = {
    paid: '#22c55e',
    pending: '#f59e0b',
    failed: '#ef4444',
    refunded: '#6b7280',
  }[data.paymentStatus] || '#6b7280';

  const statusLabel = {
    paid: 'PAID',
    pending: 'PENDING',
    failed: 'FAILED',
    refunded: 'REFUNDED',
  }[data.paymentStatus] || data.paymentStatus.toUpperCase();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Invoice ${data.invoiceNumber}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; font-size: 12px; line-height: 1.5; color: #1f2937; }
    .page { width: 210mm; min-height: 297mm; padding: 20mm; margin: 0 auto; background: white; }
    @media print { .page { margin: 0; padding: 15mm; } .no-print { display: none !important; } }
    
    .header { display: flex; justify-content: space-between; margin-bottom: 30px; border-bottom: 2px solid #2563eb; padding-bottom: 20px; }
    .logo-section { display: flex; align-items: center; gap: 16px; }
    .logo { width: 60px; height: 60px; background: linear-gradient(135deg, #3b82f6, #2563eb); border-radius: 12px; display: flex; align-items: center; justify-content: center; color: white; font-weight: 800; font-size: 24px; }
    .company-info h1 { font-size: 28px; font-weight: 800; color: #1f2937; margin-bottom: 4px; }
    .company-info p { color: #6b7280; font-size: 13px; margin: 2px 0; }
    
    .invoice-meta { text-align: right; }
    .invoice-meta h2 { font-size: 32px; font-weight: 800; color: #1f2937; margin-bottom: 8px; }
    .invoice-meta .badge { display: inline-block; padding: 6px 14px; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; background: ${statusBadgeColor}; color: white; }
    
    .details-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 30px; margin-bottom: 30px; }
    .detail-box h4 { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #6b7280; margin-bottom: 10px; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; }
    .detail-box p { margin: 4px 0; color: #374151; }
    .detail-box .label { color: #6b7280; font-size: 11px; display: inline-block; width: 90px; }
    
    .items-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
    .items-table th { background: #f8fafc; padding: 12px 10px; text-align: left; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #6b7280; border-bottom: 2px solid #e5e7eb; }
    .items-table td { padding: 12px 10px; border-bottom: 1px solid #f1f5f9; }
    .items-table tr:last-child td { border-bottom: 2px solid #e5e7eb; }
    .items-table .text-right { text-align: right; }
    .items-table .text-center { text-align: center; }
    .item-desc { font-weight: 500; color: #1f2937; }
    .item-meta { font-size: 11px; color: #6b7280; margin-top: 2px; }
    
    .totals { width: 100%; max-width: 400px; margin-left: auto; border-collapse: collapse; }
    .totals td { padding: 10px 16px; }
    .totals .label { text-align: left; color: #6b7280; }
    .totals .value { text-align: right; font-weight: 600; color: #1f2937; }
    .totals .total-row { background: #f8fafc; border-top: 2px solid #2563eb; }
    .totals .total-row .value { font-size: 16px; font-weight: 800; color: #2563eb; }
    
    .payment-info { margin-top: 30px; padding: 20px; background: #f8fafc; border-radius: 8px; border: 1px solid #e5e7eb; }
    .payment-info h4 { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #6b7280; margin-bottom: 12px; }
    .payment-info .row { display: flex; justify-content: space-between; margin: 6px 0; }
    .payment-info .row .label { color: #6b7280; }
    .payment-info .row .value { font-weight: 600; color: #1f2937; }
    
    .bank-details { margin-top: 20px; padding: 16px; background: white; border-radius: 8px; border: 1px solid #e5e7eb; }
    .bank-details h4 { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #6b7280; margin-bottom: 10px; }
    .bank-details .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
    .bank-details .field { font-size: 12px; }
    .bank-details .field .label { color: #6b7280; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; margin-bottom: 2px; }
    
    .notes { margin-top: 20px; padding: 16px; background: #fffbeb; border-radius: 8px; border-left: 4px solid #f59e0b; }
    .notes h4 { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #92400e; margin-bottom: 8px; }
    .notes p { color: #78350f; font-size: 12px; }
    
    .footer { margin-top: 40px; padding-top: 20px; border-top: 1px solid #e5e7eb; text-align: center; color: #9ca3af; font-size: 11px; }
    .footer p { margin: 4px 0; }
    
    .qr-code { width: 80px; height: 80px; background: #f1f5f9; border-radius: 8px; display: flex; align-items: center; justify-content: center; color: #9ca3af; font-size: 10px; margin-left: auto; }
  </style>
</head>
<body>
  <div class="page">
    <div class="header">
      <div class="logo-section">
        <div class="logo">RD</div>
        <div class="company-info">
          <h1>${escapeHtml(settings.businessName)}</h1>
          <p>${escapeHtml(settings.address)}</p>
          <p>Phone: ${escapeHtml(settings.phone)} | Email: ${escapeHtml(settings.email)}</p>
          ${settings.gstin ? `<p>GSTIN: ${escapeHtml(settings.gstin)}</p>` : ''}
        </div>
      </div>
      <div class="invoice-meta">
        <h2>INVOICE</h2>
        <div class="badge">${statusLabel}</div>
      </div>
    </div>

    <div class="details-grid">
      <div class="detail-box">
        <h4>Bill To</h4>
        <p><strong>${escapeHtml(data.customerName)}</strong></p>
        <p>${escapeHtml(data.customerAddress)}</p>
        <p><span class="label">Phone:</span> ${escapeHtml(data.customerPhone)}</p>
        ${data.customerEmail ? `<p><span class="label">Email:</span> ${escapeHtml(data.customerEmail)}</p>` : ''}
        ${data.customerGSTIN ? `<p><span class="label">GSTIN:</span> ${escapeHtml(data.customerGSTIN)}</p>` : ''}
      </div>
      <div class="detail-box">
        <h4>Invoice Details</h4>
        <p><span class="label">Invoice #:</span> ${escapeHtml(data.invoiceNumber)}</p>
        <p><span class="label">Date:</span> ${formatDate(data.invoiceDate)}</p>
        <p><span class="label">Due Date:</span> ${formatDate(data.dueDate)}</p>
        <p><span class="label">Payment:</span> ${escapeHtml(data.paymentMethod || 'Online')}</p>
        ${data.razorpayPaymentId ? `<p><span class="label">Txn ID:</span> ${escapeHtml(data.razorpayPaymentId)}</p>` : ''}
      </div>
    </div>

    <table class="items-table">
      <thead>
        <tr>
          <th style="width: 40%;">Description</th>
          <th class="text-center" style="width: 10%;">HSN</th>
          <th class="text-center" style="width: 10%;">Qty</th>
          <th class="text-right" style="width: 20%;">Unit Price</th>
          <th class="text-right" style="width: 20%;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${data.lineItems.map((item, idx) => `
          <tr>
            <td>
              <div class="item-desc">${escapeHtml(item.description)}</div>
              ${item.hsnCode ? `<div class="item-meta">HSN: ${escapeHtml(item.hsnCode)}</div>` : ''}
            </td>
            <td class="text-center">${item.hsnCode ? escapeHtml(item.hsnCode) : '-'}</td>
            <td class="text-center">${item.quantity}</td>
            <td class="text-right">${formatCurrency(item.unitPrice)}</td>
            <td class="text-right">${formatCurrency(item.amount)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <table class="totals">
      <tr>
        <td class="label">Subtotal</td>
        <td class="value">${formatCurrency(data.subtotal)}</td>
      </tr>
      <tr>
        <td class="label">GST (${data.taxRate}%)</td>
        <td class="value">${formatCurrency(data.taxAmount)}</td>
      </tr>
      <tr class="total-row">
        <td class="label">Total</td>
        <td class="value">${formatCurrency(data.total)}</td>
      </tr>
    </table>

    <div class="payment-info">
      <h4>Payment Information</h4>
      <div class="row"><span class="label">Status:</span> <span class="value" style="color: ${statusBadgeColor}; text-transform: uppercase;">${statusLabel}</span></div>
      ${data.paymentDate ? `<div class="row"><span class="label">Paid On:</span> <span class="value">${formatDate(data.paymentDate)}</span></div>` : ''}
      ${data.razorpayPaymentId ? `<div class="row"><span class="label">Razorpay Payment ID:</span> <span class="value">${escapeHtml(data.razorpayPaymentId)}</span></div>` : ''}
      ${data.razorpayOrderId ? `<div class="row"><span class="label">Razorpay Order ID:</span> <span class="value">${escapeHtml(data.razorpayOrderId)}</span></div>` : ''}
    </div>

    ${(settings.bankName || settings.accountNumber || settings.ifscCode || settings.upiId) ? `
    <div class="bank-details">
      <h4>Bank Details for Payment</h4>
      <div class="grid">
        ${settings.bankName ? `<div class="field"><div class="label">Bank</div><div>${escapeHtml(settings.bankName)}</div></div>` : ''}
        ${settings.accountNumber ? `<div class="field"><div class="label">Account No.</div><div>${escapeHtml(settings.accountNumber)}</div></div>` : ''}
        ${settings.ifscCode ? `<div class="field"><div class="label">IFSC</div><div>${escapeHtml(settings.ifscCode)}</div></div>` : ''}
        ${settings.upiId ? `<div class="field"><div class="label">UPI ID</div><div>${escapeHtml(settings.upiId)}</div></div>` : ''}
      </div>
    </div>
    ` : ''}

    ${data.notes ? `
    <div class="notes">
      <h4>Notes</h4>
      <p>${escapeHtml(data.notes)}</p>
    </div>
    ` : ''}

    <div class="footer">
      <p><strong>${escapeHtml(settings.businessName)}</strong> — Renewal Management Platform</p>
      <p>Generated on ${new Date().toLocaleString('en-IN')} | This is a computer-generated invoice</p>
      <p>For support, email ${escapeHtml(settings.email)} or call ${escapeHtml(settings.phone)}</p>
    </div>
  </div>

  <div class="no-print" style="text-align: center; padding: 20px; color: #6b7280; font-size: 13px;">
    <button onclick="window.print()" style="background: #2563eb; color: white; border: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; cursor: pointer; margin-right: 10px;">Print / Save as PDF</button>
    <button onclick="window.close()" style="background: #e5e7eb; color: #374151; border: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; cursor: pointer;">Close</button>
  </div>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Generate invoice number: INV-YYYYMMDD-XXXX
 */
export function generateInvoiceNumber(businessId: string, sequence: number): string {
  const date = new Date();
  const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
  const seq = sequence.toString().padStart(4, '0');
  return `INV-${dateStr}-${seq}`;
}

/**
 * Computes GST-inclusive breakdown rounded to 2 decimal places so subtotal + taxAmount === total.
 * Formula: taxableSubtotal = total / (1 + taxRate / 100), taxAmount = total - taxableSubtotal.
 */
export function calculateGstBreakdown(
  totalAmountInr: number,
  taxRatePercent = 18
): { subtotal: number; taxAmount: number; total: number; taxRate: number } {
  const total = Math.round(Math.max(0, totalAmountInr) * 100) / 100;
  if (taxRatePercent <= 0) {
    return { subtotal: total, taxAmount: 0, total, taxRate: 0 };
  }
  const subtotal = Math.round((total / (1 + taxRatePercent / 100)) * 100) / 100;
  const taxAmount = Math.round((total - subtotal) * 100) / 100;
  return { subtotal, taxAmount, total, taxRate: taxRatePercent };
}

/**
 * Create invoice data from payment transaction
 */
export function createInvoiceFromPayment(
  payment: {
    id: string;
    business_id: string;
    amount_paise: number;
    currency: string;
    status: string;
    plan_id: string;
    billing_type: string;
    razorpay_payment_id?: string;
    razorpay_order_id?: string;
    created_at: string;
    metadata?: any;
  },
  business: {
    name: string;
    address: string;
    phone: string;
    email: string;
    gstin?: string;
    bank_name?: string;
    account_number?: string;
    ifsc_code?: string;
    upi_id?: string;
  },
  planName: string,
  invoiceSequence: number
): InvoiceData {
  const amount = payment.amount_paise / 100;
  const { subtotal, taxAmount, total, taxRate } = calculateGstBreakdown(amount, 18);
  
  const lineItems: InvoiceLineItem[] = [{
    description: `${planName} Plan Subscription`,
    hsnCode: '998314', // IT software services
    quantity: 1,
    unitPrice: subtotal,
    amount: subtotal,
  }];

  return {
    invoiceNumber: generateInvoiceNumber(payment.business_id, invoiceSequence),
    invoiceDate: payment.created_at.split('T')[0],
    dueDate: payment.created_at.split('T')[0],
    businessName: business.name,
    businessAddress: business.address,
    businessPhone: business.phone,
    businessEmail: business.email,
    businessGSTIN: business.gstin,
    customerName: business.name,
    customerAddress: business.address,
    customerPhone: business.phone,
    customerEmail: business.email,
    customerGSTIN: business.gstin,
    lineItems,
    subtotal,
    taxRate,
    taxAmount,
    total,
    currency: '₹',
    paymentStatus: payment.status === 'captured' ? 'paid' : 'pending',
    paymentMethod: 'Razorpay (Online)',
    paymentDate: payment.status === 'captured' ? payment.created_at.split('T')[0] : undefined,
    razorpayPaymentId: payment.razorpay_payment_id,
    razorpayOrderId: payment.razorpay_order_id,
    notes: `${payment.billing_type === 'lifetime_purchase' ? 'Lifetime access — No recurring fees' : 'Monthly subscription — Auto-renews monthly'} | Plan: ${planName}`,
  };
}