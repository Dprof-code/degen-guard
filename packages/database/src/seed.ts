import { createPrismaClient } from './client.js';
import { DEFAULT_SETTINGS, seedSettings } from './settings.js';

const url = process.env['DATABASE_URL'];
if (!url) throw new Error('DATABASE_URL is not set');

const prisma = createPrismaClient(url);
try {
  const inserted = await seedSettings(prisma);
  console.log(
    `system_settings: ${String(inserted)} inserted, ${String(DEFAULT_SETTINGS.length)} defined`,
  );
} finally {
  await prisma.$disconnect();
}
