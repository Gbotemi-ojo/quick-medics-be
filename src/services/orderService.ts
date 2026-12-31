import { db } from '../config/database';
import { orders, orderItems, drugs, categories } from '../../db/schema';
import { eq, desc, inArray, or, like } from 'drizzle-orm';

export const orderService = {
  // 1. CREATE ORDER (For Customer Checkout)
  createOrder: async (orderData: any, items: any[]) => {
    const userId = orderData.userId ? parseInt(orderData.userId.toString(), 10) : null;

    const [result] = await db
      .insert(orders)
      .values({
        userId,
        customerName: orderData.customerName,
        customerEmail: orderData.customerEmail,
        customerPhone: orderData.customerPhone,
        deliveryAddress: orderData.deliveryAddress,
        totalAmount: orderData.totalAmount.toString(),
        paystackReference: orderData.paystackReference,
        status: 'paid',
      })
      .$returningId();

    const orderId = result.id;

    if (items && items.length > 0) {
      const itemsToInsert = items.map((item: any) => {
        const parsedDrugId = item.isBundle ? null : parseInt(item.id, 10);
        return {
          orderId,
          drugId: parsedDrugId && !isNaN(parsedDrugId) ? parsedDrugId : null,
          productName: item.productName || item.name || 'Item',
          quantity: parseInt(item.qty || item.quantity || 1, 10),
          price: Number(item.price || 0).toString(),
        };
      });
      await db.insert(orderItems).values(itemsToInsert);
    }

    return orderId;
  },

  // 2. GET USER ORDERS (For Customer Order History)
  getUserOrders: async (userId: number) => {
    const userOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.createdAt));

    if (userOrders.length === 0) return [];

    const orderIds = userOrders.map((o) => o.id);
    const items = await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds));

    return userOrders.map((order) => ({
      ...order,
      items: items.filter((i) => i.orderId === order.id),
    }));
  },

  // 3. GET ALL ORDERS (For Admin / Staff Dashboard)
  getAllOrders: async () => {
    const allOrders = await db.select().from(orders).orderBy(desc(orders.createdAt));

    if (allOrders.length === 0) return [];

    const orderIds = allOrders.map((o) => o.id);
    const items = await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds));

    return allOrders.map((order) => ({
      ...order,
      items: items.filter((i) => i.orderId === order.id),
    }));
  },

  // 4. UPDATE ORDER STATUS
  updateOrderStatus: async (orderId: number, status: string) => {
    await db.update(orders).set({ status }).where(eq(orders.id, orderId));
    return { success: true };
  },

  // 5. PUBLIC ORDER TRACKING (by Order ID, Paystack Reference, or Email)
  trackOrders: async (ref?: string, email?: string) => {
    const cleanRef = (ref || '').trim().replace(/^#/, '').replace(/^QM-/i, '');
    const cleanEmail = (email || '').trim().toLowerCase();

    let matchedOrders: any[] = [];

    if (cleanRef) {
      const numericId = /^\d+$/.test(cleanRef) ? parseInt(cleanRef, 10) : null;
      if (numericId !== null) {
        matchedOrders = await db
          .select()
          .from(orders)
          .where(or(eq(orders.id, numericId), eq(orders.paystackReference, cleanRef)))
          .orderBy(desc(orders.createdAt))
          .limit(5);
      } else {
        matchedOrders = await db
          .select()
          .from(orders)
          .where(like(orders.paystackReference, `%${cleanRef}%`))
          .orderBy(desc(orders.createdAt))
          .limit(5);
      }
    } else if (cleanEmail) {
      matchedOrders = await db
        .select()
        .from(orders)
        .where(eq(orders.customerEmail, cleanEmail))
        .orderBy(desc(orders.createdAt))
        .limit(10);
    }

    if (matchedOrders.length === 0) return [];

    const orderIds = matchedOrders.map((o) => o.id);
    const items = await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds));

    return matchedOrders.map((order) => ({
      id: order.id,
      reference: order.paystackReference,
      customerName: order.customerName,
      status: order.status,
      totalAmount: Number(order.totalAmount),
      deliveryAddress: order.deliveryAddress,
      createdAt: order.createdAt,
      items: items
        .filter((i) => i.orderId === order.id)
        .map((i) => ({
          id: i.id,
          drugId: i.drugId,
          productName: i.productName,
          quantity: i.quantity,
          price: Number(i.price),
        })),
    }));
  },

  // 6. REFILL LOOKUP (by Email or Phone -> returns past medications with live stock & price)
  findRefills: async (contact: string) => {
    const clean = (contact || '').trim();
    if (!clean) return { orders: [], medications: [] };

    const isEmail = clean.includes('@');
    const matchedOrders = await db
      .select()
      .from(orders)
      .where(isEmail ? eq(orders.customerEmail, clean.toLowerCase()) : like(orders.customerPhone, `%${clean.slice(-9)}%`))
      .orderBy(desc(orders.createdAt))
      .limit(15);

    if (matchedOrders.length === 0) return { orders: [], medications: [] };

    const orderIds = matchedOrders.map((o) => o.id);
    const pastItems = await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds));

    const drugIds = Array.from(new Set(pastItems.map((i) => i.drugId).filter((id): id is number => Boolean(id))));
    let liveDrugsMap = new Map<number, any>();

    if (drugIds.length > 0) {
      const liveDrugs = await db
        .select({
          id: drugs.id,
          name: drugs.name,
          activeIngredient: drugs.activeIngredient,
          volume: drugs.volume,
          price: drugs.retailPrice,
          stock: drugs.stock,
          image: drugs.imageUrl,
          category: categories.name,
          isPrescriptionRequired: drugs.isPrescriptionRequired,
          discountPercent: drugs.discountPercent,
          expiry: drugs.expiryDate,
        })
        .from(drugs)
        .leftJoin(categories, eq(drugs.categoryId, categories.id))
        .where(inArray(drugs.id, drugIds));

      liveDrugs.forEach((d) => liveDrugsMap.set(d.id, d));
    }

    // Deduplicate medications by drugId or productName, preserving most recent order date
    const medMap = new Map<string, any>();
    for (const order of matchedOrders) {
      const itemsForOrder = pastItems.filter((i) => i.orderId === order.id);
      for (const item of itemsForOrder) {
        const key = item.drugId ? `drug-${item.drugId}` : `name-${item.productName.toLowerCase()}`;
        if (!medMap.has(key)) {
          const live = item.drugId ? liveDrugsMap.get(item.drugId) : null;
          medMap.set(key, {
            drugId: item.drugId,
            productName: live?.name || item.productName,
            activeIngredient: live?.activeIngredient || null,
            volume: live?.volume || null,
            price: live ? Number(live.price) : Number(item.price),
            stock: live ? Number(live.stock) : 0,
            image: live?.image || null,
            category: live?.category || null,
            isPrescriptionRequired: Boolean(live?.isPrescriptionRequired),
            discountPercent: Number(live?.discountPercent || 0),
            lastQuantity: item.quantity,
            lastOrderedAt: order.createdAt,
            lastOrderId: order.id,
            inCatalog: Boolean(live),
          });
        }
      }
    }

    return {
      orders: matchedOrders.map((o) => ({
        id: o.id,
        reference: o.paystackReference,
        status: o.status,
        totalAmount: Number(o.totalAmount),
        createdAt: o.createdAt,
        items: pastItems.filter((i) => i.orderId === o.id),
      })),
      medications: Array.from(medMap.values()),
    };
  },
};
