const path = require('node:path');

require('dotenv').config({
  path: path.resolve(__dirname, '../../.env'),
});

const sequelize = require('../config/database');
const GoogleIdentity = require('../models/GoogleIdentity');

const main = async () => {
  try {
    await sequelize.authenticate();

    await GoogleIdentity.sync();

    console.log(
      'Tabla google_identities preparada correctamente.'
    );
  } catch (error) {
    console.error(
      'No se pudo preparar la tabla:',
      error.message
    );

    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
};

main();