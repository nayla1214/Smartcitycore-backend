const PDFDocument = require('pdfkit');
const path = require('node:path');
const fs = require('node:fs');

const NAVY = '#193b65';
const GOLD = '#c69c45';

const PROJECT =
  'Plataforma web de urbanismo inteligente para el fortalecimiento de servicios tecnológicos aplicado a municipios del sur de Manabí, fase III';

function buildCertificatePdf(certificate) {
  const snapshot =
    certificate.issued_snapshot;

  if (snapshot?.version !== 1) {
    throw new Error(
      'El certificado no tiene datos de emisión válidos.'
    );
  }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 0,

      info: {
        Title:
          'Certificado de aprobación SMARTCITYCORE',
        Author: 'SMARTCITYCORE',
        Subject: certificate.unique_code,
      },
    });

    const chunks = [];

    doc.on('data', (chunk) => {
      chunks.push(chunk);
    });

    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });

    doc.on('error', reject);

    try {
      const width = doc.page.width;
      const height = doc.page.height;

      doc
        .rect(0, 0, width, height)
        .fill('#ffffff');

      doc
        .lineWidth(0.7)
        .rect(
          23,
          23,
          width - 46,
          height - 46
        )
        .stroke(GOLD);

      // Decoración superior.
      doc.save();

      doc
        .moveTo(width - 245, 0)
        .bezierCurveTo(
          width - 145,
          30,
          width - 125,
          118,
          width,
          172
        )
        .lineTo(width, 0)
        .closePath()
        .fill(NAVY);

      doc
        .moveTo(width - 230, 0)
        .bezierCurveTo(
          width - 130,
          36,
          width - 114,
          116,
          width,
          157
        )
        .lineTo(width, 147)
        .bezierCurveTo(
          width - 111,
          104,
          width - 130,
          27,
          width - 215,
          0
        )
        .closePath()
        .fill(GOLD);

      // Decoración inferior.
      doc
        .moveTo(0, height - 173)
        .bezierCurveTo(
          110,
          height - 135,
          140,
          height - 40,
          246,
          height
        )
        .lineTo(0, height)
        .closePath()
        .fill(NAVY);

      doc
        .moveTo(0, height - 160)
        .bezierCurveTo(
          100,
          height - 124,
          143,
          height - 31,
          234,
          height
        )
        .lineTo(249, height)
        .bezierCurveTo(
          145,
          height - 43,
          108,
          height - 135,
          0,
          height - 171
        )
        .closePath()
        .fill(GOLD);

      doc.restore();

      const logos = [
        'logo-smartcity-transparente.png',
        'logounesum.png',
        'logotic.png',
      ];

      logos.forEach((filename, index) => {
        const logoPath = path.join(
          __dirname,
          '../assets',
          filename
        );

        if (!fs.existsSync(logoPath)) {
          throw new Error(
            `Falta el logo backend/src/assets/${filename}`
          );
        }

        doc.image(
          logoPath,
          width / 2 - 133 + index * 100,
          37,
          {
            fit: [66, 66],
            align: 'center',
            valign: 'center',
          }
        );
      });

      const text = (
        value,
        y,
        size,
        font = 'Helvetica',
        color = NAVY,
        textWidth = width - 140
      ) => {
        doc
          .font(font)
          .fontSize(size)
          .fillColor(color)
          .text(
            String(value),
            (width - textWidth) / 2,
            y,
            {
              width: textWidth,
              align: 'center',
              lineGap: 3,
            }
          );
      };

      const fitText = (
        value,
        y,
        initialSize,
        maximumHeight,
        font
      ) => {
        let size = initialSize;

        doc.font(font);

        while (size > 10) {
          doc.fontSize(size);

          const textHeight =
            doc.heightOfString(
              String(value),
              {
                width: width - 150,
                lineGap: 3,
              }
            );

          if (
            textHeight <= maximumHeight
          ) {
            break;
          }

          size -= 1;
        }

        text(
          value,
          y,
          size,
          font,
          NAVY,
          width - 150
        );
      };

      text(
        'CERTIFICADO',
        117,
        32,
        'Times-Roman'
      );

      text(
        'D E   A P R O B A C I Ó N',
        156,
        10,
        'Helvetica',
        GOLD
      );

      doc
        .moveTo(width / 2 - 74, 180)
        .lineTo(width / 2 + 74, 180)
        .stroke(GOLD);

      text(
        'Se otorga el presente certificado a',
        194,
        9
      );

      fitText(
        snapshot.participantName,
        215,
        27,
        55,
        'Times-Italic'
      );

      text(
        'Por haber completado y aprobado satisfactoriamente el curso',
        277,
        9
      );

      fitText(
        snapshot.courseName,
        299,
        17,
        42,
        'Helvetica-Bold'
      );

      text(
        'Válido por 60 horas académicas',
        350,
        11,
        'Helvetica-Bold'
      );

      text(
        `desarrollado en el marco del proyecto «${PROJECT}».`,
        373,
        8,
        'Helvetica',
        NAVY,
        width - 230
      );

      const formattedScore = Number(
        snapshot.finalScore
      ).toLocaleString(
        'es-EC',
        {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }
      );

      text(
        `Calificación general: ${formattedScore}/10`,
        414,
        11,
        'Helvetica-Bold'
      );

      const formattedDate = new Date(
        certificate.issue_date
      ).toLocaleDateString(
        'es-EC',
        {
          timeZone:
            'America/Guayaquil',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        }
      );

      text(
        `Fecha de emisión: ${formattedDate}`,
        435,
        8
      );

      // Espacio libre para colocar la firma
      // electrónica desde FirmaEC.
      doc
        .moveTo(width / 2 - 145, 516)
        .lineTo(width / 2 + 145, 516)
        .stroke('#8191a7');

      text(
        'ING. CHRISTIAN RUPERTO CAICEDO PLÚA, PhD',
        524,
        9,
        'Helvetica-Bold'
      );

      text(
        'Director del proyecto de vinculación',
        539,
        8
      );

      text(
        `Código único: ${certificate.unique_code}`,
        562,
        6.5
      );

      doc.end();
    } catch (error) {
      doc.destroy();
      reject(error);
    }
  });
}

module.exports = {
  buildCertificatePdf,
};