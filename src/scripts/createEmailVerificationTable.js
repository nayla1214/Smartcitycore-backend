const path = require('node:path');

require('dotenv').config({
  path: path.resolve(__dirname, '../../.env'),
});

const sequelize = require('../config/database');
const PendingRegistration = require(
  '../models/PendingRegistration'
);

const main = async () => {
  try {
    await sequelize.authenticate();

    await PendingRegistration.sync();

    console.log(
      'Tabla pending_registrations preparada correctamente.'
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