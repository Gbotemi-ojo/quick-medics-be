import { Router } from 'express';
import {
  register,
  login,
  forgotPassword,
  resetPassword,
  googleAuth,
  listStaff,
  createStaff,
  updateStaffRole,
  removeStaff,
} from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);
router.post('/google', googleAuth);

// Staff management routes (for Management App)
router.get('/staff', authenticate, listStaff);
router.post('/staff', authenticate, createStaff);
router.put('/staff/:id', authenticate, updateStaffRole);
router.delete('/staff/:id', authenticate, removeStaff);

export default router;
