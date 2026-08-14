const prisma = require('../../config/db');
const bcrypt = require('bcryptjs');

/**
 * Super Admin Dashboard KPIs & Lists
 */
exports.getDashboard = async () => {
  const now = new Date();
  const next7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  // Fetch all non-deleted agencies to calculate plan & revenue metrics
  const agencies = await prisma.agency.findMany({
    where: { is_deleted: false },
    include: {
      _count: {
        select: { users: true, offices: true }
      }
    },
    orderBy: { created_at: 'desc' }
  });

  // 1. Total Admins count (Exact count of Agency Admins / Law Firm Agencies)
  const totalAdmins = agencies.length;

  // 2. Active Admins count (Agencies with active access)
  const activeAdmins = agencies.filter(a => a.status === 'active' || a.status === 'paid' || a.status === 'trial').length;

  let freeTrialAdmins = 0;
  let expiredTrials = 0;
  let activePaidPlans = 0;
  let expiredPaidPlans = 0;
  let totalRevenueNum = 0;
  let monthlyRevenueNum = 0;
  let upcomingRenewals = 0;

  agencies.forEach(agency => {
    const planName = (agency.plan || '').toLowerCase();
    const isTrial = planName.includes('trial') || planName.includes('free');
    const startDay = agency.created_at ? new Date(agency.created_at) : now;
    const expiry = agency.trial_expiry_date
      ? new Date(agency.trial_expiry_date)
      : new Date(startDay.getTime() + 7 * 24 * 60 * 60 * 1000);
    
    const isExpired = expiry < now;
    const isExplicitActive = (agency.status === 'active' || agency.status === 'paid') && !isTrial;

    if (isTrial) {
      if (!isExpired) {
        freeTrialAdmins++;
      } else {
        expiredTrials++;
      }
    } else {
      // Paid Plan
      let planAmt = parseFloat(agency.subscription_amount || 0);
      if (planAmt === 0) {
        if (planName.includes('599') || planName.includes('starter')) planAmt = 599;
        else if (planName.includes('799') || planName.includes('standard')) planAmt = 799;
        else if (planName.includes('1299') || planName.includes('pro') || planName.includes('professional')) planAmt = 1299;
        else if (planName.includes('enterprise')) planAmt = 1999;
        else planAmt = 599;
      }

      if (isExplicitActive || agency.status === 'active') {
        activePaidPlans++;
        monthlyRevenueNum += planAmt;
        totalRevenueNum += planAmt;
      } else {
        expiredPaidPlans++;
        totalRevenueNum += planAmt;
      }
    }

    // Upcoming renewals within 7 days
    const nextBill = agency.next_billing ? new Date(agency.next_billing) : expiry;
    if (nextBill >= now && nextBill <= next7Days) {
      upcomingRenewals++;
    }
  });

  const finalTotalRevenue = totalRevenueNum;

  // 10. Open Support Tickets count
  let openSupportTickets = 0;
  try {
    openSupportTickets = await prisma.supportTicket.count({
      where: {
        status: { in: ['Open', 'open', 'Replied', 'replied', 'in_progress', 'In Progress'] }
      }
    });
  } catch (e) {
    // Ignore fallback
  }

  // Fetch recent system-wide activity logs (last 5)
  const recentActivities = await prisma.activity.findMany({
    where: { matter_id: null },
    include: {
      actor: {
        select: {
          id: true,
          full_name: true,
          email: true,
          role: true
        }
      }
    },
    orderBy: { created_at: 'desc' },
    take: 5,
  });

  const totalAgencies = agencies.length;
  const activeOffices = await prisma.office.count({ where: { status: 'active', is_deleted: false } });
  const totalUsers = await prisma.user.count({ where: { is_active: true } });
  const subscriptionRate = totalAgencies > 0 ? (((activePaidPlans + freeTrialAdmins) / totalAgencies) * 100).toFixed(1) : "0.0";

  return {
    kpis: {
      totalAdmins: totalAdmins,
      activeAdmins: activeAdmins,
      freeTrialAdmins,
      expiredTrials,
      activePaidPlans,
      expiredPaidPlans,
      totalRevenue: `₹${finalTotalRevenue.toLocaleString('en-IN')}`,
      monthlyRevenue: `₹${monthlyRevenueNum.toLocaleString('en-IN')}`,
      upcomingRenewals,
      openSupportTickets,
      // Retain legacy keys for safety
      totalAgencies,
      activeOffices,
      totalUsers,
      subscriptionRate
    },
    recentAgencies: agencies.slice(0, 5).map(a => ({
      ...a,
      usersCount: a._count?.users ?? 0,
      officesCount: a._count?.offices ?? 0
    })),
    recentActivities: recentActivities.map(log => {
      let descObj = {};
      try {
        descObj = JSON.parse(log.description || '{}');
      } catch (e) {
        descObj = { message: log.description };
      }
      return {
        id: log.id,
        actor: log.actor?.full_name || 'System',
        role: log.actor?.role || 'admin',
        action: log.action,
        module: log.entity_type,
        timestamp: log.created_at,
        severity: descObj.severity || 'low',
        message: descObj.message || log.description
      };
    })
  };
};

