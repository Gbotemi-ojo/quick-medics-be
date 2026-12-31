import { Router } from 'express';
import multer from 'multer';
import os from 'os';
import {
  getDrugs,
  getDrug,
  createDrug,
  updateDrug,
  patchDrugStock,
  deleteDrug,
  getDrugStats,
  uploadDrugImage,
  getCategories,
  createCategory,
  getHomepageData,
  updateCategory,
  deleteCategory,
  getSections,
  createSection,
  deleteSection,
  getSectionPinnedItems,
  updateSectionPinnedItems,
  getBundles,
  getBundle,
  createBundle,
  updateBundle,
  deleteBundle,
} from '../controllers/drug.controller';
import { authenticate } from '../middleware/auth';

const router = Router();
const upload = multer({ dest: os.tmpdir() });

// Config & Stats Routes
router.get('/home-config', getHomepageData);
router.get('/stats', authenticate, getDrugStats);
router.post('/upload-image', authenticate, upload.single('image'), uploadDrugImage);

// Bundles Management
router.get('/bundles', getBundles);
router.get('/bundles/:id', getBundle);
router.post('/bundles', authenticate, createBundle);
router.put('/bundles/:id', authenticate, updateBundle);
router.delete('/bundles/:id', authenticate, deleteBundle);

// Section Management
router.get('/sections', getSections);
router.post('/sections', authenticate, createSection);
router.delete('/sections/:id', authenticate, deleteSection);

// Pinned Items Management
router.get('/sections/:id/items', getSectionPinnedItems);
router.put('/sections/:id/items', authenticate, updateSectionPinnedItems);

// Category Management
router.get('/categories', getCategories);
router.post('/categories', authenticate, createCategory);
router.put('/categories/:id', authenticate, updateCategory);
router.delete('/categories/:id', authenticate, deleteCategory);

// Drug CRUD
router.get('/', getDrugs);
router.get('/:id', getDrug);
router.post('/', authenticate, createDrug);
router.put('/:id', authenticate, updateDrug);
router.patch('/:id/stock', authenticate, patchDrugStock);
router.delete('/:id', authenticate, deleteDrug);

export default router;
