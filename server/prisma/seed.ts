import { randomBytes } from 'crypto';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { passwordSchema } from '../src/utils/validation';

const prisma = new PrismaClient();

const isProduction = process.env.NODE_ENV === 'production';

async function ensureUser(input: {
  email: string;
  fullName: string;
  role: 'ADMIN' | 'MANAGER' | 'AGENT';
  envPassword?: string;
}) {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true, email: true },
  });
  if (existing) {
    console.log(`↷ Existing user left unchanged: ${existing.email}`);
    return;
  }

  let password = input.envPassword;
  let generated = false;
  if (!password) {
    if (isProduction) {
      throw new Error(
        `Set SEED_ADMIN_PASSWORD (and SEED_ADMIN_EMAIL) before seeding in production.`,
      );
    }
    password = randomBytes(15).toString('base64url');
    generated = true;
  }

  await prisma.user.create({
    data: {
      email: input.email,
      passwordHash: await bcrypt.hash(password, 12),
      fullName: input.fullName,
      role: input.role,
    },
  });

  if (generated) {
    // One-time bootstrap output; not written to application logs.
    console.log(
      `\n⚠️  Created ${input.email} with a generated password (shown once):\n` +
        `    ${password}\n` +
        `    Change it immediately after first login.\n`,
    );
  } else {
    console.log(`✓ Created ${input.email}`);
  }
}

async function main() {
  console.log('🌱 Seeding base data...');

  const configuredAdminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  if (isProduction) {
    if (!configuredAdminEmail) {
      throw new Error('Set SEED_ADMIN_EMAIL before seeding in production.');
    }
    if (!z.string().email().safeParse(configuredAdminEmail).success) {
      throw new Error('SEED_ADMIN_EMAIL must be a valid email address.');
    }
    const passwordResult = passwordSchema.safeParse(process.env.SEED_ADMIN_PASSWORD);
    if (!passwordResult.success) {
      throw new Error(
        'SEED_ADMIN_PASSWORD must be at least 10 characters and contain a letter and a digit.',
      );
    }
  }

  const adminEmail =
    configuredAdminEmail ||
    'admin@academy.local';
  await ensureUser({
    email: adminEmail,
    fullName: 'مدير النظام',
    role: 'ADMIN',
    envPassword: process.env.SEED_ADMIN_PASSWORD,
  });


  console.log('✓ no sample courses created; add real courses from the admin dashboard');

  console.log('🎉 Seed complete');
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
