const {
  createHash,
} = require('node:crypto');

const CertificateDocument = require(
  '../models/CertificateDocument'
);

const {
  buildCertificatePdf,
} = require('./certificatePdfService');

const hashPdf = (buffer) =>
  createHash('sha256')
    .update(buffer)
    .digest('hex');

// El llamador debe bloquear el certificado
// o su usuario dentro de la transacción.
async function ensureCertificateDocument(
  certificate,
  transaction
) {
  let document =
    await CertificateDocument.findOne({
      where: {
        certificateId: certificate.id,
      },
      transaction,
    });

  if (document) {
    return document;
  }

  const pdf = await buildCertificatePdf(
    certificate
  );

  document =
    await CertificateDocument.create(
      {
        certificateId: certificate.id,
        unsignedPdf: pdf,
        unsignedSha256: hashPdf(pdf),
      },
      { transaction }
    );

  return document;
}

const documentStatus = (document) =>
  document?.publishedAt &&
  document?.signedSha256 &&
  document?.manuallyChecked === true
    ? 'PUBLISHED'
    : 'PENDING_SIGNATURE';

module.exports = {
  ensureCertificateDocument,
  hashPdf,
  documentStatus,
};