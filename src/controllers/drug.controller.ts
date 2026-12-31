import { Request, Response } from 'express';
import { drugService } from '../services/drugService';
import { db } from '../config/database';
import { drugs, categories, homepageSections, sectionItems } from '../../db/schema';
import { eq, desc, gt, asc, notInArray, and, sql } from 'drizzle-orm';
import cloudinary from '../config/cloudinary';
import sharp from 'sharp';
import fs from 'fs';

// 1. GET HOMEPAGE CONFIG (CUSTOMER FACING)
export const getHomepageData = async (req: Request, res: Response) => {
  try {
    // A. Fetch Featured Categories + All Categories
    const [featuredCategories, allCategories] = await Promise.all([
      db.select().from(categories).where(eq(categories.isFeatured, true)).limit(8),
      drugService.getAllCategories(),
    ]);

    // B. Fetch Sections
    const sectionsConfig = await db
      .select()
      .from(homepageSections)
      .orderBy(asc(homepageSections.displayOrder));

    // C. Build Section Data (Merge Pinned + Defaults)
    const dynamicSections = await Promise.all(
      sectionsConfig.map(async (sec) => {
        const pinnedResults = await db
          .select({ drug: drugs })
          .from(sectionItems)
          .innerJoin(drugs, eq(sectionItems.drugId, drugs.id))
          .where(eq(sectionItems.sectionId, sec.id))
          .orderBy(asc(sectionItems.displayOrder));

        const pinnedDrugs = pinnedResults.map((r) => r.drug);
        const pinnedIds = pinnedDrugs.map((d) => d.id);

        let finalItems = [...pinnedDrugs];

        if (sec.categoryId) {
          const slotsRemaining = 12 - finalItems.length;

          if (slotsRemaining > 0) {
            const queryConditions = [eq(drugs.categoryId, sec.categoryId)];
            if (pinnedIds.length > 0) {
              queryConditions.push(notInArray(drugs.id, pinnedIds));
            }

            const fillers = await db
              .select()
              .from(drugs)
              .where(and(...queryConditions))
              .orderBy(desc(drugs.createdAt))
              .limit(slotsRemaining);

            finalItems = [...finalItems, ...fillers];
          }
        }

        return {
          id: sec.id,
          title: sec.title,
          items: finalItems,
        };
      })
    );

    // D. Fetch Featured Drugs ("Featured this week")
    const featuredDrugsRes = await drugService.getAllDrugs({
      page: 1,
      limit: 8,
      featured: 'true',
      sortBy: 'created_at',
      sortOrder: 'desc',
    });

    // E. Fetch Active Bundles
    let activeBundles: any[] = [];
    try {
      activeBundles = await drugService.getAllBundles(true);
    } catch (e) {
      activeBundles = [];
    }

    // F. Fetch Discounts
    const discountedProducts = await db
      .select()
      .from(drugs)
      .where(gt(drugs.discountPercent, 0))
      .limit(8);

    // G. Total drug count
    const [countRes] = await db.select({ count: sql<number>`count(*)` }).from(drugs);

    res.status(200).json({
      success: true,
      data: {
        categories: featuredCategories,
        allCategories,
        sections: dynamicSections,
        featuredDrugs: featuredDrugsRes.items,
        totalFeaturedCount: featuredDrugsRes.totalItems,
        bundles: activeBundles,
        discounts: discountedProducts,
        totalDrugsCount: Number(countRes?.count || 0),
      },
    });
  } catch (error) {
    console.error('Home Data Error:', error);
    res.status(500).json({ success: false, message: 'Failed to load homepage' });
  }
};

// 2. DRUG STATS (ADMIN / STAFF)
export const getDrugStats = async (req: Request, res: Response) => {
  try {
    const stats = await drugService.getDrugStats();
    res.status(200).json({ success: true, data: stats });
  } catch (error) {
    console.error('Drug Stats Error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch drug stats' });
  }
};

