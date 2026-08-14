const prisma = require('../../config/db');

/**
 * Perform a conflict of interest check across multiple entities
 */
const checkConflict = async ({ prospectiveClient, opposingParty, userId, user }) => {
  const pc = (prospectiveClient || '').trim().toLowerCase();
  const op = (opposingParty || '').trim().toLowerCase();

  if (!pc && !op) {
    const err = new Error('At least one name is required for conflict check');
    err.statusCode = 400;
    throw err;
  }

  const userRoles = (user?.roles || []).map(r => String(r.role || r).toLowerCase());
  const isSuperAdmin = userRoles.includes('super_admin') || String(user?.role || '').toLowerCase() === 'super_admin';
  const agencyId = (!isSuperAdmin && user?.agency_id) ? parseInt(user.agency_id, 10) : null;

  const agencyFilter = agencyId ? { agency_id: agencyId } : {};
  const matterAgencyFilter = agencyId ? { matter: { agency_id: agencyId } } : {};

  const matches = [];

  // 1. Search Clients
  const clientOr = [];
  if (pc) clientOr.push({ full_name: { contains: pc } });
  if (op) clientOr.push({ full_name: { contains: op } });

  if (clientOr.length > 0) {
    const clients = await prisma.client.findMany({
      where: {
        ...agencyFilter,
        OR: clientOr
      },
      select: { id: true, full_name: true, email: true, party_role: true }
    });
    clients.forEach(c => matches.push({ type: 'client', id: c.id, name: c.full_name, details: `${c.party_role || 'Client'} | ${c.email || 'No email'}` }));
  }

  // 2. Search Matters (Title, Opposing Party, or Client Name)
  const matterOr = [];
  if (pc) {
    matterOr.push({ title: { contains: pc } });
    matterOr.push({ opposing_party_name: { contains: pc } });
    matterOr.push({ client: { full_name: { contains: pc } } });
  }
  if (op) {
    matterOr.push({ title: { contains: op } });
    matterOr.push({ opposing_party_name: { contains: op } });
    matterOr.push({ client: { full_name: { contains: op } } });
  }

  if (matterOr.length > 0) {
    const matters = await prisma.matter.findMany({
      where: {
        ...agencyFilter,
        OR: matterOr
      },
      include: { client: true, assigned_lawyer: true }
    });
    matters.forEach(m => matches.push({ 
      type: 'matter', 
      id: m.id, 
      name: m.title, 
      details: `Case #${m.matter_number} | Client: ${m.client?.full_name || 'N/A'} | Opposing: ${m.opposing_party_name || 'N/A'}` 
    }));
  }

  // 3. Search Leads
  const leadOr = [];
  if (pc) {
    leadOr.push({ full_name: { contains: pc } });
    leadOr.push({ message: { contains: pc } });
  }
  if (op) {
    leadOr.push({ full_name: { contains: op } });
    leadOr.push({ message: { contains: op } });
  }

  if (leadOr.length > 0) {
    const leads = await prisma.lead.findMany({
      where: {
        ...agencyFilter,
        OR: leadOr
      },
      select: { id: true, full_name: true, matter_type: true }
    });
    leads.forEach(l => matches.push({ type: 'lead', id: l.id, name: l.full_name, details: `Lead Record | Interest: ${l.matter_type || 'General'}` }));
  }

  // 4. Search Communications
  const commOr = [];
  if (pc) commOr.push({ message_body: { contains: pc } });
  if (op) commOr.push({ message_body: { contains: op } });

  if (commOr.length > 0) {
    const communications = await prisma.communication.findMany({
      where: {
        ...matterAgencyFilter,
        OR: commOr
      },
      include: { matter: true }
    });
    communications.forEach(com => matches.push({ 
      type: 'communication', 
      id: com.id, 
      name: `Message in Matter ${com.matter?.matter_number || ''}`, 
      details: (com.message_body || '').substring(0, 100) + '...'
    }));
  }

  // Deduplicate matches
  const uniqueMatchesMap = new Map();
  matches.forEach(m => {
    const key = `${m.type}-${m.id}`;
    if (!uniqueMatchesMap.has(key)) {
      uniqueMatchesMap.set(key, m);
    }
  });
  const finalMatches = Array.from(uniqueMatchesMap.values());

  const hasConflict = finalMatches.length > 0;
  const result = hasConflict ? 'conflict' : 'no_conflict';

  // Save the record
  const checkRecord = await prisma.conflictCheck.create({
    data: {
      prospective_client_name: prospectiveClient,
      opposing_party_name: opposingParty,
      result,
      matches: finalMatches,
      created_by_user_id: userId
    }
  });

  return {
    conflict: hasConflict,
    matches: finalMatches,
    message: hasConflict ? 'Potential conflict detected. Please review matches.' : 'No conflicts found. Safe to proceed.',
    id: checkRecord.id
  };
};

const getAll = async (query, user) => {
  const userRoles = (user?.roles || []).map(r => String(r.role || r).toLowerCase());
  const isSuperAdmin = userRoles.includes('super_admin') || String(user?.role || '').toLowerCase() === 'super_admin';
  const agencyId = (!isSuperAdmin && user?.agency_id) ? parseInt(user.agency_id, 10) : null;

  const where = agencyId ? { created_by: { agency_id: agencyId } } : {};

  return prisma.conflictCheck.findMany({
    where,
    include: { created_by: { select: { full_name: true } } },
    orderBy: { created_at: 'desc' }
  });
};

const getById = async (id) => {
  return prisma.conflictCheck.findUnique({
    where: { id: parseInt(id) },
    include: { created_by: { select: { full_name: true } } }
  });
};

const create = async (data) => {
  return prisma.conflictCheck.create({ data });
};

const update = async (id, data) => {
  return prisma.conflictCheck.update({
    where: { id: parseInt(id) },
    data
  });
};

const remove = async (id) => {
  return prisma.conflictCheck.delete({
    where: { id: parseInt(id) }
  });
};

module.exports = {
  checkConflict,
  getAll,
  getById,
  create,
  update,
  remove,
};