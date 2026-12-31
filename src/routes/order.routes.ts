import { Router } from 'express';
import {
  getAllOrders,
  getMyOrders,
  updateOrderStatus,
  trackOrder,
  lookupRefills,
} from '../controllers/order.controller';
import { authenticate } from '../middleware/auth';

const router = Router();

// Public customer lookup endpoints
router.get('/track', trackOrder);
router.post('/refills', lookupRefills);

// Admin / Staff Dashboard (View Everything)
router.get('/all', authenticate, getAllOrders);

// Customer App (View their own history)
router.get('/my-orders', authenticate, getMyOrders);

// Update Status (Admin / Staff)
router.put('/:id/status', authenticate, updateOrderStatus);

export default router;
