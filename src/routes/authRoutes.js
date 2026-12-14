const express = require('express');
const { rateLimit } = require('express-rate-limit');

const {
  loginUser,
  getMe,
} = require('../controllers/authController');

const {
  registerUser,
  verifyEmail,
  resendVerificationCode,
} = require('../controllers/emailRegistrationController');

const {
  googleLogin,
} = require('../controllers/googleAuthController');

const {
  protect,
} = require('../middlewares/authMiddleware');

const router = express.Router();

const sendCodeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,

  message: {
    message:
      'Realizaste demasiadas solicitudes. Inténtalo nuevamente en 15 minutos.',
  },
});

const verifyCodeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,

  message: {
    message:
      'Realizaste demasiados intentos. Inténtalo nuevamente en 15 minutos.',
  },
});

const googleLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,

  message: {
    message:
      'Realizaste demasiados intentos con Google. Inténtalo nuevamente en 15 minutos.',
  },
});

router.post(
  '/register',
  sendCodeLimiter,
  registerUser
);

router.post(
  '/verify-email',
  verifyCodeLimiter,
  verifyEmail
);

router.post(
  '/resend-code',
  sendCodeLimiter,
  resendVerificationCode
);

router.post(
  '/google',
  googleLimiter,
  googleLogin
);

router.post('/login', loginUser);

router.get('/me', protect, getMe);

module.exports = router;