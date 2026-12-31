import test from 'node:test';
import assert from 'node:assert/strict';
import {
  trackOrder,
  lookupRefills,
  updateOrderStatus,
  getMyOrders,
} from '../src/controllers/order.controller';
import { orderService } from '../src/services/orderService';

function createMockRes() {
  return {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: null as any,
    setHeader(name: string, val: string) {
      this.headers[name] = val;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
  };
}

test('trackOrder rejects empty lookup and returns orders for valid ref or email', async (t) => {
  const emptyRes = createMockRes();
  await trackOrder({ query: {} } as any, emptyRes as any);
  assert.equal(emptyRes.statusCode, 400);

  t.mock.method(orderService, 'trackOrders', async (ref?: string, email?: string) => [
    {
      id: 104,
      reference: ref || 'PS_REF_104',
      customerName: 'Tunde',
      status: 'shipped',
      totalAmount: 14500,
      deliveryAddress: 'Ipaja, Lagos',
      createdAt: new Date(),
      items: [{ id: 1, drugId: 5, productName: 'Augmentin', quantity: 1, price: 14500 }],
    },
  ]);

  const okRes = createMockRes();
  await trackOrder({ query: { ref: 'QM-104' } } as any, okRes as any);
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.data[0].id, 104);
  assert.equal(okRes.headers['Cache-Control'], 'no-store');
});

test('lookupRefills validates contact and returns past medications with live stock', async (t) => {
  const emptyRes = createMockRes();
  await lookupRefills({ body: {} } as any, emptyRes as any);
  assert.equal(emptyRes.statusCode, 400);

  t.mock.method(orderService, 'findRefills', async (contact: string) => ({
    orders: [{ id: 88, status: 'delivered', totalAmount: 5000 }],
    medications: [
      {
        drugId: 12,
        productName: 'Metformin 500mg',
        price: 1500,
        stock: 20,
        lastQuantity: 2,
        inCatalog: true,
      },
    ],
  }));

  const okRes = createMockRes();
  await lookupRefills({ body: { contact: 'ada@example.com' } } as any, okRes as any);
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.data.medications.length, 1);
  assert.equal(okRes.body.data.medications[0].productName, 'Metformin 500mg');
});

test('updateOrderStatus accepts pharmacy fulfillment statuses and rejects invalid ones', async (t) => {
  const updatedStatuses: string[] = [];
  t.mock.method(orderService, 'updateOrderStatus', async (_id: number, status: string) => {
    updatedStatuses.push(status);
    return { success: true };
  });

  for (const valid of ['paid', 'confirmed', 'processing', 'ready_for_pickup', 'shipped', 'delivered', 'cancelled']) {
    const res = createMockRes();
    await updateOrderStatus({ params: { id: '5' }, body: { status: valid } } as any, res as any);
    assert.equal(res.statusCode, 200, `status ${valid} should succeed`);
  }
  assert.equal(updatedStatuses.length, 7);

  const badRes = createMockRes();
  await updateOrderStatus({ params: { id: '5' }, body: { status: 'teleported' } } as any, badRes as any);
  assert.equal(badRes.statusCode, 400);
});

test('getMyOrders enforces authentication', async () => {
  const res = createMockRes();
  await getMyOrders({} as any, res as any);
  assert.equal(res.statusCode, 401);
});
