const prisma = require('../../config/db');
const { encrypt } = require('../../utils/encryption');

/**
 * Fetches all settings and converts them into a key-value object.
 */
exports.getAll = async () => {
  const settings = await prisma.setting.findMany();
  const result = {};
  settings.forEach(s => {
    result[s.key] = s.value;
  });
  return result;
};

/**
 * Bulk updates or creates settings from an object.
 */
exports.update = async (data) => {
  const entries = Object.entries(data);
  for (const [key, value] of entries) {
    if (value === undefined || value === null) continue;
    await prisma.setting.upsert({
      where: { key },
      update: { value: String(value) },
      create: { key, value: String(value) }
    });
  }
  return true;
};

/**
 * Fetches the Agency Company Profile.
 */
exports.getCompanyProfile = async (user) => {
  const targetId = user?.agency_id ? parseInt(user.agency_id, 10) : 1;
  const profile = await prisma.companyProfile.findUnique({
    where: { id: targetId }
  });
  
  if (profile) {
    profile.smtpPasswordConfigured = !!profile.smtp_pass;
    delete profile.smtp_pass; // Never return password to frontend

    profile.razorpaySecretConfigured = !!profile.razorpay_key_secret;
    delete profile.razorpay_key_secret; // Never return secret to frontend
  }
  
  return profile || {};
};

/**
 * Updates the Agency Company Profile.
 */
exports.updateCompanyProfile = async (data, user) => {
  const targetId = user?.agency_id ? parseInt(user.agency_id, 10) : 1;
  const { id, created_at, updated_at, smtpPasswordConfigured, razorpaySecretConfigured, ...updateData } = data;
  
  // Handle SMTP password encryption
  if (updateData.smtp_pass) {
    updateData.smtp_pass = encrypt(updateData.smtp_pass);
  } else {
    // If no new password provided, do not overwrite existing
    delete updateData.smtp_pass;
  }

  // Handle Razorpay secret encryption
  if (updateData.razorpay_key_secret) {
    updateData.razorpay_key_secret = encrypt(updateData.razorpay_key_secret);
  } else {
    // If no new secret provided, do not overwrite existing
    delete updateData.razorpay_key_secret;
  }
  
  const result = await prisma.companyProfile.upsert({
    where: { id: targetId },
    update: updateData,
    create: { id: targetId, ...updateData }
  });
  
  if (result) {
    result.smtpPasswordConfigured = !!result.smtp_pass;
    delete result.smtp_pass;

    result.razorpaySecretConfigured = !!result.razorpay_key_secret;
    delete result.razorpay_key_secret;
  }
  return result;
};
