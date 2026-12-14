const { seedDatabase } = await import("../server/seed.js");
seedDatabase({ force: true });
console.log("Database reset. Demo records reloaded.");
process.exit(0);
