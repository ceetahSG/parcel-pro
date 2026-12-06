import { Router } from 'express';
import { BranchRoutes } from '../modules/branch/branch.route.js';

const router = Router();

router.use('/public/branches', BranchRoutes);

export default router;