// 3. UPLOAD DRUG / BUNDLE IMAGE TO CLOUDINARY
export const uploadDrugImage = async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Image file is required' });
    }

    const compressedPath = `${req.file.path}-opt.jpg`;
    await sharp(req.file.path)
      .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85, mozjpeg: true })
      .toFile(compressedPath);

    const result = await cloudinary.uploader.upload(compressedPath, {
      folder: 'quick_medics_drugs',
    });

    if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    if (fs.existsSync(compressedPath)) fs.unlinkSync(compressedPath);

    res.status(201).json({
      success: true,
      data: {
        imageUrl: result.secure_url,
        publicId: result.public_id,
      },
    });
  } catch (error: any) {
    console.error('Drug Image Upload Error:', error);
    if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ success: false, message: error.message || 'Image upload failed' });
  }
};

// 4. SECTION MANAGEMENT (ADMIN)
export const getSections = async (req: Request, res: Response) => {
  try {
    const sections = await db.select().from(homepageSections).orderBy(asc(homepageSections.displayOrder));
    res.status(200).json({ success: true, data: sections });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error' });
  }
};

export const createSection = async (req: Request, res: Response) => {
  try {
    const { title, categoryId } = req.body;
    await db.insert(homepageSections).values({
      title,
      categoryId: categoryId || null,
    });
    res.status(201).json({ success: true, message: 'Section created' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error' });
  }
};

export const deleteSection = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    await db.delete(sectionItems).where(eq(sectionItems.sectionId, id));
    await db.delete(homepageSections).where(eq(homepageSections.id, id));
    res.status(200).json({ success: true, message: 'Section deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error' });
  }
};

export const getSectionPinnedItems = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    const results = await db
      .select({ drug: drugs })
      .from(sectionItems)
      .innerJoin(drugs, eq(sectionItems.drugId, drugs.id))
      .where(eq(sectionItems.sectionId, id))
      .orderBy(asc(sectionItems.displayOrder));

    res.status(200).json({ success: true, data: results.map((r) => r.drug) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error' });
  }
};

export const updateSectionPinnedItems = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    const { drugIds } = req.body;

    await db.delete(sectionItems).where(eq(sectionItems.sectionId, id));

    if (drugIds && drugIds.length > 0) {
      const values = drugIds.map((drugId: number, index: number) => ({
        sectionId: id,
        drugId,
        displayOrder: index,
      }));
      await db.insert(sectionItems).values(values);
    }

    res.status(200).json({ success: true, message: 'Section items updated' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Error' });
  }
};

// 5. CATEGORY CONTROLLERS
export const createCategory = async (req: Request, res: Response) => {
  try {
    const { name, description, imageUrl, isFeatured } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Category name is required' });
    }
    const created = await drugService.createCategory({ name, description, imageUrl, isFeatured });
    res.status(201).json({ success: true, data: created, message: 'Category created' });
  } catch (error: any) {
    if (error.message === 'Category already exists') {
      return res.status(400).json({ success: false, message: error.message });
    }
    res.status(500).json({ success: false, message: 'Error creating category' });
  }
};

export const updateCategory = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    const { name, description, imageUrl, isFeatured } = req.body;
    const payload: any = {};
    if (name !== undefined) payload.name = name;
    if (description !== undefined) payload.description = description;
    if (imageUrl !== undefined) payload.imageUrl = imageUrl;
    if (isFeatured !== undefined) payload.isFeatured = Boolean(isFeatured);

    await db.update(categories).set(payload).where(eq(categories.id, id));
    res.status(200).json({ success: true, message: 'Category updated' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error' });
  }
};

export const deleteCategory = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    await drugService.deleteCategory(id);
    res.status(200).json({ success: true, message: 'Category deleted successfully' });
  } catch (error) {
    console.error('Delete Category Error:', error);
    if ((error as any).code === 'ER_ROW_IS_REFERENCED_2') {
      return res
        .status(400)
        .json({ success: false, message: 'Cannot delete: There are drugs currently assigned to this category.' });
    }
    res.status(500).json({ success: false, message: 'Error deleting category' });
  }
};

