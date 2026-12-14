const bcrypt = require('bcryptjs');

const {
  randomInt,
  randomUUID,
  createHmac,
  timingSafeEqual,
} = require('node:crypto');

const { Op } = require('sequelize');

const {
  sequelize,
  User,
} = require('../models');

const PendingRegistration = require(
  '../models/PendingRegistration'
);

const {
  sendVerificationEmail,
} = require('../services/emailService');

const { generateToken } = require('../utils/jwt');

const CODE_DURATION = 10 * 60 * 1000;
const REGISTRATION_DURATION = 60 * 60 * 1000;
const RESEND_DELAY = 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_EMAIL_SENDS = 5;

const NAME_PATTERN =
  /^[\p{L}\p{M}]+(?:[ '’-][\p{L}\p{M}]+)*$/u;

const EMAIL_PATTERN =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (status, message) => {
  const error = new Error(message);
  error.status = status;
  throw error;
};

const normalizeEmail = (value) =>
  value.trim().toLowerCase();

const validEmail = (email) => {
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return false;
  }

  const [local, domain] = email.split('@');

  return (
    local.length <= 64 &&
    !local.startsWith('.') &&
    !local.endsWith('.') &&
    !local.includes('..') &&
    domain.split('.').every((label) => label.length <= 63)
  );
};

const createCode = () =>
  String(randomInt(0, 1000000)).padStart(6, '0');

const hashCode = (registrationId, code) => {
  if (!process.env.JWT_SECRET) {
    fail(503, 'El servicio de verificación no está configurado.');
  }

  return createHmac('sha256', process.env.JWT_SECRET)
    .update(`email-registration:${registrationId}:${code}`)
    .digest('hex');
};

const matchesCode = (registrationId, code, savedHash) => {
  if (
    typeof savedHash !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(savedHash)
  ) {
    return false;
  }

  const received = Buffer.from(
    hashCode(registrationId, code),
    'hex'
  );

  const expected = Buffer.from(savedHash, 'hex');

  return timingSafeEqual(received, expected);
};

const validateRegistrationId = (value) => {
  if (
    typeof value !== 'string' ||
    !UUID_PATTERN.test(value)
  ) {
    fail(400, 'El registro no es válido. Inicia nuevamente.');
  }
};

// Bloqueo por correo en PostgreSQL.
// Evita superar el límite con solicitudes simultáneas.
const lockEmail = async (email, transaction) => {
  await sequelize.query(
    'SELECT pg_advisory_xact_lock(hashtext(:key))',
    {
      replacements: {
        key: `email-registration:${email}`,
      },
      transaction,
    }
  );
};

const checkEmailLimit = async (email, transaction) => {
  const total = await PendingRegistration.sum('sendCount', {
    where: {
      email,
      createdAt: {
        [Op.gt]: new Date(Date.now() - REGISTRATION_DURATION),
      },
    },
    transaction,
  });

  if (Number(total || 0) >= MAX_EMAIL_SENDS) {
    fail(
      429,
      'Alcanzaste el límite de códigos para este correo. Inténtalo dentro de una hora.'
    );
  }
};

const respondError = (res, error) => {
  if (error.name === 'SequelizeUniqueConstraintError') {
    return res.status(409).json({
      message: 'Ya existe una cuenta con este correo electrónico.',
    });
  }

  const knownStatus = [400, 403, 404, 409, 429, 503].includes(
    error.status
  );

  if (!knownStatus) {
    console.error(
      'Error procesando la verificación del correo:',
      error.name
    );
  }

  return res.status(knownStatus ? error.status : 500).json({
    message: knownStatus
      ? error.message
      : 'No se pudo procesar la verificación.',
  });
};

// POST /api/auth/register
// Envía el código. Todavía no crea la cuenta ni entrega JWT.
const registerUser = async (req, res) => {
  try {
    const body = req.body || {};

    if (
      typeof body.name !== 'string' ||
      typeof body.email !== 'string' ||
      typeof body.password !== 'string'
    ) {
      fail(400, 'Completa todos los campos correctamente.');
    }

    const name = body.name
      .normalize('NFC')
      .trim()
      .replace(/\s+/gu, ' ');

    const email = normalizeEmail(body.email);
    const password = body.password;

    if (
      name.length < 2 ||
      name.length > 120 ||
      !NAME_PATTERN.test(name)
    ) {
      fail(
        400,
        'Ingresa tus nombres completos usando letras, espacios, apóstrofos o guiones.'
      );
    }

    if (!validEmail(email)) {
      fail(400, 'Ingresa un correo electrónico válido.');
    }

    if (password.length < 6) {
      fail(
        400,
        'La contraseña debe tener al menos 6 caracteres.'
      );
    }

    if (Buffer.byteLength(password, 'utf8') > 72) {
      fail(400, 'La contraseña es demasiado larga.');
    }

    if (
      !process.env.RESEND_API_KEY ||
      !process.env.EMAIL_FROM ||
      !process.env.JWT_SECRET
    ) {
      fail(
        503,
        'El servicio de verificación no está configurado.'
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const registrationId = randomUUID();
    const code = createCode();

    await sequelize.transaction(async (transaction) => {
      await lockEmail(email, transaction);

      const existing = await User.findOne({
        where: { email },
        transaction,
      });

      if (existing) {
        fail(
          409,
          'Ya existe una cuenta con este correo electrónico.'
        );
      }

      await checkEmailLimit(email, transaction);

      const now = new Date();

      await PendingRegistration.create(
        {
          id: registrationId,
          name,
          email,
          passwordHash,
          codeHash: hashCode(registrationId, code),
          expiresAt: new Date(now.getTime() + CODE_DURATION),
          lastSentAt: now,
          attempts: 0,
          sendCount: 1,
        },
        { transaction }
      );
    });

    await sendVerificationEmail({ email, code });

    return res.status(202).json({
      message: 'Enviamos un código a tu correo.',
      requiresVerification: true,
      registrationId,
      email,
      expiresInSeconds: CODE_DURATION / 1000,
      resendAfterSeconds: RESEND_DELAY / 1000,
    });
  } catch (error) {
    return respondError(res, error);
  }
};

// POST /api/auth/verify-email
// Crea la cuenta únicamente si el código es correcto.
const verifyEmail = async (req, res) => {
  try {
    const { registrationId, code } = req.body || {};

    validateRegistrationId(registrationId);

    if (
      typeof code !== 'string' ||
      !/^\d{6}$/.test(code)
    ) {
      fail(400, 'Ingresa el código de seis dígitos.');
    }

    const result = await sequelize.transaction(
      async (transaction) => {
        const pending = await PendingRegistration.findByPk(
          registrationId,
          {
            transaction,
            lock: transaction.LOCK.UPDATE,
          }
        );

        if (!pending) {
          return {
            status: 400,
            message:
              'Este registro ya fue utilizado o no existe. Inicia sesión o regístrate nuevamente.',
          };
        }

        const now = Date.now();

        if (
          now - new Date(pending.createdAt).getTime() >=
          REGISTRATION_DURATION
        ) {
          return {
            status: 400,
            message: 'El registro venció. Regístrate nuevamente.',
          };
        }

        if (new Date(pending.expiresAt).getTime() <= now) {
          return {
            status: 400,
            message: 'El código venció. Solicita uno nuevo.',
          };
        }

        if (pending.attempts >= MAX_ATTEMPTS) {
          return {
            status: 429,
            message:
              'Agotaste los intentos. Solicita un código nuevo.',
          };
        }

        if (
          !matchesCode(
            registrationId,
            code,
            pending.codeHash
          )
        ) {
          const attempts = pending.attempts + 1;

          await pending.update(
            { attempts },
            { transaction }
          );

          // Se devuelve el error para conservar el incremento
          // al confirmar la transacción.
          return {
            status: attempts >= MAX_ATTEMPTS ? 429 : 400,
            message:
              attempts >= MAX_ATTEMPTS
                ? 'Agotaste los intentos. Solicita un código nuevo.'
                : `Código incorrecto. Te quedan ${
                    MAX_ATTEMPTS - attempts
                  } intentos.`,
          };
        }

        const existing = await User.findOne({
          where: { email: pending.email },
          transaction,
        });

        if (existing) {
          return {
            status: 409,
            message:
              'Ya existe una cuenta con este correo. Inicia sesión.',
          };
        }

        const user = await User.create(
          {
            name: pending.name,
            email: pending.email,
            password: pending.passwordHash,
            role: 'USER',
            status: true,
          },
          { transaction }
        );

        // Invalida el código y elimina la contraseña temporal.
        // Conserva el contador hasta que termine su ventana.
        await pending.update(
          {
            passwordHash: '',
            codeHash: '',
            attempts: MAX_ATTEMPTS,
            expiresAt: new Date(),
          },
          { transaction }
        );

        return { user };
      }
    );

    if (!result.user) {
      return res.status(result.status).json({
        message: result.message,
      });
    }

    const user = result.user;

    return res.status(201).json({
      _id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      token: generateToken(user.id, user.role),
    });
  } catch (error) {
    return respondError(res, error);
  }
};

// POST /api/auth/resend-code
const resendVerificationCode = async (req, res) => {
  try {
    const { registrationId } = req.body || {};

    validateRegistrationId(registrationId);

    const initial = await PendingRegistration.findByPk(
      registrationId
    );

    if (!initial) {
      fail(404, 'No se encontró el registro. Inicia nuevamente.');
    }

    const code = createCode();

    const email = await sequelize.transaction(
      async (transaction) => {
        await lockEmail(initial.email, transaction);

        const pending = await PendingRegistration.findByPk(
          registrationId,
          {
            transaction,
            lock: transaction.LOCK.UPDATE,
          }
        );

        if (!pending || !pending.passwordHash) {
          fail(400, 'Este registro ya no está disponible.');
        }

        const now = Date.now();

        if (
          now - new Date(pending.createdAt).getTime() >=
          REGISTRATION_DURATION
        ) {
          fail(400, 'El registro venció. Regístrate nuevamente.');
        }

        const existing = await User.findOne({
          where: { email: pending.email },
          transaction,
        });

        if (existing) {
          fail(
            409,
            'Ya existe una cuenta con este correo. Inicia sesión.'
          );
        }

        const elapsed =
          now - new Date(pending.lastSentAt).getTime();

        if (elapsed < RESEND_DELAY) {
          fail(
            429,
            `Espera ${Math.ceil(
              (RESEND_DELAY - elapsed) / 1000
            )} segundos para solicitar otro código.`
          );
        }

        await checkEmailLimit(pending.email, transaction);

        await pending.update(
          {
            codeHash: hashCode(registrationId, code),
            expiresAt: new Date(now + CODE_DURATION),
            lastSentAt: new Date(now),
            attempts: 0,
            sendCount: pending.sendCount + 1,
          },
          { transaction }
        );

        return pending.email;
      }
    );

    await sendVerificationEmail({ email, code });

    return res.status(200).json({
      message: 'Enviamos un nuevo código a tu correo.',
      expiresInSeconds: CODE_DURATION / 1000,
      resendAfterSeconds: RESEND_DELAY / 1000,
    });
  } catch (error) {
    return respondError(res, error);
  }
};

module.exports = {
  registerUser,
  verifyEmail,
  resendVerificationCode,
};