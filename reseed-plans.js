const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function run() {
  try {
    await prisma.subscriptionPlan.deleteMany({});
    console.log('Successfully deleted all subscription plans.');
  } catch (err) {
    console.error('Error deleting plans:', err);
  } finally {
    await prisma.$disconnect();
  }
}

run();
