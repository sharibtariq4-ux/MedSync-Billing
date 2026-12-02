/** Used by `npm run dev`: checks with a real query that the database can answer. */
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient({ log: [] });
prisma
  .$queryRaw`SELECT 1`
  .then(() => process.exit(0))
  .catch(() => process.exit(1));
