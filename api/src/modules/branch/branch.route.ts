import express from 'express';
import { branchController } from './branch.controller.js';

const router = express.Router();

router.get('/', branchController.getAllBranches);
router.get('/:branchCode', branchController.getBranchByCode);

// POST / is intentionally not registered yet. Branch creation must be
// admin-only, and authentication/RBAC is part of Phase 1.

export const BranchRoutes = router;
