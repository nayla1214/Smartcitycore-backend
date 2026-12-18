const path = require('node:path');

require('dotenv').config({
  path: path.resolve(__dirname, '../../.env'),
});

const sequelize = require('../config/database');

const main = async () => {
  try {
    await sequelize.authenticate();

    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `
          ALTER TABLE "courses"
          ADD COLUMN IF NOT EXISTS "start_date" DATE,
          ADD COLUMN IF NOT EXISTS "end_date" DATE;
        `,
        { transaction }
      );

      await sequelize.query(
        `
          DO $$
          BEGIN
            IF NOT EXISTS (
              SELECT 1
              FROM pg_constraint
              WHERE conname = 'courses_schedule_dates_check'
                AND conrelid = 'courses'::regclass
            ) THEN
              ALTER TABLE "courses"
              ADD CONSTRAINT courses_schedule_dates_check
              CHECK (
                (
                  start_date IS NULL
                  AND end_date IS NULL
                )
                OR
                (
                  start_date IS NOT NULL
                  AND end_date IS NOT NULL
                  AND end_date >= start_date
                )
              );
            END IF;
          END
          $$;
        `,
        { transaction }
      );
    });

    console.log(
      'Fechas de inicio y finalización preparadas correctamente.'
    );
  } catch (error) {
    console.error(
      'No se pudieron preparar las fechas:',
      error.message
    );

    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
};

main();