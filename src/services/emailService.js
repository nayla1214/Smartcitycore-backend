const { Resend } = require('resend');

const sendVerificationEmail = async ({ email, code }) => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;

  if (!apiKey || !from) {
    const error = new Error(
      'El servicio de correo no está configurado.'
    );

    error.status = 503;
    throw error;
  }

  if (
    typeof email !== 'string' ||
    typeof code !== 'string' ||
    !/^\d{6}$/.test(code)
  ) {
    throw new Error(
      'Los datos del correo de verificación son inválidos.'
    );
  }

  const resend = new Resend(apiKey);

  try {
    const { data, error } = await resend.emails.send({
      from,
      to: [email],
      subject: 'Confirma tu correo · SMARTCITYCORE',

      text: [
        'Confirma tu correo en SMARTCITYCORE.',
        '',
        `Tu código es: ${code}`,
        '',
        'Este código vence en 10 minutos.',
        'No compartas este código.',
        '',
        'Si no solicitaste este registro, ignora el mensaje.',
      ].join('\n'),

      html: `
        <!doctype html>
        <html lang="es">
          <head>
            <meta charset="utf-8">
            <meta
              name="viewport"
              content="width=device-width, initial-scale=1"
            >
          </head>

          <body
            style="
              margin: 0;
              padding: 32px 16px;
              background: #f3f7f8;
              font-family: Arial, sans-serif;
              color: #173b47;
            "
          >
            <div
              style="
                max-width: 480px;
                margin: 0 auto;
                padding: 36px 24px;
                background: #ffffff;
                border: 1px solid #dce8e9;
                border-radius: 20px;
                text-align: center;
              "
            >
              <p
                style="
                  margin: 0 0 24px;
                  color: #087f73;
                  font-size: 13px;
                  font-weight: 700;
                  letter-spacing: 2px;
                "
              >
                SMARTCITYCORE
              </p>

              <h1
                style="
                  margin: 0 0 12px;
                  font-size: 26px;
                "
              >
                Confirma tu correo
              </h1>

              <p
                style="
                  margin: 0;
                  color: #627780;
                  line-height: 1.6;
                "
              >
                Ingresa este código para crear tu cuenta.
              </p>

              <div
                style="
                  margin: 28px 0;
                  padding: 20px 12px;
                  background: #edf8f4;
                  border-radius: 14px;
                  color: #087f73;
                  font-size: 36px;
                  font-weight: 700;
                  letter-spacing: 8px;
                "
              >
                ${code}
              </div>

              <p
                style="
                  margin: 0 0 12px;
                  font-size: 14px;
                  color: #627780;
                "
              >
                Vence en <strong>10 minutos</strong>.
                No lo compartas.
              </p>

              <p
                style="
                  margin: 24px 0 0;
                  padding-top: 20px;
                  border-top: 1px solid #e8eeee;
                  font-size: 12px;
                  color: #7b8c92;
                  line-height: 1.6;
                "
              >
                Si no solicitaste este registro,
                puedes ignorar este mensaje.
              </p>
            </div>
          </body>
        </html>
      `,
    });

    if (error || !data?.id) {
      throw new Error('El proveedor rechazó el envío.');
    }

    return {
      messageId: data.id,
    };
  } catch {
    // No registrar el código ni las credenciales.
    console.error(
      'No se pudo enviar el correo de verificación.'
    );

    const error = new Error(
      'No pudimos enviar el código. Inténtalo nuevamente.'
    );

    error.status = 503;
    throw error;
  }
};

module.exports = {
  sendVerificationEmail,
};