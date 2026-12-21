import express from 'express';
import {
  subscribe,
  unsubscribe,
  getAllSubscribers,
  deleteSubscriber,
  broadcastNewsletter,
  sendTestNewsletter
} from '../controllers/newsletterController.js';
import { requireAdminAuth } from '../middleware/auth.js';

const router = express.Router();

// Public routes
router.post('/subscribe', subscribe);
router.post('/unsubscribe', unsubscribe);

// Admin routes
router.get('/subscribers', requireAdminAuth, getAllSubscribers);
router.delete('/subscribers/:id', requireAdminAuth, deleteSubscriber);
router.post('/test', requireAdminAuth, sendTestNewsletter);
router.post('/broadcast', requireAdminAuth, broadcastNewsletter);

export default router;
