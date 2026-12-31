import { eq, sql, or, like, asc, desc, and, gt, lte, gte, inArray } from 'drizzle-orm';
import { db } from '../config/database';
import { drugs, categories, sectionItems, bundles, bundleItems } from '../../db/schema';
import { InferInsertModel } from 'drizzle-orm';

export type DrugInput = {
  Facility_Name?: string;
  Product?: string;
  API?: string;
  Tags?: string;
  Volume?: string;
  Retail_Price?: string | number;
  Cost_Price?: string | number;
  In_Stock?: string | number;
  Availability?: string;
  Expiry?: string;
  Category?: string;
  name?: string;
  activeIngredient?: string;
  tags?: string;
  volume?: string;
  retailPrice?: string | number;
  costPrice?: string | number;
  stock?: string | number;
  category?: string;
  image_url?: string;
  imageUrl?: string;
  expiryDate?: string | null;
  isPrescriptionRequired?: boolean;
  discountPercent?: number | string;
  isFeatured?: boolean;
  description?: string;
  usageWarnings?: string;
};

export type DrugFilters = {
  page?: number;
  limit?: number;
  searchQuery?: string;
  category?: string;
  stockStatus?: string; // 'in_stock' | 'low_stock' | 'out_of_stock' | 'available'
  rx?: string; // 'true' | 'false'
  featured?: string; // 'true'
  sortBy?: string;
  sortOrder?: string;
};

export type BundleInput = {
  name: string;
  description?: string;
  price: string | number;
  imageUrl?: string;
  isActive?: boolean;
  isFeatured?: boolean;
  items?: Array<{ drugId: number; quantity: number }>;
};

const parsePrice = (val: string | number | undefined | null): string | undefined => {
  if (val === undefined || val === null || val === '') return undefined;
  const cleaned = val.toString().replace(/,/g, '').trim();
  return cleaned === '' ? undefined : cleaned;
};

const parseIntSafe = (val: string | number | undefined | null): number | undefined => {
  if (val === undefined || val === null || val === '') return undefined;
  const parsed = parseInt(val.toString(), 10);
  return isNaN(parsed) ? undefined : parsed;
};

const parseDateSafe = (val: string | null | undefined): Date | null | undefined => {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
};

