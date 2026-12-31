import { Request, Response } from 'express';
import { orderService } from '../services/orderService';

// --- ADMIN / STAFF: Get All Orders ---
export const getAllOrders = async (req: Request, res: Response) => {
  try {
    const orders = await orderService.getAllOrders();
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ success: true, data: orders });
  } catch (error) {
    console.error('Fetch All Orders Error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch orders' });
  }
};

// --- CUSTOMER: Get My Orders ---
export const getMyOrders = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const orders = await orderService.getUserOrders(Number(userId));
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ success: true, data: orders });
  } catch (error) {
    console.error('Get My Orders Error:', error);
    res.status(500).json({ success: false, message: 'Error fetching your orders' });
  }
};

// --- PUBLIC: Track Order by Reference / Order ID / Email ---
export const trackOrder = async (req: Request, res: Response) => {
  try {
    const ref = (req.query.ref as string) || '';
    const email = (req.query.email as string) || '';
    if (!ref.trim() && !email.trim()) {
      return res.status(400).json({ success: false, message: 'Provide an order reference or email address.' });
    }

    const orders = await orderService.trackOrders(ref, email);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ success: true, data: orders });
  } catch (error) {
    console.error('Track Order Error:', error);
    res.status(500).json({ success: false, message: 'Failed to look up order' });
  }
};

// --- PUBLIC: Refill Lookup by Email or Phone ---
export const lookupRefills = async (req: Request, res: Response) => {
  try {
    const { contact, email, phone } = req.body;
    const lookupValue = (contact || email || phone || '').trim();
    if (!lookupValue) {
      return res.status(400).json({ success: false, message: 'Please enter your email address or phone number.' });
    }

    const result = await orderService.findRefills(lookupValue);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error('Lookup Refills Error:', error);
    res.status(500).json({ success: false, message: 'Failed to look up refills' });
  }
};

// --- ADMIN / STAFF: Update Order Status ---
export const updateOrderStatus = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const validStatuses = [
      'pending',
      'paid',
      'confirmed',
      'processing',
      'ready_for_pickup',
      'shipped',
      'delivered',
      'cancelled',
    ];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }

    await orderService.updateOrderStatus(Number(id), status);
    res.status(200).json({ success: true, message: 'Order status updated' });
  } catch (error) {
    console.error('Update Status Error:', error);
    res.status(500).json({ success: false, message: 'Failed to update status' });
  }
};
