import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import {
  createUserHandler,
  getUserHandler,
  listUsersHandler,
  updateUserHandler,
} from './users.controller';
import { createUserSchema, updateUserSchema, userIdParamSchema } from './users.schema';

const router = Router();

router.use(authenticate, authorize('admin'));

router.get('/', listUsersHandler);
router.get('/:id', validate({ params: userIdParamSchema }), getUserHandler);
router.post('/', validate({ body: createUserSchema }), createUserHandler);
router.put(
  '/:id',
  validate({ params: userIdParamSchema, body: updateUserSchema }),
  updateUserHandler
);

export default router;
