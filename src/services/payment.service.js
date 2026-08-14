const Razorpay = require('razorpay');
const crypto = require('crypto');
const prisma = require('../config/db');
const { decrypt } = require('../utils/encryption');

// Helper to calculate invoice due amount (from billing.service.js)
const calculateInvoiceFields = (invoice) => {
  const amount = Number(invoice.amount) || 0;
  const tax = Number(invoice.tax_amount) || 0;
  const discount = Number(invoice.discount_amount) || 0;
  
  const subtotal = amount;
  const totalAmount = subtotal + tax - discount;
  
  const paid = invoice.payments?.reduce((sum, p) => sum + Number(p.amount), 0) || 0;
  const due = totalAmount - paid;
  
  return {
    subtotal: subtotal.toFixed(2),
    taxAmount: tax.toFixed(2),
    discountAmount: discount.toFixed(2),
    totalAmount: totalAmount.toFixed(2),
    totalPaid: paid.toFixed(2),
    totalDue: due > 0 ? due.toFixed(2) : '0.00'
  };
};

/**
 * TENANT PAYMENT LOGIC (Client Invoices)
 */
const createTenantPayment = async (invoiceId, user) => {
  const invoice = await prisma.invoice.findUnique({
    where: { id: parseInt(invoiceId, 10) },
    include: { matter: { include: { client: true } }, payments: true }
  });

  if (!invoice) {
    const err = new Error('Invoice not found');
    err.statusCode = 404;
    throw err;
  }

  // Load agency Razorpay profile
  const profile = await prisma.companyProfile.findUnique({
    where: { id: invoice.agency_id }
  });

  if (!profile || !profile.razorpay_enabled || !profile.razorpay_key_id || !profile.razorpay_key_secret) {
    const err = new Error('This law firm has not configured or enabled their online payment gateway.');
    err.statusCode = 400;
    throw err;
  }

  let decryptedSecret;
  try {
    decryptedSecret = decrypt(profile.razorpay_key_secret);
  } catch (e) {
    const err = new Error('Failed to decrypt payment gateway credentials. Please re-configure them in Settings.');
    err.statusCode = 500;
    throw err;
  }

  const razorpayInstance = new Razorpay({
    key_id: profile.razorpay_key_id,
    key_secret: decryptedSecret,
  });

  const computed = calculateInvoiceFields(invoice);

  const options = {
    amount: Math.round(Number(computed.totalDue) * 100), // Convert to smallest currency unit
    currency: 'INR',
    receipt: `inv_${invoice.id}_${Date.now()}`
  };

  const order = await razorpayInstance.orders.create(options);
  
  return {
    order_id: order.id,
    key_id: profile.razorpay_key_id, // Safely send only the public ID to frontend
    amount: options.amount,
    currency: options.currency,
    invoice_number: invoice.invoice_number,
    firm_name: profile.company_name || 'Law Firm'
  };
};

const verifyTenantPayment = async (invoiceId, payload, user) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = payload;
  
  const invoice = await prisma.invoice.findUnique({
    where: { id: parseInt(invoiceId, 10) },
    include: { payments: true }
  });

  if (!invoice) {
    const err = new Error('Invoice not found');
    err.statusCode = 404;
    throw err;
  }

  const profile = await prisma.companyProfile.findUnique({
    where: { id: invoice.agency_id }
  });

  if (!profile || !profile.razorpay_enabled || !profile.razorpay_key_secret) {
    const err = new Error('Payment credentials not configured or disabled');
    err.statusCode = 400;
    throw err;
  }

  let decryptedSecret;
  try {
    decryptedSecret = decrypt(profile.razorpay_key_secret);
  } catch (e) {
    const err = new Error('Failed to decrypt payment gateway credentials.');
    err.statusCode = 500;
    throw err;
  }

  const shasum = crypto.createHmac('sha256', decryptedSecret);
  shasum.update(`${razorpay_order_id}|${razorpay_payment_id}`);
  const digest = shasum.digest('hex');

  if (digest !== razorpay_signature) {
    const err = new Error('Invalid payment signature');
    err.statusCode = 400;
    throw err;
  }

  // Payment verified, update invoice
  const updatedInvoice = await prisma.invoice.update({
    where: { id: invoice.id },
    data: {
      status: 'paid',
      updated_at: new Date()
    }
  });

  // Automatically record the payment
  const computed = calculateInvoiceFields(invoice);
  
  await prisma.payment.create({
    data: {
      invoice_id: invoice.id,
      agency_id: invoice.agency_id,
      amount: computed.totalDue,
      payment_date: new Date(),
      payment_method: 'Online Razorpay Gateway',
      reference_number: razorpay_payment_id,
      notes: 'Automatically recorded upon successful Razorpay transaction',
      created_by_user_id: user?.id || invoice.created_by_user_id || 1
    }
  });

  // Add activity log
  try {
    await prisma.activityLog.create({
      data: {
        agency_id: invoice.agency_id,
        user_id: user?.id || invoice.created_by_user_id || 1,
        action: 'paid_invoice_online',
        entity_type: 'invoice',
        entity_id: invoice.id.toString(),
        description: `Invoice ${invoice.invoice_number} paid via online Razorpay gateway`,
        created_at: new Date()
      }
    });
  } catch (e) {
    console.error('Failed to log online payment activity', e);
  }

  return updatedInvoice;
};

/**
 * PLATFORM PAYMENT LOGIC (SaaS Subscriptions)
 */
const getPlatformRazorpay = () => {
  const RZP_KEY_ID = process.env.RAZORPAY_KEY_ID;
  const RZP_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;
  
  if (!RZP_KEY_ID || !RZP_KEY_SECRET) {
    throw new Error('Platform Razorpay credentials are not configured in environment variables.');
  }
  
  return new Razorpay({
    key_id: RZP_KEY_ID,
    key_secret: RZP_KEY_SECRET,
  });
};

const createPlatformPayment = async (plan, amount, currency = 'INR') => {
  const razorpayInstance = getPlatformRazorpay();
  const options = {
    amount: Math.round(Number(amount) * 100), // amount in smallest currency unit
    currency,
    receipt: `receipt_order_${Date.now()}`
  };
  const order = await razorpayInstance.orders.create(options);
  return { order, key_id: process.env.RAZORPAY_KEY_ID };
};

const verifyPlatformPayment = async (payload) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, agency_id, plan } = payload;
  const RZP_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;

  const shasum = crypto.createHmac('sha256', RZP_KEY_SECRET);
  shasum.update(`${razorpay_order_id}|${razorpay_payment_id}`);
  const digest = shasum.digest('hex');

  if (digest !== razorpay_signature) {
    const err = new Error('Invalid payment signature');
    err.statusCode = 400;
    throw err;
  }

  let amount = plan.includes('1299') ? 1299 : (plan.includes('799') ? 799 : 599);
  try {
    const planRow = await prisma.subscriptionPlan.findFirst({ where: { name: plan } });
    if (planRow) {
      amount = planRow.raw_price;
    }
  } catch(e) {}

  const targetAgencyId = Number(agency_id || 1);
  const updatedAgency = await prisma.agency.update({
    where: { id: targetAgencyId },
    data: {
      plan: plan || 'Basic',
      status: 'active',
      subscription_amount: amount,
      updated_at: new Date()
    }
  });

  return updatedAgency;
};

module.exports = {
  createTenantPayment,
  verifyTenantPayment,
  createPlatformPayment,
  verifyPlatformPayment
};
