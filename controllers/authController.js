import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || 'fortress-advisory-jwt-super-secret-key-2026-production-token';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

const DEFAULT_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@fortressadvisory.com').toLowerCase();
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

    // Verify credentials
    const isDefaultAdmin = normalizedEmail === DEFAULT_ADMIN_EMAIL && password === DEFAULT_ADMIN_PASSWORD;
    // Allow demo/fallback pattern in development if password is at least 4 characters
    const isValidDevPass = process.env.NODE_ENV !== 'production' && (isDefaultAdmin || (normalizedEmail.includes('@') && password.length >= 4));

    if (!isDefaultAdmin && !isValidDevPass) {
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

    return res.status(200).json({
      success: true,
      message: 'Login successful.',
      token,
      admin: {
        email: normalizedEmail,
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
