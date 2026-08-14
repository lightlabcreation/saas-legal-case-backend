const express = require('express');
const router = express.Router();

const authRoutes = require('../modules/auth/auth.routes');
const usersRoutes = require('../modules/users/users.routes');
const leadsRoutes = require('../modules/leads/leads.routes');
const clientsRoutes = require('../modules/clients/clients.routes');
const mattersRoutes = require('../modules/matters/matters.routes');
const documentsRoutes = require('../modules/documents/documents.routes');
const communicationsRoutes = require('../modules/communications/communications.routes');
const billingRoutes = require('../modules/billing/billing.routes');
const draftsRoutes = require('../modules/drafts/drafts.routes');
const dashboardsRoutes = require('../modules/dashboards/dashboards.routes');
const marketingRoutes = require('../modules/marketing/marketing.routes');
const conflictsRoutes = require('../modules/conflicts/conflicts.routes');
const timersRoutes = require('../modules/timers/timers.routes');
const reportsRoutes = require('../modules/reports/reports.routes');
const foldersRoutes = require('../modules/documents/folders.routes');
const settingsRoutes = require('../modules/settings/settings.routes');
const practiceAreasRoutes = require('../modules/settings/practiceAreas.routes');
const documentCategoriesRoutes = require('../modules/settings/documentCategories.routes');
const customFieldsRoutes = require('../modules/settings/customFields.routes');
const notificationRoutes = require('../modules/notifications/notifications.routes');
const templatesRoutes = require('../modules/templates/templates.routes');
const searchRoutes = require('../modules/search/search.routes');
const importRoutes = require('../modules/import/import.routes');
const titanEmailRoutes = require('./titanEmail.routes');
const fortnoxRoutes = require('./fortnox.routes');
const ticketsRoutes = require('../modules/tickets/tickets.routes');
const superAdminRoutes = require('../modules/super-admin/super-admin.routes');

const marketingController = require('../modules/marketing/marketing.controller');
const { protect } = require('../middlewares/auth.middleware');
const { authorize } = require('../middlewares/role.middleware');

router.use('/auth', authRoutes);
router.get('/public/social-links', marketingController.getSocialLinks);
router.get('/public/settings', async (req, res) => {
  try {
    const prisma = require('../config/db');
    const settings = await prisma.setting.findMany();
    const result = {};
    settings.forEach(s => result[s.key] = s.value);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to fetch settings' });
  }
});
router.get('/public/plans', async (req, res) => {
  try {
    const prisma = require('../config/db');
    const plans = await prisma.subscriptionPlan.findMany({ orderBy: { raw_price: 'asc' } });
    const formatted = plans.map(p => ({
      id: p.plan_id || p.id.toString(),
      db_id: p.id,
      name: p.name,
      price: p.price,
      rawPrice: p.raw_price,
      period: p.period,
      trialDays: p.trial_days,
      trialBadge: p.trial_badge,
      popular: p.popular,
      description: p.description,
      features: p.features || []
    }));
    res.json({ success: true, data: formatted });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to fetch plans' });
  }
});
router.put('/admin/social-links', protect, authorize('admin', 'super_admin'), marketingController.updateSocialLinks);

router.use('/search', searchRoutes);
router.use('/tickets', ticketsRoutes);
router.use('/fortnox', fortnoxRoutes);
router.use('/users', usersRoutes);
router.use('/leads', leadsRoutes);
router.use('/clients', clientsRoutes);
router.use('/matters', mattersRoutes);
router.use('/documents', documentsRoutes);
router.use('/folders', foldersRoutes);
router.use('/settings', settingsRoutes);
router.use('/settings/practice-areas', practiceAreasRoutes);
router.use('/settings/document-categories', documentCategoriesRoutes);
router.use('/settings/custom-fields', customFieldsRoutes);
router.use('/communications', communicationsRoutes);
router.use('/billing', billingRoutes);
router.use('/drafts', draftsRoutes);
router.use('/dashboard', dashboardsRoutes);
router.use('/dashboards', dashboardsRoutes);
router.use('/marketing', marketingRoutes);
router.use('/conflicts', conflictsRoutes);
router.use('/timers', timersRoutes);
router.use('/reports', reportsRoutes);
router.use('/notifications', notificationRoutes);
router.use('/templates', templatesRoutes);
router.use('/import', importRoutes);
router.use('/titan-email', titanEmailRoutes);
router.use('/super-admin', superAdminRoutes);

const prisma = require('../config/db');
const { createPlatformPayment, verifyPlatformPayment } = require('../services/payment.service');

router.post('/subscriptions/checkout-upgrade', async (req, res) => {
  try {
    const { agency_id, plan } = req.body;
    const targetAgencyId = Number(agency_id || 1);

    let amount = plan === 'Premium' ? 699 : 299;
    try {
      const planRow = await prisma.subscriptionPlan.findFirst({ where: { name: plan } });
      if (planRow) {
        amount = planRow.raw_price;
      }
    } catch(e) {}

    const updatedAgency = await prisma.agency.update({
      where: { id: targetAgencyId },
      data: {
        plan: plan || 'Basic',
        status: 'active',
        subscription_amount: amount,
        updated_at: new Date()
      }
    });

    return res.json({
      success: true,
      message: `Agency ${updatedAgency.name} upgraded to ${plan} Plan successfully.`,
      data: updatedAgency
    });
  } catch (err) {
    console.error('Subscription upgrade error:', err);
    return res.status(500).json({ message: 'Failed to update subscription' });
  }
});

router.post('/subscriptions/create-razorpay-order', async (req, res) => {
  try {
    const { plan, amount, currency = 'INR' } = req.body;

    const { order, key_id } = await createPlatformPayment(plan, amount, currency);
    res.json({ success: true, order, razorpay_key_id: key_id });
  } catch (err) {
    console.error('Razorpay Platform Order creation error:', err);
    res.status(500).json({ message: 'Failed to create razorpay order', error: err.message });
  }
});

router.post('/subscriptions/verify-razorpay-payment', async (req, res) => {
  try {
    const updatedAgency = await verifyPlatformPayment(req.body);

    res.json({
      success: true,
      message: `Agency upgraded to ${req.body.plan} Plan successfully via Razorpay.`,
      data: updatedAgency
    });
  } catch (err) {
    console.error('Razorpay Platform verification error:', err);
    res.status(err.statusCode || 500).json({ message: err.message || 'Failed to verify payment', error: err.message });
  }
});

module.exports = router;
