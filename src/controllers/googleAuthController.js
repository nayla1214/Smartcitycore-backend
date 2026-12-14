const bcrypt = require('bcryptjs');

const {
  randomBytes,
} = require('node:crypto');

const {
  OAuth2Client,
} = require('google-auth-library');

const {
  sequelize,
  User,
} = require('../models');

const GoogleIdentity = require('../models/GoogleIdentity');

const {
  generateToken,
} = require('../utils/jwt');

const googleClient = new OAuth2Client();

const fail = (status, message) => {
  const error = new Error(message);
  error.status = status;
  throw error;
};

const checkAccount = (user) => {
  if (!user || !user.status) {
    fail(
      403,
      'La cuenta no está disponible. Comunícate con la administración.'
    );
  }
};

const googleLogin = async (req, res) => {
  try {
    const { credential, password } = req.body || {};

    if (
      !process.env.GOOGLE_CLIENT_ID ||
      !process.env.JWT_SECRET
    ) {
      fail(
        503,
        'El acceso con Google no está configurado.'
      );
    }

    if (
      typeof credential !== 'string' ||
      !credential ||
      credential.length > 16000
    ) {
      fail(400, 'No se recibió una credencial válida de Google.');
    }

    if (
      password !== undefined &&
      (
        typeof password !== 'string' ||
        Buffer.byteLength(password, 'utf8') > 72
      )
    ) {
      fail(400, 'La contraseña no es válida.');
    }

    let payload;

    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: process.env.GOOGLE_CLIENT_ID,
      });

      payload = ticket.getPayload();
    } catch {
      fail(
        401,
        'No se pudo validar la sesión de Google. Inténtalo nuevamente.'
      );
    }

    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      !payload.sub ||
      typeof payload.email !== 'string' ||
      payload.email_verified !== true
    ) {
      fail(
        401,
        'Google no devolvió una identidad con correo verificado.'
      );
    }

    const email = payload.email.trim().toLowerCase();

    if (!email || email.length > 254) {
      fail(400, 'El correo de Google no es válido.');
    }

    const result = await sequelize.transaction(
      async (transaction) => {
        // Serializa solicitudes para la misma identidad.
        await sequelize.query(
          'SELECT pg_advisory_xact_lock(hashtext(:key))',
          {
            replacements: {
              key: `google-login:${payload.sub}`,
            },
            transaction,
          }
        );

        const identity = await GoogleIdentity.findOne({
          where: {
            googleSub: payload.sub,
          },
          transaction,
        });

        // Una cuenta ya vinculada se reconoce por su sub,
        // incluso si cambia el correo dentro de Google.
        if (identity) {
          const user = await User.findByPk(
            identity.userId,
            {
              transaction,
              lock: transaction.LOCK.UPDATE,
            }
          );

          checkAccount(user);

          return { user };
        }

        const existingUser = await User.findOne({
          where: { email },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        if (existingUser) {
          checkAccount(existingUser);

          const previousIdentity =
            await GoogleIdentity.findOne({
              where: {
                userId: existingUser.id,
              },
              transaction,
            });

          if (previousIdentity) {
            fail(
              409,
              'Esta cuenta ya está vinculada con otra identidad de Google.'
            );
          }

          // La primera vinculación requiere demostrar
          // que también se controla la cuenta local.
          if (!password) {
            return {
              requiresPassword: true,
              email,
            };
          }

          const correctPassword = await bcrypt.compare(
            password,
            existingUser.password
          );

          if (!correctPassword) {
            fail(
              401,
              'La contraseña de tu cuenta SMARTCITYCORE es incorrecta.'
            );
          }

          await GoogleIdentity.create(
            {
              googleSub: payload.sub,
              userId: existingUser.id,
            },
            { transaction }
          );

          return { user: existingUser };
        }

        // Para correos externos asociados a Google,
        // se utiliza primero nuestro registro por código.
        const googleControlsEmail =
          email.endsWith('@gmail.com') ||
          (
            typeof payload.hd === 'string' &&
            payload.hd.length > 0
          );

        if (!googleControlsEmail) {
          fail(
            403,
            'Primero registra este correo con el código de verificación. Después podrás vincularlo con Google usando tu contraseña.'
          );
        }

        const name = String(payload.name || '')
          .normalize('NFC')
          .trim()
          .replace(/\s+/gu, ' ');

        if (name.length < 2 || name.length > 120) {
          fail(
            400,
            'Completa tu nombre en Google o utiliza el registro por correo.'
          );
        }

        // Mantiene el modelo User actual:
        // esta contraseña aleatoria no se entrega al usuario.
        const randomPassword = randomBytes(32).toString('hex');

        const passwordHash = await bcrypt.hash(
          randomPassword,
          10
        );

        const user = await User.create(
          {
            name,
            email,
            password: passwordHash,
            role: 'USER',
            status: true,
          },
          { transaction }
        );

        await GoogleIdentity.create(
          {
            googleSub: payload.sub,
            userId: user.id,
          },
          { transaction }
        );

        return { user };
      }
    );

    if (result.requiresPassword) {
      return res.status(200).json({
        requiresPassword: true,
        email: result.email,
        message:
          'Confirma tu contraseña de SMARTCITYCORE para vincular Google.',
      });
    }

    const user = result.user;

    return res.status(200).json({
      _id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      token: generateToken(user.id, user.role),
    });
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(409).json({
        message:
          'La cuenta cambió durante la solicitud. Intenta acceder nuevamente.',
      });
    }

    const knownStatus = [
      400,
      401,
      403,
      409,
      503,
    ].includes(error.status);

    if (!knownStatus) {
      console.error(
        'Error en el acceso con Google:',
        error.name
      );
    }

    return res.status(knownStatus ? error.status : 500).json({
      message: knownStatus
        ? error.message
        : 'No se pudo completar el acceso con Google.',
    });
  }
};

module.exports = {
  googleLogin,
};