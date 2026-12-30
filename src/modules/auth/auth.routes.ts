import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { validate } from '../../middleware/validate';
import { loginHandler, meHandler, registerHandler } from './auth.controller';
import { loginSchema, registerSchema } from './auth.schema';

const router = Router();

router.post('/login', validate({ body: loginSchema }), loginHandler);
router.post('/register', validate({ body: registerSchema }), registerHandler);
router.get('/me', authenticate, meHandler);

export default router;
