const { Op } = require('sequelize');

const {
  sequelize,
  Certificate,
  User,
} = require('../models');

const CertificateDocument = require(
  '../models/CertificateDocument'
);

const {
  issueCourseCertificate,
} = require('../services/certificateService');

const {
  ensureCertificateDocument,
  hashPdf,
  documentStatus,
} = require(
  '../services/certificateDocumentService'
);

const fail = (status, message) => {
  const error = new Error(message);
  error.status = status;
  throw error;
};

const validId = (value) => {
  const id = Number(value);

  if (
    !Number.isSafeInteger(id) ||
    id < 1
  ) {
    fail(
      400,
      'Identificador de certificado inválido.'
    );
  }

  return id;
};

const respondError = (res, error) => {
  if (!error.status) {
    console.error(
      'Error en certificados:',
      error
    );
  }

  if (res.headersSent) {
    return res.end();
  }

  return res
    .status(error.status || 500)
    .json({
      message: error.status
        ? error.message
        : 'No se pudo procesar el certificado.',
    });
};

const serialize = (
  certificate,
  document
) => {
  const snapshot =
    certificate.issued_snapshot;

  return {
    id: certificate.id,
    courseId: certificate.courseId,
    unique_code:
      certificate.unique_code,
    issue_date:
      certificate.issue_date,

    participantName:
      snapshot.participantName,
    courseName:
      snapshot.courseName,
    finalScore:
      snapshot.finalScore,
    scoreScale:
      snapshot.scoreScale,

    signatureStatus:
      documentStatus(document),

    publishedAt:
      document?.publishedAt || null,

    // Registra revisión humana.
    // No significa validación criptográfica automática.
    signatureReview:
      document?.manuallyChecked === true
        ? 'ADMIN_MANUAL_REVIEW'
        : null,
  };
};

// GET /api/certificates
const getMyCertificates = async (
  req,
  res
) => {
  try {
    // También prepara certificados anteriores
    // o reintenta una generación pendiente.
    if (req.user.role === 'USER') {
      try {
        await issueCourseCertificate(
          req.user.id,
          1
        );
      } catch (error) {
        if (
          ![403, 404, 409].includes(
            error.status
          )
        ) {
          throw error;
        }
      }
    }

    const certificates =
      await Certificate.findAll({
        where: {
          userId: req.user.id,
          issued_snapshot: {
            [Op.ne]: null,
          },
        },
        order: [
          ['issue_date', 'DESC'],
        ],
      });

    const rows = certificates.filter(
      (item) =>
        item.issued_snapshot?.version === 1
    );

    const documents = rows.length
      ? await CertificateDocument.findAll({
          where: {
            certificateId: {
              [Op.in]: rows.map(
                (item) => item.id
              ),
            },
          },
        })
      : [];

    return res.json(
      rows.map((certificate) =>
        serialize(
          certificate,
          documents.find(
            (item) =>
              Number(item.certificateId) ===
              Number(certificate.id)
          )
        )
      )
    );
  } catch (error) {
    return respondError(res, error);
  }
};

// POST /api/certificates/course/:courseId/issue
const issueCertificate = async (
  req,
  res
) => {
  try {
    const courseId = validId(
      req.params.courseId
    );

    const certificate =
      await issueCourseCertificate(
        req.user.id,
        courseId
      );

    const document =
      await CertificateDocument.findOne({
        where: {
          certificateId: certificate.id,
        },
      });

    return res.json(
      serialize(certificate, document)
    );
  } catch (error) {
    return respondError(res, error);
  }
};

// GET /api/certificates/:code
const getCertificateByCode = async (
  req,
  res
) => {
  try {
    const code = String(
      req.params.code || ''
    );

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        code
      )
    ) {
      fail(
        400,
        'Código de certificado inválido.'
      );
    }

    const certificate =
      await Certificate.findOne({
        where: {
          unique_code: code,
        },
      });

    if (
      certificate?.issued_snapshot?.version !==
      1
    ) {
      fail(
        404,
        'Certificado emitido no encontrado.'
      );
    }

    const document =
      await CertificateDocument.findOne({
        where: {
          certificateId: certificate.id,
        },
      });

    return res.json(
      serialize(certificate, document)
    );
  } catch (error) {
    return respondError(res, error);
  }
};

