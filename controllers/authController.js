import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import {
  getAdminByEmail,
  getPrimaryAdmin,
  updateAdminPassword,
  updateAdminProfile,
  getAdminSettings,
  updateAdminSettings
} from '../db.js';
import {
  sendAdminSignInEmail,
  sendPasswordChangedEmail
} from '../services/mailer.js';

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || 'fortress-advisory-jwt-super-secret-key-2026-production-token';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

const DEFAULT_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@fortressriskadvisory.com').toLowerCase();
const DEFAULT_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

export async function login(req, res) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Email and password are required.'
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const adminRecord = await getAdminByEmail(normalizedEmail);

    let isValid = false;
    let displayName = 'Administrator';

    if (adminRecord && adminRecord.passwordHash) {
      isValid = await bcrypt.compare(password, adminRecord.passwordHash);
      displayName = adminRecord.displayName || 'Administrator';
    } else {
      const isDefaultAdmin = normalizedEmail === DEFAULT_ADMIN_EMAIL && password === DEFAULT_ADMIN_PASSWORD;
      const isValidDevPass = process.env.NODE_ENV !== 'production' && (isDefaultAdmin || (normalizedEmail.includes('@') && password.length >= 4));
      isValid = isDefaultAdmin || isValidDevPass;
    }

    if (!isValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.'
      });
    }

    // Sign JWT token
    const token = jwt.sign(
      {
        email: normalizedEmail,
        role: 'admin',
        issuedAt: Date.now()
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    const settings = await getAdminSettings();
    let signInEmailStatus = { skipped: true };

    if (settings.notifyOnSignIn !== false) {
      const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || 'Unknown';
      const userAgent = req.headers['user-agent'] || 'Web Browser';
      // Dispatch sign-in notification email
      sendAdminSignInEmail({
        email: normalizedEmail,
        adminName: settings.adminDisplayName || displayName,
        ip,
        userAgent
      }).catch(err => console.error('[Sign-In Email Error]', err.message));
      signInEmailStatus = { dispatched: true, to: normalizedEmail };
    }

    return res.status(200).json({
      success: true,
      message: 'Login successful.',
      token,
      signInEmail: signInEmailStatus,
      admin: {
        email: normalizedEmail,
        displayName: settings.adminDisplayName || displayName,
        role: 'Administrator'
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({
      success: false,
      message: 'An error occurred during login.'
    });
  }
}

export async function verifyToken(req, res) {
  try {
    return res.status(200).json({
      success: true,
      authenticated: true,
      admin: req.admin
    });
  } catch (err) {
    return res.status(401).json({
      success: false,
      authenticated: false
    });
  }
}

export async function logout(req, res) {
  return res.status(200).json({
    success: true,
    message: 'Logged out successfully.'
  });
}

export async function changePassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body;
    const adminEmail = (req.admin?.email || DEFAULT_ADMIN_EMAIL).toLowerCase();

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Current password and new password are required.'
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 6 characters long.'
      });
    }

    const adminRecord = await getAdminByEmail(adminEmail);
    let currentMatches = false;

    if (adminRecord && adminRecord.passwordHash) {
      currentMatches = await bcrypt.compare(currentPassword, adminRecord.passwordHash);
    } else {
      currentMatches = currentPassword === DEFAULT_ADMIN_PASSWORD;
    }

    if (!currentMatches) {
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect.'
      });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    const updated = await updateAdminPassword(adminEmail, newHash);

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Administrator account not found.'
      });
    }

    const settings = await getAdminSettings();
    sendPasswordChangedEmail({
      email: adminEmail,
      adminName: settings.adminDisplayName || adminRecord?.displayName || 'Administrator'
    }).catch(err => console.error('[Password Changed Email Error]', err.message));

    return res.status(200).json({
      success: true,
      message: 'Password updated successfully.'
    });
  } catch (err) {
    console.error('changePassword error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to update password.'
    });
  }
}

export async function getSettings(req, res) {
  try {
    const settings = await getAdminSettings();
    const adminEmail = req.admin?.email || settings.adminEmail;
    return res.status(200).json({
      success: true,
      data: {
        ...settings,
        adminEmail
      }
    });
  } catch (err) {
    console.error('getSettings error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve admin settings.'
    });
  }
}

export async function saveSettings(req, res) {
  try {
    const currentEmail = (req.admin?.email || DEFAULT_ADMIN_EMAIL).toLowerCase();
    const updates = req.body || {};

    let newToken = null;
    const nextEmail = updates.adminEmail ? updates.adminEmail.trim().toLowerCase() : currentEmail;

    if (nextEmail !== currentEmail || updates.adminDisplayName) {
      await updateAdminProfile(currentEmail, {
        newEmail: nextEmail,
        displayName: updates.adminDisplayName
      });

      if (nextEmail !== currentEmail) {
        newToken = jwt.sign(
          { email: nextEmail, role: 'admin', issuedAt: Date.now() },
          JWT_SECRET,
          { expiresIn: JWT_EXPIRES_IN }
        );
      }
    }

    const saved = await updateAdminSettings({
      ...updates,
      adminEmail: nextEmail
    });

    return res.status(200).json({
      success: true,
      message: 'Settings saved successfully.',
      data: saved,
      ...(newToken ? { token: newToken } : {})
    });
  } catch (err) {
    console.error('saveSettings error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to save settings.'
    });
  }
}

export async function sendSignInNotification(req, res) {
  try {
    const settings = await getAdminSettings();
    const primary = await getPrimaryAdmin();
    const targetEmail = req.admin?.email || settings.adminEmail || primary?.email || DEFAULT_ADMIN_EMAIL;

    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || 'Unknown';
    const userAgent = req.headers['user-agent'] || 'Web Browser';

    const result = await sendAdminSignInEmail({
      email: targetEmail,
      adminName: settings.adminDisplayName || primary?.displayName || 'Administrator',
      ip,
      userAgent
    });

    return res.status(200).json({
      success: true,
      message: `Sign-in email processed for ${targetEmail}.`,
      to: targetEmail,
      mailer: result
    });
  } catch (err) {
    console.error('sendSignInNotification error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to send sign-in notification email.'
    });
  }
}
