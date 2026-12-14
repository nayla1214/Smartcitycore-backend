const express = require('express');

const router = express.Router();

const {
  getMyCertificates,
  getCertificateByCode,
  issueCertificate,
  getPendingCertificates,
  downloadUnsignedCertificate,
  downloadSignedCertificate,
  uploadSignedCertificate,
} = require(
  '../controllers/certificateController'
);

const {
  protect,
} = require('../middlewares/authMiddleware');

const {
  courseAdmin,
} = require('../middlewares/roleMiddleware');

router.get(
  '/',
  protect,
  getMyCertificates
);

router.post(
  '/course/:courseId/issue',
  protect,
  issueCertificate
);

// Solo ADMIN, administrador tutor.
router.get(
  '/admin/list',
  protect,
  courseAdmin,
  getPendingCertificates
);

router.get(
  '/admin/:id/unsigned',
  protect,
  courseAdmin,
  downloadUnsignedCertificate
);

router.post(
  '/admin/:id/signed',
  protect,
  courseAdmin,

  express.raw({
    type: 'application/pdf',
    limit: '8mb',
  }),

  uploadSignedCertificate
);

router.get(
  '/:id/signed/download',
  protect,
  downloadSignedCertificate
);

// Verificación pública por código.
router.get(
  '/:code',
  getCertificateByCode
);

router.use(
  (error, req, res, next) => {
    if (
      error.type ===
      'entity.too.large'
    ) {
      return res.status(413).json({
        message:
          'El PDF no puede superar los 8 MB.',
      });
    }

    return next(error);
  }
);

module.exports = router;