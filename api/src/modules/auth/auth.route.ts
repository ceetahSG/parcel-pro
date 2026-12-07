import express from 'express';
import { requireAuthenticated } from '../../middlewares/auth.js';
import { authController } from './auth.controller.js';

const router = express.Router();

router.get('/config', authController.getAuthConfig);
router.get('/session', ...requireAuthenticated, authController.getCurrentSession);

export const AuthRoutes = router;
