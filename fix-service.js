const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, 'src/modules/super-admin/super-admin.service.js');
let content = fs.readFileSync(file, 'utf8');

const idx = content.indexOf('/**\r\n * Settings CRUD\r\n */');
if (idx === -1) {
  const idx2 = content.indexOf('/**\n * Settings CRUD\n */');
  if (idx2 !== -1) {
    content = content.substring(0, idx2);
  }
} else {
  content = content.substring(0, idx);
}

const append = `/**
 * Settings CRUD
 */
exports.getSettings = async () => {
  const settings = await prisma.setting.findMany();
  
  const result = {
    platformName: 'Case Management System',
    supportEmail: 'support@case.com',
    defaultLanguage: 'English (US)',
    enableRegistration: false,
    sessionTimeoutMinutes: 30,
    smtpServer: 'smtp.case.com',
    smtpPort: '587',
    smtpSender: 'noreply@case.com',
    maintenanceMode: false
  };

  settings.forEach(s => {
    let val = s.value;
    if (val === 'true') val = true;
    if (val === 'false') val = false;
    result[s.key] = val;
  });

  return result;
};

exports.updateSettings = async (actorId, data) => {
  const entries = Object.entries(data);
  for (const [key, value] of entries) {
    await prisma.setting.upsert({
      where: { key },
      update: { value: String(value) },
      create: { key, value: String(value) }
    });
  }

  await logSystemActivity(actorId, 'Settings', 0, 'UPDATE', {
    message: 'Updated Super Admin platform preferences settings',
    severity: 'medium'
  });

  return true;
};

/**
 * Subscription Plans CRUD
 */
exports.listPlans = async () => {
  let plans = await prisma.subscriptionPlan.findMany({
    orderBy: { raw_price: 'asc' }
  });

  if (plans.length === 0) {
    const defaultPlans = [
      {
        plan_id: 'free_try_now_7_days',
        name: 'Free Try Now 7 Days',
        price: '₹0',
        raw_price: 0,
        period: 'per 7 Days',
        trial_days: 7,
        trial_badge: 'Free Try Now',
        popular: false,
        description: '7 Days full feature trial access',
        features: ['7 Days full feature trial access', 'Duration: 7 Days']
      },
      {
        plan_id: 'starter_599',
        name: 'Starter 599',
        price: '₹599',
        raw_price: 599,
        period: 'per month',
        trial_days: 0,
        trial_badge: 'Starter Tier',
        popular: false,
        description: 'Essential management features',
        features: ['Essential construction management features', 'Duration: Monthly']
      },
      {
        plan_id: 'standard_799',
        name: 'Standard 799',
        price: '₹799',
        raw_price: 799,
        period: 'per month',
        trial_days: 0,
        trial_badge: 'MOST POPULAR',
        popular: true,
        description: 'Complete features for growing teams',
        features: ['Complete features for growing teams', 'Duration: Monthly']
      },
      {
        plan_id: 'pro_1299',
        name: 'Pro 1299',
        price: '₹1,299',
        raw_price: 1299,
        period: 'per month',
        trial_days: 0,
        trial_badge: 'Pro Tier',
        popular: false,
        description: 'Advanced features and priority support',
        features: ['Advanced features and priority support', 'Duration: Monthly']
      }
    ];

    await prisma.subscriptionPlan.createMany({ data: defaultPlans });
    plans = await prisma.subscriptionPlan.findMany({ orderBy: { raw_price: 'asc' } });
  }

  return plans.map(p => ({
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
};

exports.createPlan = async (data) => {
  return await prisma.subscriptionPlan.create({
    data: {
      plan_id: data.id || data.plan_id || \`custom_\${Date.now()}\`,
      name: data.name,
      price: data.price || '₹0',
      raw_price: data.rawPrice || 0,
      period: data.period || 'per month',
      trial_days: data.trialDays || 0,
      trial_badge: data.trialBadge || '',
      popular: data.popular || false,
      description: data.description || '',
      features: data.features || []
    }
  });
};

exports.updatePlan = async (id, data) => {
  return await prisma.subscriptionPlan.update({
    where: { id },
    data: {
      name: data.name,
      price: data.price,
      raw_price: data.rawPrice,
      period: data.period,
      trial_days: data.trialDays,
      trial_badge: data.trialBadge,
      popular: data.popular,
      description: data.description,
      features: data.features
    }
  });
};

exports.deletePlan = async (id) => {
  return await prisma.subscriptionPlan.delete({
    where: { id }
  });
};
`;

fs.writeFileSync(file, content + append);
console.log('Fixed super-admin.service.js successfully.');
