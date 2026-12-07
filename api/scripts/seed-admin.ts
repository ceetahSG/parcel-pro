/**
 * One-time CLI script to provision the initial ADMIN account securely.
 *
 * Reads credentials exclusively from environment variables — never hardcodes
 * passwords or exposes a public HTTP endpoint.
 *
 * Usage:
 *   INITIAL_ADMIN_NAME="Admin User" \
 *   INITIAL_ADMIN_EMAIL="admin@parcelpro.local" \
 *   INITIAL_ADMIN_PASSWORD="StrongPassword123!" \
 *   npm run seed:admin
 */
import mongoose from 'mongoose';
import { z } from 'zod';
import connectDB from '../src/config/db.js';
import { USER_ROLES } from '../src/constants/index.js';
import { getUsersCollection, initializeAuth } from '../src/modules/auth/auth.config.js';
import { authService } from '../src/modules/auth/auth.service.js';
import { optionalBdPhoneSchema, optionalEmployeeIdSchema } from '../src/utils/validation.js';

const seedInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(128),
  phone: optionalBdPhoneSchema,
  employeeId: optionalEmployeeIdSchema,
});

const run = async (): Promise<number> => {
  const parsed = seedInputSchema.safeParse({
    name: process.env.INITIAL_ADMIN_NAME,
    email: process.env.INITIAL_ADMIN_EMAIL,
    password: process.env.INITIAL_ADMIN_PASSWORD,
    phone: process.env.INITIAL_ADMIN_PHONE,
    employeeId: process.env.INITIAL_ADMIN_EMPLOYEE_ID,
  });

  if (!parsed.success) {
    console.error(
      'Missing or invalid INITIAL_ADMIN_* environment variables:\n' +
        parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n'),
    );
    return 1;
  }

  const input = parsed.data;

  await connectDB();
  await initializeAuth();

  try {
    const existing = await getUsersCollection().findOne({ email: input.email });

    if (existing) {
      if (existing.role === USER_ROLES.ADMIN) {
        console.log(`Admin account already exists for ${input.email} (id=${String(existing._id)}).`);
        return 0;
      }

      console.error(
        `Refusing to provision admin: email ${input.email} already belongs to a ${String(existing.role)} account.`,
      );
      return 1;
    }

    const admin = await authService.provisionUser({
      name: input.name,
      email: input.email,
      password: input.password,
      role: USER_ROLES.ADMIN,
      phone: input.phone ?? null,
      employeeId: input.employeeId ?? null,
      branchId: null,
      emailVerified: true,
    });

    console.log(`Initial Admin provisioned successfully: ${admin.email} (id=${admin.id})`);
    return 0;
  } finally {
    await mongoose.disconnect();
  }
};

void run()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error('Admin seed failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
