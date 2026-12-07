import express from 'express';
import {
  login,
  verifyToken,
  logout,
  changePassword,
  getSettings,
  saveSettings,
  sendSignInNotification
} from '../controllers/authController.js';
import { requireAdminAuth } from '../middleware/auth.js';

const router = express.Router();

router.post('/login', login);
router.get('/verify', requireAdminAuth, verifyToken);
router.post('/logout', logout);
router.put('/change-password', requireAdminAuth, changePassword);
router.get('/settings', requireAdminAuth, getSettings);
router.put('/settings', requireAdminAuth, saveSettings);
router.post('/send-signin-email', requireAdminAuth, sendSignInNotification);
router.post('/signin-alert', sendSignInNotification);

export default router;
