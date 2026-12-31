import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDrugs,
  getDrug,
  createDrug,
  updateDrug,
  patchDrugStock,
  deleteDrug,
  getDrugStats,
  createCategory,
  deleteCategory,
  getBundles,
  getBundle,
  createBundle,
  updateBundle,
  deleteBundle,
} from '../src/controllers/drug.controller';
import { drugService } from '../src/services/drugService';

function createMockRes() {
  return {
    statusCode: 200,
    body: null as any,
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

test('getDrugs forwards all filter, search, and pagination params to drugService', async (t) => {
  let capturedFilters: any = null;
  t.mock.method(drugService, 'getAllDrugs', async (filters: any) => {
    capturedFilters = filters;
    return { items: [{ id: 1, name: 'Augmentin' }], totalItems: 1, totalPages: 1, currentPage: 2 };
  });

  const req: any = {
    query: {
      page: '2',
      limit: '20',
      q: 'amoxicillin',
      category: 'ANTIBIOTICS',
      stockStatus: 'low_stock',
      rx: 'true',
      featured: 'true',
      sortBy: 'expiry',
      sortOrder: 'asc',
    },
  };
  const res = createMockRes();

  await getDrugs(req, res as any);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.deepEqual(capturedFilters, {
    page: 2,
    limit: 20,
    searchQuery: 'amoxicillin',
    category: 'ANTIBIOTICS',
    stockStatus: 'low_stock',
    rx: 'true',
    featured: 'true',
    sortBy: 'expiry',
    sortOrder: 'asc',
  });
});

test('getDrug validates numeric ID and handles missing vs found drug', async (t) => {
  const badReq: any = { params: { id: 'not-a-number' } };
  const badRes = createMockRes();
  await getDrug(badReq, badRes as any);
  assert.equal(badRes.statusCode, 400);

  t.mock.method(drugService, 'getDrugById', async (id: number) =>
    id === 99 ? { id: 99, name: 'Panadol Extra', isPrescriptionRequired: false } : null
  );

  const missingRes = createMockRes();
  await getDrug({ params: { id: '404' } } as any, missingRes as any);
  assert.equal(missingRes.statusCode, 404);

  const okRes = createMockRes();
  await getDrug({ params: { id: '99' } } as any, okRes as any);
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.data.name, 'Panadol Extra');
});

test('createDrug, updateDrug, and patchDrugStock delegate properly', async (t) => {
  t.mock.method(drugService, 'createOrUpdateDrug', async (body: any) => ({ id: 10, ...body }));
  t.mock.method(drugService, 'updateDrug', async (id: number, body: any) => ({ id, ...body }));
  t.mock.method(drugService, 'updateDrugStock', async (id: number, stock?: number) =>
    id === 10 ? { id, stock: stock ?? 0 } : null
  );

  const createRes = createMockRes();
  await createDrug(
    { body: { name: 'Coartem 80/480', retailPrice: 4500, stock: 12, isPrescriptionRequired: true } } as any,
    createRes as any
  );
  assert.equal(createRes.statusCode, 201);
  assert.equal(createRes.body.data.id, 10);

  const updateRes = createMockRes();
  await updateDrug({ params: { id: '10' }, body: { stock: 0, discountPercent: 10 } } as any, updateRes as any);
  assert.equal(updateRes.statusCode, 200);
  assert.equal(updateRes.body.data.stock, 0);

  const patchRes = createMockRes();
  await patchDrugStock({ params: { id: '10' }, body: { stock: 25 } } as any, patchRes as any);
  assert.equal(patchRes.statusCode, 200);
  assert.equal(patchRes.body.data.stock, 25);

  const patchMissingRes = createMockRes();
  await patchDrugStock({ params: { id: '999' }, body: { stock: 5 } } as any, patchMissingRes as any);
  assert.equal(patchMissingRes.statusCode, 404);
});

test('deleteDrug and deleteCategory return 400 on FK constraint error', async (t) => {
  const fkErr: any = new Error('FK constraint');
  fkErr.code = 'ER_ROW_IS_REFERENCED_2';

  t.mock.method(drugService, 'deleteDrug', async () => {
    throw fkErr;
  });
  t.mock.method(drugService, 'deleteCategory', async () => {
    throw fkErr;
  });

  const drugRes = createMockRes();
  await deleteDrug({ params: { id: '5' } } as any, drugRes as any);
  assert.equal(drugRes.statusCode, 400);
  assert.match(drugRes.body.message, /existing customer orders/i);

  const catRes = createMockRes();
  await deleteCategory({ params: { id: '2' } } as any, catRes as any);
  assert.equal(catRes.statusCode, 400);
  assert.match(catRes.body.message, /drugs currently assigned/i);
});

test('createCategory validates name and duplicates', async (t) => {
  const emptyRes = createMockRes();
  await createCategory({ body: { name: '   ' } } as any, emptyRes as any);
  assert.equal(emptyRes.statusCode, 400);

  t.mock.method(drugService, 'createCategory', async ({ name }: any) => {
    if (name === 'Pain Relief') throw new Error('Category already exists');
    return { id: 55 };
  });

  const dupRes = createMockRes();
  await createCategory({ body: { name: 'Pain Relief' } } as any, dupRes as any);
  assert.equal(dupRes.statusCode, 400);

  const okRes = createMockRes();
  await createCategory({ body: { name: 'Diabetes Care', isFeatured: true } } as any, okRes as any);
  assert.equal(okRes.statusCode, 201);
  assert.equal(okRes.body.data.id, 55);
});

test('getDrugStats returns KPI summary', async (t) => {
  t.mock.method(drugService, 'getDrugStats', async () => ({
    totalDrugs: 1780,
    inStock: 1600,
    lowStock: 80,
    outOfStock: 100,
    rxCount: 250,
    featuredCount: 24,
    expiringSoon: 15,
    totalCategories: 54,
  }));

  const res = createMockRes();
  await getDrugStats({} as any, res as any);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.totalDrugs, 1780);
  assert.equal(res.body.data.lowStock, 80);
});