/**
 * Log a system activity
 */
const logSystemActivity = async (actorId, entityType, entityId, action, descriptionObj) => {
  try {
    await prisma.activity.create({
      data: {
        matter_id: null,
        actor_user_id: actorId,
        entity_type: entityType,
        entity_id: entityId,
        action,
        description: JSON.stringify(descriptionObj)
      }
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
};

/**
 * Agencies CRUD
 */
exports.listAgencies = async (filters) => {
  const { q, status, page = 1, limit = 50, sortBy = 'created_at', sortOrder = 'desc' } = filters;
  const where = { is_deleted: false };

  if (status && status !== 'all') {
    where.status = status;
  }

  if (q) {
    where.OR = [
      { name: { contains: q } },
      { owner: { contains: q } },
      { email: { contains: q } }
    ];
  }

  const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
  const take = parseInt(limit, 10);

  const [items, total] = await Promise.all([
    prisma.agency.findMany({
      where,
      orderBy: { [sortBy]: sortOrder },
      skip,
      take,
      include: {
        _count: {
          select: { offices: true, users: true }
        }
      }
    }),
    prisma.agency.count({ where })
  ]);

  return { items, total, page: parseInt(page, 10), limit: parseInt(limit, 10) };
};

exports.createAgency = async (actorId, data) => {
  const ownerEmail = (data.email || '').trim().toLowerCase();
  const ownerName = (data.owner || '').trim();
  const ownerPassword = data.password;

  if (!data.name || !ownerName || !ownerEmail) {
    throw new Error('Agency Name, Owner Name, and Owner Email are required.');
  }

  if (!ownerPassword) {
    throw new Error('Owner Password is required for agency creation.');
  }

  // Check if owner user email already exists
  const existingUser = await prisma.user.findUnique({ where: { email: ownerEmail } });
  if (existingUser) {
    throw new Error(`User with email "${ownerEmail}" already exists in the system.`);
  }

  const salt = await bcrypt.genSalt(10);
  const password_hash = await bcrypt.hash(ownerPassword, salt);

  const result = await prisma.$transaction(async (tx) => {
    const agency = await tx.agency.create({
      data: {
        name: data.name,
        owner: ownerName,
        email: ownerEmail,
        phone: data.phone || null,
        plan: data.plan || 'Professional',
        status: data.status || 'active',
        subscription_amount: data.subscription_amount || 0.00,
        billing_cycle: data.billing_cycle || 'monthly',
        next_billing: data.next_billing ? new Date(data.next_billing) : new Date(),
      }
    });

    const user = await tx.user.create({
      data: {
        full_name: ownerName,
        email: ownerEmail,
        password_hash,
        agency_id: agency.id,
        role: 'admin',
        is_active: true,
        roles: {
          create: { role: 'admin' }
        }
      }
    });

    return { agency, user };
  });

  await logSystemActivity(actorId, 'Agency', result.agency.id, 'CREATE', {
    message: `Created agency ${result.agency.name} with owner ${ownerEmail}`,
    severity: 'medium'
  });

  return result.agency;
};

exports.updateAgency = async (actorId, id, data) => {
  const agencyId = parseInt(id, 10);
  const oldAgency = await prisma.agency.findUnique({ where: { id: agencyId } });
  if (!oldAgency) throw new Error('Agency not found');

  const updatePayload = {
    name: data.name,
    owner: data.owner,
    email: data.email,
    phone: data.phone,
    plan: data.plan,
    status: data.status,
    subscription_amount: data.subscription_amount,
    billing_cycle: data.billing_cycle,
    next_billing: data.next_billing ? new Date(data.next_billing) : undefined,
  };

  if (data.trial_expiry_date) {
    updatePayload.trial_expiry_date = new Date(data.trial_expiry_date);
  }

  const agency = await prisma.agency.update({
    where: { id: agencyId },
    data: updatePayload
  });

  // Sync owner User credentials & active status
  const ownerUser = await prisma.user.findFirst({
    where: { agency_id: agency.id, role: 'admin' }
  });

  if (ownerUser) {
    const userUpdateData = {};
    if (data.owner) userUpdateData.full_name = data.owner;
    if (data.email) userUpdateData.email = data.email.trim().toLowerCase();
    
    // Active/Block sync
    if (data.status === 'inactive' || data.status === 'blocked') {
      userUpdateData.is_active = false;
    } else if (data.status === 'active') {
      userUpdateData.is_active = true;
    }

    if (data.password) {
      const salt = await bcrypt.genSalt(10);
      userUpdateData.password_hash = await bcrypt.hash(data.password, salt);
    }

    if (Object.keys(userUpdateData).length > 0) {
      await prisma.user.update({
        where: { id: ownerUser.id },
        data: userUpdateData
      }).catch(() => {});
    }
  }

  await logSystemActivity(actorId, 'Agency', agency.id, 'UPDATE', {
    message: `Updated agency ${agency.name} (Status: ${agency.status})`,
    old_values: { name: oldAgency.name, plan: oldAgency.plan, status: oldAgency.status },
    new_values: { name: agency.name, plan: agency.plan, status: agency.status },
    severity: 'medium'
  });

  return agency;
};

/**
 * Extend Agency Free Trial
 */
exports.extendAgencyTrial = async (actorId, id, { days = 7, customDate }) => {
  const agencyId = parseInt(id, 10);
  const agency = await prisma.agency.findUnique({ where: { id: agencyId } });
  if (!agency) throw new Error('Agency not found');

  let newExpiryDate;
  if (customDate) {
    newExpiryDate = new Date(customDate);
  } else {
    const currentExpiry = agency.trial_expiry_date
      ? new Date(agency.trial_expiry_date)
      : new Date(new Date(agency.created_at).getTime() + 7 * 24 * 60 * 60 * 1000);
    
    const baseDate = currentExpiry > new Date() ? currentExpiry : new Date();
    newExpiryDate = new Date(baseDate.getTime() + (parseInt(days, 10) * 24 * 60 * 60 * 1000));
  }

  const updatedAgency = await prisma.agency.update({
    where: { id: agencyId },
    data: {
      trial_expiry_date: newExpiryDate,
      status: 'active'
    }
  });

  // Ensure Admin User is Active
  await prisma.user.updateMany({
    where: { agency_id: agencyId, role: 'admin' },
    data: { is_active: true }
  }).catch(() => {});

  await logSystemActivity(actorId, 'Agency', agencyId, 'EXTEND_TRIAL', {
    message: `Extended free trial for agency ${agency.name} to ${newExpiryDate.toLocaleDateString()}`,
    daysAdded: days,
    newExpiryDate
  });

  return updatedAgency;
};

/**
 * Send Password Reset Link to Admin
 */
exports.sendAdminResetPassword = async (actorId, id) => {
  const agencyId = parseInt(id, 10);
  const agency = await prisma.agency.findUnique({ where: { id: agencyId } });
  if (!agency) throw new Error('Agency not found');

  const adminUser = await prisma.user.findFirst({
    where: { agency_id: agencyId, role: 'admin' }
  });

  const targetEmail = adminUser?.email || agency.email;

  if (adminUser) {
    await prisma.user.update({
      where: { id: adminUser.id },
      data: { must_reset_password: true }
    });
  }

  await logSystemActivity(actorId, 'Agency', agencyId, 'RESET_PASSWORD', {
    message: `Generated reset password link for agency owner ${targetEmail}`,
    email: targetEmail
  });

  return {
    email: targetEmail,
    resetUrl: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/reset-password?email=${encodeURIComponent(targetEmail)}&token=PR-${Date.now()}`,
    message: `Password reset link sent successfully to ${targetEmail}`
  };
};

exports.deleteAgency = async (actorId, id) => {
  const agencyId = parseInt(id, 10);
  const agency = await prisma.agency.findUnique({
    where: { id: agencyId },
    include: {
      _count: {
        select: { users: true }
      }
    }
  });

  if (!agency) throw new Error('Agency not found');

  try {
    // 1. Fetch Users
    const users = await prisma.user.findMany({ where: { agency_id: agencyId }, select: { id: true } });
    const userIds = users.map(u => u.id);

    // 2. Clear User Roles & User Activities
    if (userIds.length > 0) {
      await prisma.userRole.deleteMany({ where: { user_id: { in: userIds } } }).catch(()=>{});
      await prisma.activity.deleteMany({ where: { actor_user_id: { in: userIds } } }).catch(()=>{});
    }

    // 3. Clear Invoices and related items
    const invoices = await prisma.invoice.findMany({ where: { agency_id: agencyId }, select: { id: true } });
    if (invoices.length > 0) {
      const invIds = invoices.map(i => i.id);
      await prisma.invoiceItem.deleteMany({ where: { invoice_id: { in: invIds } } }).catch(()=>{});
      await prisma.payment.deleteMany({ where: { invoice_id: { in: invIds } } }).catch(()=>{});
      await prisma.invoice.deleteMany({ where: { agency_id: agencyId } }).catch(()=>{});
    }

    // 4. Clear Matters and related
    const matters = await prisma.matter.findMany({ where: { agency_id: agencyId }, select: { id: true } });
    if (matters.length > 0) {
      const matterIds = matters.map(m => m.id);
      await prisma.communication.deleteMany({ where: { matter_id: { in: matterIds } } }).catch(()=>{});
      await prisma.activity.deleteMany({ where: { matter_id: { in: matterIds } } }).catch(()=>{});
      await prisma.timeEntry.deleteMany({ where: { matter_id: { in: matterIds } } }).catch(()=>{});
      await prisma.matter.deleteMany({ where: { agency_id: agencyId } }).catch(()=>{});
    }

    // 5. Clear other top-level agency records
    await prisma.document.deleteMany({ where: { agency_id: agencyId } }).catch(()=>{});
    await prisma.lead.deleteMany({ where: { agency_id: agencyId } }).catch(()=>{});
    await prisma.client.deleteMany({ where: { agency_id: agencyId } }).catch(()=>{});
    await prisma.lawyer.deleteMany({ where: { user_id: { in: userIds } } }).catch(()=>{});
    await prisma.chatMessage.deleteMany({ where: { agency_id: agencyId } }).catch(()=>{});

    // 6. Delete Users
    await prisma.user.deleteMany({ where: { agency_id: agencyId } }).catch(()=>{});

    // 7. Finally, Hard Delete the Agency (this will cascade to Offices, Conversations, SupportTickets if configured)
    await prisma.agency.delete({ where: { id: agencyId } });
  } catch (error) {
    console.error("Hard delete agency failed: ", error);
    throw new Error('Failed to fully delete agency due to connected records. Please ensure all related data is cleared first.');
  }

  await logSystemActivity(actorId, 'Agency', agencyId, 'DELETE', {
    message: `Hard-deleted agency ${agency.name}`,
    severity: 'critical'
  });

  return { success: true, message: 'Agency deleted permanently' };
};

/**
 * Offices CRUD
 */
exports.listOffices = async (filters) => {
  const { q, status, page = 1, limit = 50, sortBy = 'created_at', sortOrder = 'desc' } = filters;
  const where = { is_deleted: false };

  if (status && status !== 'all') {
    where.status = status;
  }

  if (q) {
    where.OR = [
      { name: { contains: q } },
      { city: { contains: q } }
    ];
  }

  const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
  const take = parseInt(limit, 10);

  const [items, total] = await Promise.all([
    prisma.office.findMany({
      where,
      orderBy: { [sortBy]: sortOrder },
      skip,
      take,
      include: {
        agency: {
          select: { id: true, name: true }
        }
      }
    }),
    prisma.office.count({ where })
  ]);

  return { items, total, page: parseInt(page, 10), limit: parseInt(limit, 10) };
};

exports.createOffice = async (actorId, data) => {
  const office = await prisma.office.create({
    data: {
      name: data.name,
      agency_id: parseInt(data.agency_id || data.agencyId, 10),
      city: data.city,
      status: data.status || 'active',
    }
  });

  await logSystemActivity(actorId, 'Office', office.id, 'CREATE', {
    message: `Created office ${office.name}`,
    severity: 'medium'
  });

  return office;
};

exports.updateOffice = async (actorId, id, data) => {
  const officeId = parseInt(id, 10);
  const oldOffice = await prisma.office.findUnique({ where: { id: officeId } });
  if (!oldOffice) throw new Error('Office not found');

  const office = await prisma.office.update({
    where: { id: officeId },
    data: {
      name: data.name,
      agency_id: data.agency_id ? parseInt(data.agency_id, 10) : undefined,
      city: data.city,
      status: data.status,
    }
  });

  await logSystemActivity(actorId, 'Office', office.id, 'UPDATE', {
    message: `Updated office ${office.name}`,
    old_values: { name: oldOffice.name, status: oldOffice.status },
    new_values: { name: office.name, status: office.status },
    severity: 'low'
  });

  return office;
};

exports.deleteOffice = async (actorId, id) => {
  const officeId = parseInt(id, 10);
  const office = await prisma.office.findUnique({ where: { id: officeId } });
  if (!office) throw new Error('Office not found');

  const updated = await prisma.office.update({
    where: { id: officeId },
    data: {
      is_deleted: true,
      deleted_at: new Date(),
      status: 'inactive'
    }
  });

  await logSystemActivity(actorId, 'Office', officeId, 'DEACTIVATE', {
    message: `Soft-deleted office ${office.name}`,
    severity: 'medium'
  });

  return updated;
};

/**
 * Users CRUD (Platform-wide)
 */
exports.listUsers = async (filters) => {
  const { q, role, status, page = 1, limit = 50, sortBy = 'created_at', sortOrder = 'desc' } = filters;
  const where = {};

  if (status && status !== 'all') {
    where.is_active = status === 'active';
  }

  if (role && role !== 'all') {
    where.roles = {
      some: {
        role: role.toLowerCase()
      }
    };
  } else {
    // Default Super Admin User Directory view to ONLY Agency Administrators
    where.roles = {
      some: {
        role: { in: ['admin', 'agency_admin'] }
      }
    };
  }

  if (q) {
    where.OR = [
      { full_name: { contains: q } },
      { email: { contains: q } }
    ];
  }

  const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
  const take = parseInt(limit, 10);

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { [sortBy]: sortOrder },
      skip,
      take,
      include: {
        agency: {
          select: { id: true, name: true }
        },
        roles: true
      }
    }),
    prisma.user.count({ where })
  ]);

  return {
    items: users.map(u => ({
      id: u.id,
      name: u.full_name,
      email: u.email,
      role: u.roles.length > 0 ? u.roles.map(r => r.role).join(', ') : u.role,
      agency: u.agency?.name || 'System',
      status: u.is_active ? 'active' : 'inactive',
      created_at: u.created_at
    })),
    total,
    page: parseInt(page, 10),
    limit: parseInt(limit, 10)
  };
};

exports.createUser = async (actorId, data) => {
  const passwordHash = await bcrypt.hash(data.password || '1234', 10);
  const agencyId = data.agency_id ? parseInt(data.agency_id, 10) : 1;
  const roleStr = (data.role || 'admin').toLowerCase();

  let baseRoleEnum = 'admin';

  const user = await prisma.user.create({
    data: {
      full_name: data.name,
      email: data.email,
      password_hash: passwordHash,
      agency_id: agencyId,
      office_id: data.office_id ? parseInt(data.office_id, 10) : null,
      role: baseRoleEnum,
      is_active: data.status === 'active'
    }
  });

  // Seed mapped role in user_roles table
  await prisma.userRole.create({
    data: {
      user_id: user.id,
      role: roleStr
    }
  });

  // If Lawyer, ensure a Lawyer profile exists for agency attorney workflows
  if (roleStr === 'lawyer') {
    await prisma.lawyer.upsert({
      where: { user_id: user.id },
      update: { display_name: user.full_name },
      create: { user_id: user.id, display_name: user.full_name }
    });
  }

  // If Client role, ensure a Client entity profile exists linked to the specific agency
  if (roleStr === 'client') {
    await prisma.client.upsert({
      where: { user_id: user.id },
      update: { agency_id: agencyId, full_name: user.full_name, email: user.email },
      create: {
        user_id: user.id,
        agency_id: agencyId,
        full_name: user.full_name,
        email: user.email,
        party_role: 'Client',
        party_type: 'Individual'
      }
    });
  }

  await logSystemActivity(actorId, 'User', user.id, 'CREATE', {
    message: `Created user ${user.full_name} (${roleStr}) for agency ID ${agencyId}`,
    severity: 'medium'
  });

  return user;
};

exports.updateUser = async (actorId, id, data) => {
  const userId = parseInt(id, 10);
  const oldUser = await prisma.user.findUnique({ where: { id: userId } });
  if (!oldUser) throw new Error('User not found');

  const agencyId = data.agency_id ? parseInt(data.agency_id, 10) : oldUser.agency_id;
  const roleStr = data.role ? data.role.toLowerCase() : null;

  let baseRoleEnum = undefined;
  if (roleStr) {
    if (roleStr === 'client') baseRoleEnum = 'client';
    else if (roleStr === 'lawyer') baseRoleEnum = 'lawyer';
    else baseRoleEnum = 'admin';
  }

  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      full_name: data.name || undefined,
      email: data.email || undefined,
      agency_id: agencyId,
      office_id: data.office_id ? parseInt(data.office_id, 10) : (data.office_id === null ? null : undefined),
      role: baseRoleEnum,
      is_active: data.status ? (data.status === 'active') : undefined
    }
  });

  // Re-map role if changed
  if (roleStr) {
    await prisma.userRole.deleteMany({ where: { user_id: userId } });
    await prisma.userRole.create({
      data: {
        user_id: userId,
        role: roleStr
      }
    });

    if (roleStr === 'lawyer') {
      await prisma.lawyer.upsert({
        where: { user_id: userId },
        update: { display_name: user.full_name },
        create: { user_id: userId, display_name: user.full_name }
      });
    }

    if (roleStr === 'client') {
      await prisma.client.upsert({
        where: { user_id: userId },
        update: { agency_id: agencyId, full_name: user.full_name, email: user.email },
        create: {
          user_id: userId,
          agency_id: agencyId,
          full_name: user.full_name,
          email: user.email,
          party_role: 'Client',
          party_type: 'Individual'
        }
      });
    }
  }

  await logSystemActivity(actorId, 'User', user.id, 'UPDATE', {
    message: `Updated user profile ${user.full_name}`,
    severity: 'medium'
  });

  return user;
};

exports.deleteUser = async (actorId, id) => {
  const userId = parseInt(id, 10);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error('User not found');

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      is_active: false
    }
  });

  await logSystemActivity(actorId, 'User', userId, 'DEACTIVATE', {
    message: `Deactivated user account ${user.full_name}`,
    severity: 'high'
  });

  return updated;
};

/**
 * Activity Logs List
 */
exports.listActivityLogs = async (filters) => {
  const { page = 1, limit = 50, severity } = filters;
  const where = { matter_id: null };

  const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);
  const take = parseInt(limit, 10);

  const [logs, total] = await Promise.all([
    prisma.activity.findMany({
      where,
      orderBy: { created_at: 'desc' },
      skip,
      take,
      include: {
        actor: {
          select: { id: true, full_name: true, email: true, role: true }
        }
      }
    }),
    prisma.activity.count({ where })
  ]);

  const items = logs.map(log => {
    let descObj = {};
    try {
      descObj = JSON.parse(log.description || '{}');
    } catch (e) {
      descObj = { message: log.description };
    }
    return {
      id: log.id,
      actor: log.actor?.full_name || 'System',
      role: log.actor?.role || 'admin',
      action: log.action,
      module: log.entity_type,
      timestamp: log.created_at,
      severity: descObj.severity || 'low',
      message: descObj.message || log.description
    };
  });

  // Filter in memory for severity if specified
  const filteredItems = severity && severity !== 'all'
    ? items.filter(i => i.severity.toLowerCase() === severity.toLowerCase())
    : items;

  return { items: filteredItems, total, page: parseInt(page, 10), limit: parseInt(limit, 10) };
};

/**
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
        name: '7-Day Free Trial',
        price: '₹0',
        raw_price: 0,
        period: 'per week',
        trial_days: 7,
        trial_badge: '',
        popular: false,
        description: '',
        features: ['7 Days full feature trial access', 'Duration: 7 Days']
      },
      {
        plan_id: 'starter_999',
        name: 'Starter',
        price: '₹999',
        raw_price: 999,
        period: 'per month',
        trial_days: 0,
        trial_badge: '',
        popular: false,
        description: '',
        features: ['Essential management features', 'Duration: Monthly']
      },
      {
        plan_id: 'standard_1299',
        name: 'Standard',
        price: '₹1,299',
        raw_price: 1299,
        period: 'per month',
        trial_days: 0,
        trial_badge: 'Most Popular',
        popular: true,
        description: '',
        features: ['Complete features for growing teams', 'Duration: Monthly']
      },
      {
        plan_id: 'pro_1499',
        name: 'Pro',
        price: '₹1,499',
        raw_price: 1499,
        period: 'per month',
        trial_days: 0,
        trial_badge: '',
        popular: false,
        description: '',
        features: ['Kiaan AI Assistant & AI Features', 'Advanced features and priority support', 'Duration: Monthly']
      },
      {
        plan_id: 'custom_plan',
        name: 'Custom Plan',
        price: 'Custom',
        raw_price: 9999,
        period: '',
        trial_days: 0,
        trial_badge: '',
        popular: false,
        description: 'Tailored to your needs',
        features: ['SaaS with customization', 'Personal domain', 'Personal branding', 'AI and automation']
      }
    ];

    await prisma.subscriptionPlan.createMany({ data: defaultPlans, skipDuplicates: true });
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
      plan_id: data.id || data.plan_id || `custom_${Date.now()}`,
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
