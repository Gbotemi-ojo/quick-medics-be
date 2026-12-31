import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import drugRoutes from '../src/routes/drug.routes';
import orderRoutes from '../src/routes/order.routes';
import authRoutes from '../src/routes/auth.routes';
import { drugService } from '../src/services/drugService';
import { orderService } from '../src/services/orderService';

const SECRET = process.env.JWT_SECRET || 'secret_key_change_me';

function startTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api/drugs', drugRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/auth', authRoutes);

  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('HTTP route wiring protects staff endpoints and resolves /bundles before /:id', async (t) => {
  const { server, baseUrl } = await startTestServer();
  t.after(() => server.close());

  t.mock.method(drugService, 'getAllBundles', async () => [
    { id: 1, name: 'Wellness Pack', price: 9500, isAvailable: true, items: [] },
  ]);
  t.mock.method(drugService, 'getDrugStats', async () => ({
    totalDrugs: 100,
    inStock: 90,
    lowStock: 5,
    outOfStock: 5,
    rxCount: 10,
    featuredCount: 8,
    expiringSoon: 2,
    totalCategories: 12,
  }));
  t.mock.method(orderService, 'trackOrders', async () => [{ id: 77, status: 'paid', items: [] }]);

  // 1. /api/drugs/bundles must NOT be swallowed by /api/drugs/:id
  const bundlesRes = await fetch(`${baseUrl}/api/drugs/bundles?activeOnly=true`);
  assert.equal(bundlesRes.status, 200);
  const bundlesJson: any = await bundlesRes.json();
  assert.equal(bundlesJson.data[0].name, 'Wellness Pack');

  // 2. Staff write endpoints reject unauthenticated requests with 401
  const unauthCreate = await fetch(`${baseUrl}/api/drugs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test' }),
  });
  assert.equal(unauthCreate.status, 401);

  const unauthStock = await fetch(`${baseUrl}/api/drugs/1/stock`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stock: 5 }),
  });
  assert.equal(unauthStock.status, 401);

  const unauthStaff = await fetch(`${baseUrl}/api/auth/staff`);
  assert.equal(unauthStaff.status, 401);

  // 3. Authenticated staff request succeeds on /api/drugs/stats
  const token = jwt.sign({ id: 1, email: 'admin@quickmedics.ng', role: 'admin' }, SECRET);
  const statsRes = await fetch(`${baseUrl}/api/drugs/stats`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(statsRes.status, 200);
  const statsJson: any = await statsRes.json();
  assert.equal(statsJson.data.totalDrugs, 100);

  // 4. Public /api/orders/track works without auth
  const trackRes = await fetch(`${baseUrl}/api/orders/track?ref=77`);
  assert.equal(trackRes.status, 200);
  const trackJson: any = await trackRes.json();
  assert.equal(trackJson.data[0].id, 77);
});
