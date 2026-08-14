const settingsService = require('./settings.service');
const { sendResponse } = require('../../utils/response');

exports.getSettings = async (req, res, next) => {
  try {
    const data = await settingsService.getAll();
    res.json(sendResponse(true, 'Settings fetched successfully', data));
  } catch (err) {
    next(err);
  }
};

exports.updateSettings = async (req, res, next) => {
  try {
    await settingsService.update(req.body);
    res.json(sendResponse(true, 'Settings updated successfully'));
  } catch (err) {
    next(err);
  }
};

exports.getCompanyProfile = async (req, res, next) => {
  try {
    const profile = await settingsService.getCompanyProfile(req.user);
    res.json(sendResponse(true, 'Company profile fetched', profile));
  } catch (err) {
    next(err);
  }
};

exports.updateCompanyProfile = async (req, res, next) => {
  try {
    const profile = await settingsService.updateCompanyProfile(req.body, req.user);
    res.json(sendResponse(true, 'Company profile updated', profile));
  } catch (err) {
    next(err);
  }
};

exports.uploadLogo = async (req, res, next) => {
  try {
    if (!req.file) throw new Error('No file uploaded');
    const url = `/uploads/company/${req.file.filename}`;
    const profile = await settingsService.updateCompanyProfile({ logo_url: url }, req.user);
    res.json(sendResponse(true, 'Logo uploaded', profile));
  } catch (err) {
    next(err);
  }
};

exports.uploadLetterhead = async (req, res, next) => {
  try {
    if (!req.file) throw new Error('No file uploaded');
    const url = `/uploads/company/${req.file.filename}`;
    const profile = await settingsService.updateCompanyProfile({ letterhead_url: url }, req.user);
    res.json(sendResponse(true, 'Letterhead uploaded', profile));
  } catch (err) {
    next(err);
  }
};

exports.removeLogo = async (req, res, next) => {
  try {
    const profile = await settingsService.updateCompanyProfile({ logo_url: null }, req.user);
    res.json(sendResponse(true, 'Logo removed', profile));
  } catch (err) {
    next(err);
  }
};

exports.removeLetterhead = async (req, res, next) => {
  try {
    const profile = await settingsService.updateCompanyProfile({ letterhead_url: null }, req.user);
    res.json(sendResponse(true, 'Letterhead removed', profile));
  } catch (err) {
    next(err);
  }
};

exports.uploadQrCode = async (req, res, next) => {
  try {
    if (!req.file) throw new Error('No file uploaded');
    const url = `/uploads/company/${req.file.filename}`;
    const profile = await settingsService.updateCompanyProfile({ qr_code_url: url }, req.user);
    res.json(sendResponse(true, 'QR Code scanner uploaded', profile));
  } catch (err) {
    next(err);
  }
};

exports.removeQrCode = async (req, res, next) => {
  try {
    const profile = await settingsService.updateCompanyProfile({ qr_code_url: null }, req.user);
    res.json(sendResponse(true, 'QR Code scanner removed', profile));
  } catch (err) {
    next(err);
  }
};

exports.testSmtp = async (req, res, next) => {
  try {
    const { decrypt } = require('../../utils/encryption');
    const nodemailer = require('nodemailer');
    const prisma = require('../../config/db');

    const targetId = req.user?.agency_id ? parseInt(req.user.agency_id, 10) : 1;
    const profile = await prisma.companyProfile.findUnique({
      where: { id: targetId }
    });

    if (!profile || !profile.smtp_host || !profile.smtp_port || !profile.smtp_user || !profile.smtp_pass) {
      return res.json(sendResponse(false, 'Incomplete SMTP configuration. Please save the settings first.'));
    }

    let decryptedPassword;
    try {
      decryptedPassword = decrypt(profile.smtp_pass);
    } catch (e) {
      return res.json(sendResponse(false, 'Failed to decrypt SMTP password. Please re-enter it.'));
    }

    const isSecure = profile.smtp_encryption === 'ssl' || parseInt(profile.smtp_port, 10) === 465;

    const transporter = nodemailer.createTransport({
      host: profile.smtp_host,
      port: parseInt(profile.smtp_port, 10),
      secure: isSecure,
      auth: {
        user: profile.smtp_user,
        pass: decryptedPassword
      }
    });

    try {
      await transporter.verify();
      res.json(sendResponse(true, 'SMTP connection successful!'));
    } catch (verifyErr) {
      console.error('SMTP test connection failed:', verifyErr.message);
      res.json(sendResponse(false, 'Unable to connect to the SMTP server. Check credentials and port.'));
    }
  } catch (err) {
    next(err);
  }
};

exports.testRazorpay = async (req, res, next) => {
  try {
    const { decrypt } = require('../../utils/encryption');
    const Razorpay = require('razorpay');
    const prisma = require('../../config/db');

    const targetId = req.user?.agency_id ? parseInt(req.user.agency_id, 10) : 1;
    const profile = await prisma.companyProfile.findUnique({
      where: { id: targetId }
    });

    if (!profile || !profile.razorpay_key_id || !profile.razorpay_key_secret) {
      return res.json(sendResponse(false, 'Incomplete Razorpay configuration. Please save the settings first.'));
    }

    let decryptedSecret;
    try {
      decryptedSecret = decrypt(profile.razorpay_key_secret);
    } catch (e) {
      return res.json(sendResponse(false, 'Failed to decrypt Razorpay Secret. Please re-enter it.'));
    }

    const razorpayInstance = new Razorpay({
      key_id: profile.razorpay_key_id,
      key_secret: decryptedSecret,
    });

    try {
      // Fetching 1 order to verify credentials
      await razorpayInstance.orders.all({ count: 1 });
      res.json(sendResponse(true, 'Razorpay connection successful!'));
    } catch (verifyErr) {
      console.error('Razorpay test connection failed:', verifyErr.message || verifyErr);
      res.json(sendResponse(false, 'Unable to connect to Razorpay. Check your Key ID and Key Secret.'));
    }
  } catch (err) {
    next(err);
  }
};
