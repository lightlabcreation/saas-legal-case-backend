const prisma = require('../../config/db');

const money = (v) => {
  if (v == null) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return parseFloat(v) || 0;
  if (typeof v.toNumber === 'function') return v.toNumber();
  return Number(v) || 0;
};

const getOverview = async () => {
  const [totalLeads, retainedCount, totalClients, paidAgg] = await Promise.all([
    prisma.lead.count(),
    prisma.lead.count({ where: { status: 'retained' } }),
    prisma.client.count(),
    prisma.invoice.aggregate({
      where: { status: 'paid' },
      _sum: { amount: true },
    }),
  ]);

  const conversionRate = totalLeads ? Math.round((retainedCount / totalLeads) * 100) : 0;

  return {
    totalLeads: String(totalLeads),
    retained: String(retainedCount),
    clients: String(totalClients),
    conversion: `${conversionRate}%`,
    revenue: formatK(money(paidAgg._sum.amount)),
  };
};

function formatK(n) {
  if (n >= 1000) return `$${(n / 1000).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

const getSources = async () => {
  const rows = await prisma.lead.groupBy({
    by: ['source'],
    where: { source: { not: null } },
    _count: { _all: true },
  });

  const total = rows.reduce((s, r) => s + r._count._all, 0);
  const palette = [
    'bg-primary-500',
    'bg-emerald-500',
    'bg-amber-500',
    'bg-accent-500',
    'bg-blue-500',
    'bg-slate-500',
  ];

  return rows
    .map((r, i) => ({
      name: r.source || 'Unknown',
      value: total ? Math.round((r._count._all / total) * 100) : 0,
      color: palette[i % palette.length],
    }))
    .sort((a, b) => b.value - a.value);
};

const getAll = async (query) => {
  return getOverview();
};

const getById = async (id) => {
  return {};
};

const create = async (data) => {
  return data;
};

const update = async (id, data) => {
  return data;
};

const remove = async (id) => {
  return true;
};

const fs = require('fs');
const path = require('path');
const DATA_DIR = path.join(__dirname, '../../data');
const SOCIAL_LINKS_FILE = path.join(DATA_DIR, 'social_links.json');

const ensureFile = () => {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(SOCIAL_LINKS_FILE)) {
    const defaultData = [
      { platform: 'Instagram', url: 'https://instagram.com/kiaantechnology' },
      { platform: 'LinkedIn', url: 'https://linkedin.com/kiaantechnology' },
      { platform: 'YouTube', url: 'https://youtube.com/kiaantechnology' },
      { platform: 'Website', url: 'https://kiaantechnology.com' }
    ];
    fs.writeFileSync(SOCIAL_LINKS_FILE, JSON.stringify(defaultData, null, 2));
  }
};

const getSocialLinks = async () => {
  ensureFile();
  try {
    const raw = fs.readFileSync(SOCIAL_LINKS_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('getSocialLinks error:', err.message);
    return [];
  }
};

const updateSocialLinks = async (links) => {
  ensureFile();
  const sanitized = Array.isArray(links) ? links.map(l => ({
    platform: String(l.platform).trim(),
    url: String(l.url || '').trim()
  })) : [];

  try {
    fs.writeFileSync(SOCIAL_LINKS_FILE, JSON.stringify(sanitized, null, 2));
    
    // Optional DB Sync for standard platforms
    const validDbPlatforms = ['LinkedIn', 'Instagram', 'Facebook', 'YouTube'];
    for (const item of sanitized) {
      if (validDbPlatforms.includes(item.platform)) {
        try {
          await prisma.socialLink.upsert({
            where: { platform: item.platform },
            update: { url: item.url },
            create: { platform: item.platform, url: item.url }
          });
        } catch (e) {
          // Silent DB sync catch
        }
      }
    }
    return sanitized;
  } catch (err) {
    console.error('updateSocialLinks error:', err.message);
    return sanitized;
  }
};

module.exports = {
  getAll,
  getById,
  create,
  update,
  remove,
  getOverview,
  getSources,
  getSocialLinks,
  updateSocialLinks,
};
