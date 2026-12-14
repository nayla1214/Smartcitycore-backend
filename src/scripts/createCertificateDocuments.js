require('dotenv').config();

const {
  sequelize,
} = require('../models');

const CertificateDocument = require(
  '../models/CertificateDocument'
);

(async () => {
  try {
    await sequelize.authenticate();

    // Solo crea esta tabla si todavía no existe.
    // No elimina ni vacía las tablas anteriores.
    await CertificateDocument.sync();

    console.log(
      'Tabla certificate_documents disponible.'
    );
  } catch (error) {
    console.error(
      'No se pudo preparar la tabla:',
      error
    );

    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
})();