import { Request, Response } from 'express';
import { db } from '../config/database';
import { users } from '../../db/schema';
import { eq, inArray, desc } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { sendOtpEmail } from '../services/emailService';
import { OAuth2Client } from 'google-auth-library';

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// Register User
export const register = async (req: Request, res: Response) => {
  try {
    const { fullName, email, password, phone } = req.body;

    const [existingUser] = await db.select().from(users).where(eq(users.email, email));
    if (existingUser) {
      return res.status(400).json({ success: false, message: 'Email already registered' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    await db.insert(users).values({
      fullName,
      email,
      password: hashedPassword,
      phone,
    });

    const [newUser] = await db.select().from(users).where(eq(users.email, email));

    const token = jwt.sign(
      { id: newUser.id, email: newUser.email, role: newUser.role || 'user' },
      process.env.JWT_SECRET || 'secret_key_change_me',
      { expiresIn: '7d' }
    );

    res.status(201).json({
      success: true,
      token,
      user: {
        id: newUser.id,
        name: newUser.fullName,
        email: newUser.email,
        phone: newUser.phone,
        role: newUser.role || 'user',
      },
    });
  } catch (error) {
    console.error('Register Error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Login User
export const login = async (req: Request, res: Response) => {
  const { email, password } = req.body;

  try {
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    if (!user.password) {
      return res.status(401).json({ success: false, message: 'Please login with Google' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role || 'user' },
      process.env.JWT_SECRET || 'secret_key_change_me',
      { expiresIn: '7d' }
    );

    res.json({
      success: true,
      token,
      user: {
        id: user.id,
        name: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role || 'user',
      },
    });
  } catch (error) {
    console.error('Login Error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Forgot Password
export const forgotPassword = async (req: Request, res: Response) => {
  const { email } = req.body;
  try {
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const otp = crypto.randomInt(100000, 999999).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await db.update(users).set({ otp, otpExpiresAt: expiresAt }).where(eq(users.id, user.id));
    await sendOtpEmail(email, otp);

    res.json({ success: true, message: 'OTP sent to email' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Reset Password
export const resetPassword = async (req: Request, res: Response) => {
  const { email, otp, newPassword } = req.body;
  try {
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (!user || user.otp !== otp) return res.status(400).json({ success: false, message: 'Invalid OTP' });
    if (new Date() > (user.otpExpiresAt as Date)) return res.status(400).json({ success: false, message: 'OTP expired' });

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await db.update(users).set({ password: hashedPassword, otp: null, otpExpiresAt: null }).where(eq(users.id, user.id));

    res.json({ success: true, message: 'Password reset successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Google Auth
export const googleAuth = async (req: Request, res: Response) => {
  try {
    const { credential } = req.body;

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();

    if (!payload || !payload.email) {
      return res.status(400).json({ success: false, message: 'Invalid Google Token' });
    }

    const { email, name, sub: googleId } = payload;

    let [user] = await db.select().from(users).where(eq(users.email, email));

    if (!user) {
      await db.insert(users).values({
        fullName: name || 'Google User',
        email,
        googleId,
        password: null,
        role: 'user',
      });
      [user] = await db.select().from(users).where(eq(users.email, email));
    } else if (!user.googleId) {
      await db.update(users).set({ googleId }).where(eq(users.id, user.id));
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      process.env.JWT_SECRET || 'secret_key_change_me',
      { expiresIn: '7d' }
    );

    res.json({
      success: true,
      token,
      user: { id: user.id, name: user.fullName, email: user.email, role: user.role },
    });
  } catch (error) {
    console.error('Google Auth Error:', error);
    res.status(500).json({ success: false, message: 'Google Authentication Failed' });
  }
};

// --- STAFF MANAGEMENT (FOR MANAGEMENT APP) ---
export const listStaff = async (req: Request, res: Response) => {
  try {
    const staffUsers = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        phone: users.phone,
        role: users.role,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(inArray(users.role, ['admin', 'staff']))
      .orderBy(desc(users.createdAt));

    res.status(200).json({ success: true, data: staffUsers });
  } catch (error) {
    console.error('List Staff Error:', error);
    res.status(500).json({ success: false, message: 'Failed to list staff accounts' });
  }
};

export const createStaff = async (req: Request, res: Response) => {
  try {
    const { fullName, email, phone, password, role } = req.body;
    if (!fullName || !email || !password) {
      return res.status(400).json({ success: false, message: 'Full name, email, and password are required' });
    }

    const safeRole = role === 'admin' ? 'admin' : 'staff';
    const [existing] = await db.select().from(users).where(eq(users.email, email.trim())).limit(1);

    if (existing) {
      // Promote existing user to staff/admin and optionally update password
      const hashedPassword = await bcrypt.hash(password, 10);
      await db
        .update(users)
        .set({ fullName: fullName.trim(), phone: phone || existing.phone, role: safeRole, password: hashedPassword })
        .where(eq(users.id, existing.id));
      return res.status(200).json({ success: true, message: 'Existing account updated to staff access' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    await db.insert(users).values({
      fullName: fullName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone || null,
      password: hashedPassword,
      role: safeRole,
    });

    res.status(201).json({ success: true, message: 'Staff account created' });
  } catch (error) {
    console.error('Create Staff Error:', error);
    res.status(500).json({ success: false, message: 'Failed to create staff account' });
  }
};

export const updateStaffRole = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string, 10);
    const { role, fullName, phone } = req.body;
    const payload: any = {};
    if (role && ['admin', 'staff', 'user'].includes(role)) payload.role = role;
    if (fullName) payload.fullName = fullName.trim();
    if (phone !== undefined) payload.phone = phone;

    await db.update(users).set(payload).where(eq(users.id, id));
    res.status(200).json({ success: true, message: 'Staff updated' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update staff' });
  }
};

export const removeStaff = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string, 10);
    // Demote back to 'user' rather than hard-deleting user order references
    await db.update(users).set({ role: 'user' }).where(eq(users.id, id));
    res.status(200).json({ success: true, message: 'Staff access revoked' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to revoke staff access' });
  }
};