export const getCategories = async (req: Request, res: Response) => {
  try {
    const result = await drugService.getAllCategories();
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error' });
  }
};

// 6. DRUG CRUD CONTROLLERS
export const getDrugs = async (req: Request, res: Response) => {
  try {
    const result = await drugService.getAllDrugs({
      page: parseInt(req.query.page as string) || 1,
      limit: parseInt(req.query.limit as string) || 50,
      searchQuery: (req.query.search as string) || (req.query.q as string) || '',
      category: (req.query.category as string) || '',
      stockStatus: (req.query.stockStatus as string) || '',
      rx: (req.query.rx as string) || '',
      featured: (req.query.featured as string) || '',
      sortBy: (req.query.sortBy as string) || 'created_at',
      sortOrder: (req.query.sortOrder as string) || 'desc',
    });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error('Get Drugs Error:', error);
    res.status(500).json({ success: false, message: 'Error fetching drugs' });
  }
};

export const getDrug = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid drug ID' });
    const result = await drugService.getDrugById(id);
    if (!result) return res.status(404).json({ success: false, message: 'Drug not found' });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error' });
  }
};

export const createDrug = async (req: Request, res: Response) => {
  try {
    const result = await drugService.createOrUpdateDrug(req.body);
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    console.error('Create Drug Error:', error);
    res.status(500).json({ success: false, message: 'Error creating drug' });
  }
};

export const updateDrug = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    const result = await drugService.updateDrug(id, req.body);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error('Update Drug Error:', error);
    res.status(500).json({ success: false, message: 'Error updating drug' });
  }
};

export const patchDrugStock = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    const { stock, delta } = req.body;
    const result = await drugService.updateDrugStock(id, stock, delta);
    if (!result) return res.status(404).json({ success: false, message: 'Drug not found' });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error('Patch Stock Error:', error);
    res.status(500).json({ success: false, message: 'Error updating stock' });
  }
};

export const deleteDrug = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    await drugService.deleteDrug(id);
    res.status(200).json({ success: true, message: 'Drug deleted successfully' });
  } catch (error) {
    console.error('Delete Drug Error:', error);
    if ((error as any).code === 'ER_ROW_IS_REFERENCED_2') {
      return res
        .status(400)
        .json({ success: false, message: 'Cannot delete: This drug is part of existing customer orders.' });
    }
    res.status(500).json({ success: false, message: 'Error deleting drug' });
  }
};

// 7. BUNDLES CONTROLLERS
export const getBundles = async (req: Request, res: Response) => {
  try {
    const activeOnly = req.query.activeOnly === 'true';
    const data = await drugService.getAllBundles(activeOnly);
    res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Get Bundles Error:', error);
    res.status(500).json({ success: false, message: 'Error fetching bundles' });
  }
};

export const getBundle = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    const data = await drugService.getBundleById(id);
    if (!data) return res.status(404).json({ success: false, message: 'Bundle not found' });
    res.status(200).json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error fetching bundle' });
  }
};

export const createBundle = async (req: Request, res: Response) => {
  try {
    if (!req.body.name || req.body.price === undefined) {
      return res.status(400).json({ success: false, message: 'Bundle name and price are required' });
    }
    const data = await drugService.createBundle(req.body);
    res.status(201).json({ success: true, data });
  } catch (error) {
    console.error('Create Bundle Error:', error);
    res.status(500).json({ success: false, message: 'Error creating bundle' });
  }
};

export const updateBundle = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    const data = await drugService.updateBundle(id, req.body);
    res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Update Bundle Error:', error);
    res.status(500).json({ success: false, message: 'Error updating bundle' });
  }
};

export const deleteBundle = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id as string);
    await drugService.deleteBundle(id);
    res.status(200).json({ success: true, message: 'Bundle deleted successfully' });
  } catch (error) {
    console.error('Delete Bundle Error:', error);
    res.status(500).json({ success: false, message: 'Error deleting bundle' });
  }
};