// Exclusivo del administrador tutor.
const getPendingCertificates = async (
  req,
  res
) => {
  try {
    if (req.user.role !== 'ADMIN') {
      fail(
        403,
        'Solo el administrador puede gestionar la firma.'
      );
    }

    const requested = Number(
      req.query.offset || 0
    );

    const offset =
      Number.isSafeInteger(requested) &&
      requested >= 0
        ? requested
        : 0;

    const limit = 20;

    const { rows, count } =
      await Certificate.findAndCountAll({
        where: {
          issued_snapshot: {
            [Op.ne]: null,
          },
        },
        order: [
          ['issue_date', 'DESC'],
          ['id', 'DESC'],
        ],
        limit,
        offset,
      });

    const output = [];

    for (const certificate of rows) {
      if (
        certificate.issued_snapshot?.version !==
        1
      ) {
        continue;
      }

      const document =
        await sequelize.transaction(
          async (transaction) => {
            const locked =
              await Certificate.findByPk(
                certificate.id,
                {
                  transaction,
                  lock:
                    transaction.LOCK.UPDATE,
                }
              );

            if (!locked) {
              return null;
            }

            return ensureCertificateDocument(
              locked,
              transaction
            );
          }
        );

      if (document) {
        output.push(
          serialize(
            certificate,
            document
          )
        );
      }
    }

    return res.json({
      certificates: output,
      total: count,
      offset,
      hasMore:
        offset + limit < count,
    });
  } catch (error) {
    return respondError(res, error);
  }
};

const sendPdf = (
  res,
  buffer,
  filename
) => {
  res.set({
    'Content-Type':
      'application/pdf',

    'Content-Disposition':
      `attachment; filename="${filename}"`,

    'Content-Length':
      String(buffer.length),

    'Cache-Control':
      'private, no-store',

    'X-Content-Type-Options':
      'nosniff',
  });

  return res.send(buffer);
};

const downloadUnsignedCertificate = async (
  req,
  res
) => {
  try {
    if (req.user.role !== 'ADMIN') {
      fail(
        403,
        'Solo el administrador tutor puede descargar el PDF para firmar.'
      );
    }

    const id = validId(
      req.params.id
    );

    const pdf =
      await sequelize.transaction(
        async (transaction) => {
          const certificate =
            await Certificate.findByPk(
              id,
              {
                transaction,
                lock:
                  transaction.LOCK.UPDATE,
              }
            );

          if (
            certificate?.issued_snapshot?.version !==
            1
          ) {
            fail(
              404,
              'Certificado no encontrado.'
            );
          }

          await ensureCertificateDocument(
            certificate,
            transaction
          );

          const document =
            await CertificateDocument
              .unscoped()
              .findOne({
                where: {
                  certificateId: id,
                },
                attributes: [
                  'unsignedPdf',
                ],
                transaction,
              });

          return Buffer.from(
            document.unsignedPdf
          );
        }
      );

    return sendPdf(
      res,
      pdf,
      `certificado-${id}-para-firmar.pdf`
    );
  } catch (error) {
    return respondError(res, error);
  }
};

const downloadSignedCertificate = async (
  req,
  res
) => {
  try {
    const id = validId(
      req.params.id
    );

    const certificate =
      await Certificate.findByPk(id);

    if (
      certificate?.issued_snapshot?.version !==
      1
    ) {
      fail(
        404,
        'Certificado no encontrado.'
      );
    }

    if (
      req.user.role !== 'ADMIN' &&
      Number(certificate.userId) !==
        Number(req.user.id)
    ) {
      fail(
        403,
        'No tienes permiso para descargar este certificado.'
      );
    }

    const document =
      await CertificateDocument
        .unscoped()
        .findOne({
          where: {
            certificateId: id,
          },
        });

    if (
      documentStatus(document) !==
        'PUBLISHED' ||
      !document.signedPdf
    ) {
      fail(
        409,
        'El certificado está pendiente de firma.'
      );
    }

    const pdf = Buffer.from(
      document.signedPdf
    );

    if (
      hashPdf(pdf) !==
      document.signedSha256
    ) {
      fail(
        500,
        'No se pudo comprobar la integridad del archivo almacenado.'
      );
    }

    return sendPdf(
      res,
      pdf,
      `certificado-${certificate.unique_code}-firmado.pdf`
    );
  } catch (error) {
    return respondError(res, error);
  }
};

