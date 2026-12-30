export type UserRole = 'admin' | 'pharmacist' | 'cashier' | 'warehouse' | 'customer';

export interface AuthenticatedUser {
  userId: number;
  username: string;
  email: string | null;
  fullName: string;
  role: UserRole;
  customerId: number | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
