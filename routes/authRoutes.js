import express from 'express';
import { login, verifyToken, logout } from '../controllers/authController.js';
import { requireAdminAuth } from '../middleware/auth.js';

const router = express.Router();

router.post('/login', login);
router.get('/verify', requireAdminAuth, verifyToken);
router.post('/logout', logout);

export default router;