export const drugService = {
  getAllCategories: async () => {
    const rows = await db
      .select({
        id: categories.id,
        name: categories.name,
        description: categories.description,
        isFeatured: categories.isFeatured,
        imageUrl: categories.imageUrl,
        createdAt: categories.createdAt,
        drugCount: sql<number>`count(${drugs.id})`,
      })
      .from(categories)
      .leftJoin(drugs, eq(drugs.categoryId, categories.id))
      .groupBy(categories.id)
      .orderBy(asc(categories.name));

    return rows.map((r) => ({
      ...r,
      drugCount: Number(r.drugCount || 0),
    }));
  },

  createCategory: async (data: { name: string; description?: string; imageUrl?: string; isFeatured?: boolean }) => {
    const cleanName = data.name.trim();
    const [existing] = await db.select().from(categories).where(eq(categories.name, cleanName)).limit(1);
    if (existing) {
      throw new Error('Category already exists');
    }
    const [created] = await db
      .insert(categories)
      .values({
        name: cleanName,
        description: data.description || null,
        imageUrl: data.imageUrl || null,
        isFeatured: Boolean(data.isFeatured),
      })
      .$returningId();
    return created;
  },

  getDrugStats: async () => {
    const now = new Date();
    const ninetyDaysFromNow = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

    const [counts] = await db
      .select({
        totalDrugs: sql<number>`count(*)`,
        inStock: sql<number>`sum(case when ${drugs.stock} > 5 then 1 else 0 end)`,
        lowStock: sql<number>`sum(case when ${drugs.stock} > 0 and ${drugs.stock} <= 5 then 1 else 0 end)`,
        outOfStock: sql<number>`sum(case when ${drugs.stock} <= 0 then 1 else 0 end)`,
        rxCount: sql<number>`sum(case when ${drugs.isPrescriptionRequired} = true then 1 else 0 end)`,
        featuredCount: sql<number>`sum(case when ${drugs.isFeatured} = true then 1 else 0 end)`,
        expiringSoon: sql<number>`sum(case when ${drugs.expiryDate} is not null and ${drugs.expiryDate} <= ${ninetyDaysFromNow} then 1 else 0 end)`,
      })
      .from(drugs);

    const [catCount] = await db.select({ count: sql<number>`count(*)` }).from(categories);

    return {
      totalDrugs: Number(counts?.totalDrugs || 0),
      inStock: Number(counts?.inStock || 0),
      lowStock: Number(counts?.lowStock || 0),
      outOfStock: Number(counts?.outOfStock || 0),
      rxCount: Number(counts?.rxCount || 0),
      featuredCount: Number(counts?.featuredCount || 0),
      expiringSoon: Number(counts?.expiringSoon || 0),
      totalCategories: Number(catCount?.count || 0),
    };
  },

  getDrugById: async (id: number) => {
    const result = await db
      .select({
        id: drugs.id,
        name: drugs.name,
        activeIngredient: drugs.activeIngredient,
        tags: drugs.tags,
        volume: drugs.volume,
        price: drugs.retailPrice,
        costPrice: drugs.costPrice,
        stock: drugs.stock,
        category: categories.name,
        categoryId: drugs.categoryId,
        image: drugs.imageUrl,
        expiry: drugs.expiryDate,
        isPrescriptionRequired: drugs.isPrescriptionRequired,
        discountPercent: drugs.discountPercent,
        isFeatured: drugs.isFeatured,
        description: drugs.description,
        usageWarnings: drugs.usageWarnings,
        createdAt: drugs.createdAt,
        updatedAt: drugs.updatedAt,
      })
      .from(drugs)
      .leftJoin(categories, eq(drugs.categoryId, categories.id))
      .where(eq(drugs.id, id))
      .limit(1);

    return result[0] || null;
  },

  getAllDrugs: async (filters: DrugFilters = {}) => {
    const page = filters.page || 1;
    const limit = filters.limit || 20;
    const searchQuery = (filters.searchQuery || '').trim();
    const category = (filters.category || '').trim();
    const stockStatus = (filters.stockStatus || '').trim();
    const rx = (filters.rx || '').trim();
    const featured = (filters.featured || '').trim();
    const sortBy = filters.sortBy || 'created_at';
    const sortOrder = filters.sortOrder || 'desc';

    const offset = (page - 1) * limit;
    const conditions: any[] = [];

    if (searchQuery) {
      conditions.push(
        or(
          like(drugs.name, `%${searchQuery}%`),
          like(drugs.activeIngredient, `%${searchQuery}%`),
          like(drugs.tags, `%${searchQuery}%`),
          like(categories.name, `%${searchQuery}%`)
        )
      );
    }

    if (category && category.toLowerCase() !== 'all') {
      conditions.push(like(categories.name, category));
    }

    if (stockStatus === 'in_stock') {
      conditions.push(gt(drugs.stock, 5));
    } else if (stockStatus === 'low_stock') {
      conditions.push(and(gt(drugs.stock, 0), lte(drugs.stock, 5)));
    } else if (stockStatus === 'out_of_stock') {
      conditions.push(lte(drugs.stock, 0));
    } else if (stockStatus === 'available') {
      conditions.push(gte(drugs.stock, 1));
    }

    if (rx === 'true') {
      conditions.push(eq(drugs.isPrescriptionRequired, true));
    } else if (rx === 'false') {
      conditions.push(eq(drugs.isPrescriptionRequired, false));
    }

    if (featured === 'true') {
      conditions.push(eq(drugs.isFeatured, true));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    let orderByClause;
    switch (sortBy) {
      case 'price':
        orderByClause = sortOrder === 'asc' ? asc(drugs.retailPrice) : desc(drugs.retailPrice);
        break;
      case 'stock':
        orderByClause = sortOrder === 'asc' ? asc(drugs.stock) : desc(drugs.stock);
        break;
      case 'category':
        orderByClause = sortOrder === 'asc' ? asc(categories.name) : desc(categories.name);
        break;
      case 'name':
        orderByClause = sortOrder === 'asc' ? asc(drugs.name) : desc(drugs.name);
        break;
      case 'expiry':
        orderByClause = sortOrder === 'asc' ? asc(drugs.expiryDate) : desc(drugs.expiryDate);
        break;
      default:
        orderByClause = sortOrder === 'asc' ? asc(drugs.createdAt) : desc(drugs.createdAt);
    }

    const data = await db
      .select({
        id: drugs.id,
        name: drugs.name,
        activeIngredient: drugs.activeIngredient,
        tags: drugs.tags,
        volume: drugs.volume,
        price: drugs.retailPrice,
        costPrice: drugs.costPrice,
        stock: drugs.stock,
        category: categories.name,
        categoryId: drugs.categoryId,
        image: drugs.imageUrl,
        expiry: drugs.expiryDate,
        isPrescriptionRequired: drugs.isPrescriptionRequired,
        discountPercent: drugs.discountPercent,
        isFeatured: drugs.isFeatured,
        description: drugs.description,
        usageWarnings: drugs.usageWarnings,
      })
      .from(drugs)
      .leftJoin(categories, eq(drugs.categoryId, categories.id))
      .where(whereClause)
      .orderBy(orderByClause)
      .limit(limit)
      .offset(offset);

    const [totalResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(drugs)
      .leftJoin(categories, eq(drugs.categoryId, categories.id))
      .where(whereClause);

    const totalItems = Number(totalResult.count);

    return {
      items: data,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / limit)),
      currentPage: page,
    };
  },

  createOrUpdateDrug: async (data: DrugInput) => {
    let categoryId: number;
    const categoryName = (data.Category || data.category || 'Uncategorized').trim();

    const existingCategory = await db.select().from(categories).where(eq(categories.name, categoryName)).limit(1);

    if (existingCategory.length > 0) {
      categoryId = existingCategory[0].id;
    } else {
      const [newCategory] = await db
        .insert(categories)
        .values({
          name: categoryName,
          description: `Auto-generated category`,
        })
        .$returningId();
      categoryId = newCategory.id;
    }

    const drugData: InferInsertModel<typeof drugs> = {
      name: (data.Product || data.name || 'Unknown Drug').trim(),
      activeIngredient: data.API || data.activeIngredient || null,
      tags: data.Tags ?? data.tags ?? null,
      volume: data.Volume ?? data.volume ?? null,
      retailPrice: parsePrice(data.Retail_Price ?? data.retailPrice) ?? '0',
      costPrice: parsePrice(data.Cost_Price ?? data.costPrice) ?? null,
      stock: parseIntSafe(data.In_Stock ?? data.stock) ?? 0,
      imageUrl: data.image_url ?? data.imageUrl ?? '',
      categoryId,
      expiryDate: parseDateSafe(data.Expiry ?? data.expiryDate) ?? null,
      discountPercent: parseIntSafe(data.discountPercent) ?? 0,
      isFeatured: Boolean(data.isFeatured),
      isPrescriptionRequired: Boolean(data.isPrescriptionRequired),
      description: data.description || null,
      usageWarnings: data.usageWarnings || null,
    };

    const [created] = await db.insert(drugs).values(drugData).$returningId();
    return { id: created.id, ...drugData };
  },

  updateDrug: async (id: number, data: Partial<DrugInput>) => {
    let categoryId: number | undefined;

    const inputCatName = data.Category || data.category;

    if (inputCatName) {
      const categoryName = inputCatName.trim();
      const existingCategory = await db.select().from(categories).where(eq(categories.name, categoryName)).limit(1);

      if (existingCategory.length > 0) {
        categoryId = existingCategory[0].id;
      } else {
        const [newCategory] = await db.insert(categories).values({ name: categoryName }).$returningId();
        categoryId = newCategory.id;
      }
    }

    const updatePayload: any = {
      updatedAt: new Date(),
    };

    if (data.Product !== undefined || data.name !== undefined) {
      updatePayload.name = (data.Product ?? data.name ?? '').trim();
    }
    if (data.API !== undefined || data.activeIngredient !== undefined) {
      updatePayload.activeIngredient = data.API ?? data.activeIngredient ?? null;
    }
    if (data.Tags !== undefined || data.tags !== undefined) {
      updatePayload.tags = data.Tags ?? data.tags ?? null;
    }
    if (data.Volume !== undefined || data.volume !== undefined) {
      updatePayload.volume = data.Volume ?? data.volume ?? null;
    }
    const retailPrice = parsePrice(data.Retail_Price ?? data.retailPrice);
    if (retailPrice !== undefined) updatePayload.retailPrice = retailPrice;

    if (data.Cost_Price !== undefined || data.costPrice !== undefined) {
      updatePayload.costPrice = parsePrice(data.Cost_Price ?? data.costPrice) ?? null;
    }

    const stock = parseIntSafe(data.In_Stock ?? data.stock);
    if (stock !== undefined) updatePayload.stock = stock;

    if (data.image_url !== undefined || data.imageUrl !== undefined) {
      updatePayload.imageUrl = data.image_url ?? data.imageUrl ?? '';
    }
    if (data.Expiry !== undefined || data.expiryDate !== undefined) {
      updatePayload.expiryDate = parseDateSafe(data.Expiry ?? data.expiryDate);
    }
    if (data.discountPercent !== undefined) {
      updatePayload.discountPercent = parseIntSafe(data.discountPercent) ?? 0;
    }
    if (data.isFeatured !== undefined) {
      updatePayload.isFeatured = Boolean(data.isFeatured);
    }
    if (data.isPrescriptionRequired !== undefined) {
      updatePayload.isPrescriptionRequired = Boolean(data.isPrescriptionRequired);
    }
    if (data.description !== undefined) {
      updatePayload.description = data.description || null;
    }
    if (data.usageWarnings !== undefined) {
      updatePayload.usageWarnings = data.usageWarnings || null;
    }
    if (categoryId !== undefined) {
      updatePayload.categoryId = categoryId;
    }

    await db.update(drugs).set(updatePayload).where(eq(drugs.id, id));

    return { id, ...updatePayload };
  },

  updateDrugStock: async (id: number, stock?: number, delta?: number) => {
    const [existing] = await db.select().from(drugs).where(eq(drugs.id, id)).limit(1);
    if (!existing) return null;

    let nextStock = existing.stock;
    if (stock !== undefined && !isNaN(Number(stock))) {
      nextStock = Math.max(0, parseInt(stock.toString(), 10));
    } else if (delta !== undefined && !isNaN(Number(delta))) {
      nextStock = Math.max(0, existing.stock + parseInt(delta.toString(), 10));
    }

    await db.update(drugs).set({ stock: nextStock, updatedAt: new Date() }).where(eq(drugs.id, id));
    return { id, stock: nextStock };
  },

  deleteDrug: async (id: number) => {
    await db.delete(sectionItems).where(eq(sectionItems.drugId, id));
    await db.delete(bundleItems).where(eq(bundleItems.drugId, id));
    await db.delete(drugs).where(eq(drugs.id, id));
    return true;
  },

  deleteCategory: async (id: number) => {
    await db.delete(categories).where(eq(categories.id, id));
    return true;
  },

  // --- BUNDLES (COMBO PACKS) ---
  getAllBundles: async (activeOnly: boolean = false) => {
    const allBundles = activeOnly
      ? await db.select().from(bundles).where(eq(bundles.isActive, true)).orderBy(desc(bundles.createdAt))
      : await db.select().from(bundles).orderBy(desc(bundles.createdAt));

    if (allBundles.length === 0) return [];

    const bundleIds = allBundles.map((b) => b.id);
    const items = await db
      .select({
        id: bundleItems.id,
        bundleId: bundleItems.bundleId,
        drugId: bundleItems.drugId,
        quantity: bundleItems.quantity,
        drugName: drugs.name,
        drugPrice: drugs.retailPrice,
        drugStock: drugs.stock,
        drugImage: drugs.imageUrl,
        drugVolume: drugs.volume,
        isPrescriptionRequired: drugs.isPrescriptionRequired,
      })
      .from(bundleItems)
      .innerJoin(drugs, eq(bundleItems.drugId, drugs.id))
      .where(inArray(bundleItems.bundleId, bundleIds));

    return allBundles.map((bundle) => {
      const components = items.filter((i) => i.bundleId === bundle.id);
      const outOfStockItems = components
        .filter((c) => Number(c.drugStock) < Number(c.quantity))
        .map((c) => c.drugName);
      const hasRxItem = components.some((c) => Boolean(c.isPrescriptionRequired));
      const retailTotal = components.reduce((sum, c) => sum + Number(c.drugPrice) * Number(c.quantity), 0);

      return {
        ...bundle,
        price: Number(bundle.price),
        retailTotal,
        items: components,
        outOfStockItems,
        isAvailable: components.length > 0 && outOfStockItems.length === 0,
        isPrescriptionRequired: hasRxItem,
      };
    });
  },

  getBundleById: async (id: number) => {
    const list = await drugService.getAllBundles(false);
    return list.find((b) => b.id === id) || null;
  },

  createBundle: async (data: BundleInput) => {
    const [created] = await db
      .insert(bundles)
      .values({
        name: data.name.trim(),
        description: data.description || null,
        price: parsePrice(data.price) ?? '0',
        imageUrl: data.imageUrl || null,
        isActive: data.isActive !== undefined ? Boolean(data.isActive) : true,
        isFeatured: Boolean(data.isFeatured),
      })
      .$returningId();

    if (data.items && data.items.length > 0) {
      await db.insert(bundleItems).values(
        data.items.map((item) => ({
          bundleId: created.id,
          drugId: Number(item.drugId),
          quantity: Math.max(1, Number(item.quantity) || 1),
        }))
      );
    }

    return await drugService.getBundleById(created.id);
  },

  updateBundle: async (id: number, data: Partial<BundleInput>) => {
    const updatePayload: any = { updatedAt: new Date() };
    if (data.name !== undefined) updatePayload.name = data.name.trim();
    if (data.description !== undefined) updatePayload.description = data.description || null;
    if (data.price !== undefined) updatePayload.price = parsePrice(data.price) ?? '0';
    if (data.imageUrl !== undefined) updatePayload.imageUrl = data.imageUrl || null;
    if (data.isActive !== undefined) updatePayload.isActive = Boolean(data.isActive);
    if (data.isFeatured !== undefined) updatePayload.isFeatured = Boolean(data.isFeatured);

    await db.update(bundles).set(updatePayload).where(eq(bundles.id, id));

    if (Array.isArray(data.items)) {
      await db.delete(bundleItems).where(eq(bundleItems.bundleId, id));
      if (data.items.length > 0) {
        await db.insert(bundleItems).values(
          data.items.map((item) => ({
            bundleId: id,
            drugId: Number(item.drugId),
            quantity: Math.max(1, Number(item.quantity) || 1),
          }))
        );
      }
    }

    return await drugService.getBundleById(id);
  },

  deleteBundle: async (id: number) => {
    await db.delete(bundleItems).where(eq(bundleItems.bundleId, id));
    await db.delete(bundles).where(eq(bundles.id, id));
    return true;
  },
};
