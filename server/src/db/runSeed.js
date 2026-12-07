const { seedDatabase } = require('./seed');
const { closePgPool } = require('./pgClient');

seedDatabase()
  .then(async (result) => {
    console.log(result);
    await closePgPool();
  })
  .catch(async (err) => {
    console.error(err);
    await closePgPool();
    process.exit(1);
  });