test('bundle endpoints support list, single lookup, validation, create, update, and delete', async (t) => {
  const sampleBundle = {
    id: 7,
    name: 'Immunity Pack',
    price: 12000,
    retailTotal: 14500,
    isAvailable: true,
    outOfStockItems: [],
    items: [{ drugId: 1, quantity: 2, drugName: 'Vitamin C' }],
  };

  t.mock.method(drugService, 'getAllBundles', async () => [sampleBundle]);
  t.mock.method(drugService, 'getBundleById', async (id: number) => (id === 7 ? sampleBundle : null));
  t.mock.method(drugService, 'createBundle', async () => sampleBundle);
  t.mock.method(drugService, 'updateBundle', async () => ({ ...sampleBundle, price: 11500 }));
  t.mock.method(drugService, 'deleteBundle', async () => true);

  const listRes = createMockRes();
  await getBundles({ query: { activeOnly: 'true' } } as any, listRes as any);
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.body.data.length, 1);

  const singleMissing = createMockRes();
  await getBundle({ params: { id: '999' } } as any, singleMissing as any);
  assert.equal(singleMissing.statusCode, 404);

  const invalidCreate = createMockRes();
  await createBundle({ body: { name: 'Missing Price' } } as any, invalidCreate as any);
  assert.equal(invalidCreate.statusCode, 400);

  const created = createMockRes();
  await createBundle({ body: { name: 'Immunity Pack', price: 12000, items: [{ drugId: 1, quantity: 2 }] } } as any, created as any);
  assert.equal(created.statusCode, 201);

  const updated = createMockRes();
  await updateBundle({ params: { id: '7' }, body: { price: 11500 } } as any, updated as any);
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.body.data.price, 11500);

  const deleted = createMockRes();
  await deleteBundle({ params: { id: '7' } } as any, deleted as any);
  assert.equal(deleted.statusCode, 200);
});
