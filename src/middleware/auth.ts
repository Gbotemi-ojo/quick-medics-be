import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'secret_key_change_me';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: number;
    email?: string;
    username?: string;
    role?: string;
  };
}

export const authenticate = (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    res.status(401).json({ message: 'Authentication token required.' });
    return;
  }

  try {
    const user = jwt.verify(token, JWT_SECRET) as {
      id: number;
      email?: string;
      username?: string;
      role?: string;
    };

    (req as AuthenticatedRequest).user = user;
    next();
  } catch (err) {
    console.error('JWT verification failed:', err);
    res.status(403).json({ message: 'Invalid or expired token.' });
    return;
  }
};

export const requireStaff = (req: Request, res: Response, next: NextFunction) => {
  const role = (req as AuthenticatedRequest).user?.role;
  if (role && role !== 'admin' && role !== 'staff') {
    res.status(403).json({ success: false, message: 'Staff or Admin access required.' });
    return;
  }
  next();
};
