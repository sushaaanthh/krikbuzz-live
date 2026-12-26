import { MatchStatus } from '@prisma/client';
import { disconnectDatabase, prisma } from '../apps/api/src/db/prisma';

async function main(): Promise<void> {
  const demoMatch = await prisma.match.upsert({
    where: { id: 'demo' },
    update: {},
    create: {
      id: 'demo',
      name: 'India vs Australia — Demo T20',
      status: MatchStatus.live,
      currentInnings: 1,
    },
  });

  console.log(`[seed] Ensured demo match exists: ${demoMatch.id} (${demoMatch.name})`);
}

main()
  .catch((error) => {
    console.error('[seed] Failed to seed database:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDatabase();
  });