const uploadSignedCertificate = async (
  req,
  res
) => {
  try {
    if (req.user.role !== 'ADMIN') {
      fail(
        403,
        'Solo el administrador puede publicar certificados firmados.'
      );
    }

    const id = validId(
      req.params.id
    );

    const buffer = req.body;

    if (
      !Buffer.isBuffer(buffer) ||
      buffer.length < 100 ||
      buffer.length >
        8 * 1024 * 1024
    ) {
      fail(
        400,
        'Adjunta un PDF válido de hasta 8 MB.'
      );
    }

    // Reconoce el formato PDF.
    // No verifica la firma electrónica.
    if (
      buffer
        .subarray(0, 5)
        .toString('ascii') !== '%PDF-' ||
      !buffer
        .subarray(-4096)
        .includes(
          Buffer.from('%%EOF')
        )
    ) {
      fail(
        400,
        'El archivo no tiene una estructura PDF reconocible.'
      );
    }

    if (
      req.query.checked !== 'true'
    ) {
      fail(
        400,
        'Confirma la revisión del documento y de su firma en FirmaEC.'
      );
    }

    const result =
      await sequelize.transaction(
        async (transaction) => {
          const actor =
            await User.findByPk(
              req.user.id,
              {
                transaction,
                lock:
                  transaction.LOCK.UPDATE,
              }
            );

          if (
            !actor?.status ||
            actor.role !== 'ADMIN'
          ) {
            fail(
              403,
              'La publicación requiere una cuenta ADMIN activa.'
            );
          }

          const certificate =
            await Certificate.findByPk(
              id,
              {
                transaction,
                lock:
                  transaction.LOCK.UPDATE,
              }
            );

          if (
            certificate?.issued_snapshot?.version !==
            1
          ) {
            fail(
              404,
              'Certificado no encontrado.'
            );
          }

          if (
            String(
              req.query.code || ''
            ) !==
            String(
              certificate.unique_code
            )
          ) {
            fail(
              400,
              'El código de confirmación no coincide.'
            );
          }

          await ensureCertificateDocument(
            certificate,
            transaction
          );

          const document =
            await CertificateDocument.findOne({
              where: {
                certificateId: id,
              },
              transaction,
              lock:
                transaction.LOCK.UPDATE,
            });

          const sha256 =
            hashPdf(buffer);

          if (
            sha256 ===
            document.unsignedSha256
          ) {
            fail(
              400,
              'Seleccionaste el PDF original sin cambios. Adjunta el archivo firmado.'
            );
          }

          // Repetir la misma carga es seguro.
          // No permite reemplazar un PDF publicado.
          if (
            documentStatus(document) ===
            'PUBLISHED'
          ) {
            if (
              sha256 !==
              document.signedSha256
            ) {
              fail(
                409,
                'Este certificado ya tiene un PDF publicado. No se puede reemplazar desde esta pantalla.'
              );
            }

            return serialize(
              certificate,
              document
            );
          }

          await document.update(
            {
              signedPdf: buffer,
              signedSha256: sha256,
              publishedAt: new Date(),
              publishedBy: actor.id,
              publishedByName:
                actor.name,
              manuallyChecked: true,
            },
            { transaction }
          );

          return serialize(
            certificate,
            document
          );
        }
      );

    return res.json({
      message:
        'PDF firmado publicado para el participante.',
      certificate: result,
    });
  } catch (error) {
    return respondError(res, error);
  }
};

module.exports = {
  getMyCertificates,
  issueCertificate,
  getCertificateByCode,
  getPendingCertificates,
  downloadUnsignedCertificate,
  downloadSignedCertificate,
  uploadSignedCertificate,
};