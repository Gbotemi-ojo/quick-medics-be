import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { authenticate, requireStaff, AuthenticatedRequest } from '../src/middleware/auth';

const SECRET = process.env.JWT_SECRET || 'secret_key_change_me';

function createMockRes() {
  const res: any = {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

test('authenticate returns 401 when Authorization header is missing', () => {
  const req: any = { headers: {} };
  const res = createMockRes();
  let calledNext = false;

  authenticate(req, res, () => {
    calledNext = true;
  });

  assert.equal(calledNext, false);
  assert.equal(res.statusCode, 401);
  assert.match(res.body.message, /token required/i);
});

test('authenticate returns 403 when token is invalid', () => {
  const req: any = { headers: { authorization: 'Bearer invalid.jwt.token' } };
  const res = createMockRes();
  let calledNext = false;

  authenticate(req, res, () => {
    calledNext = true;
  });

  assert.equal(calledNext, false);
  assert.equal(res.statusCode, 403);
  assert.match(res.body.message, /invalid or expired/i);
});

test('authenticate attaches user payload and calls next on valid JWT', () => {
  const token = jwt.sign({ id: 42, email: 'pharm@quickmedics.ng', role: 'staff' }, SECRET);
  const req: any = { headers: { authorization: `Bearer ${token}` } };
  const res = createMockRes();
  let calledNext = false;

  authenticate(req, res, () => {
    calledNext = true;
  });

  assert.equal(calledNext, true);
  assert.equal((req as AuthenticatedRequest).user?.id, 42);
  assert.equal((req as AuthenticatedRequest).user?.role, 'staff');
});

test('requireStaff allows admin and staff roles and blocks standard users', () => {
  for (const role of ['admin', 'staff']) {
    const req: any = { user: { id: 1, role } };
    const res = createMockRes();
    let passed = false;
    requireStaff(req, res, () => {
      passed = true;
    });
    assert.equal(passed, true, `role ${role} should pass`);
  }

  const userReq: any = { user: { id: 2, role: 'user' } };
  const userRes = createMockRes();
  let userPassed = false;
  requireStaff(userReq, userRes, () => {
    userPassed = true;
  });
  assert.equal(userPassed, false);
  assert.equal(userRes.statusCode, 403);
});
