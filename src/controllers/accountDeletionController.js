const { Op, Transaction } = require('sequelize');

const {
  sequelize,
  User,
  CourseTeacher,
  VideoProgress,
  EvaluationAttempt,
  UserCourse,
  Certificate,
  Foro,
  ForoComment,
} = require('../models');

const CourseSurvey = require('../models/CourseSurvey');
const PracticalSubmission = require('../models/PracticalSubmission');
const ReadingProgress = require('../models/ReadingProgress');
const ForumNotificationRead = require('../models/ForumNotificationRead');
const ComplementaryVideo = require('../models/ComplementaryVideo');

const fail = (status, message) => {
  const error = new Error(message);
  error.status = status;
  throw error;
};

// POST /api/users/:id/delete
const deleteManagedAccount = async (req, res) => {
  try {
    const actorId = Number(req.user?.id);
    const targetId = Number(req.params.id);

    if (
      !Number.isSafeInteger(actorId) ||
      actorId < 1
    ) {
      fail(401, 'Tu sesión no es válida.');
    }

    if (
      !Number.isSafeInteger(targetId) ||
      targetId < 1
    ) {
      fail(400, 'El usuario seleccionado no es válido.');
    }

    if (actorId === targetId) {
      fail(403, 'No puedes eliminar tu propia cuenta.');
    }

    const confirmationEmail =
      typeof req.body?.confirmationEmail === 'string'
        ? req.body.confirmationEmail.trim().toLowerCase()
        : '';

    if (!confirmationEmail) {
      fail(
        400,
        'Escribe el correo de la cuenta para confirmar su eliminación.'
      );
    }

    const result = await sequelize.transaction(
      {
        isolationLevel:
          Transaction.ISOLATION_LEVELS.SERIALIZABLE,
      },
      async (transaction) => {
        // Bloquea ambas cuentas en el mismo orden.
        const accounts = await User.findAll({
          where: {
            id: {
              [Op.in]: [actorId, targetId],
            },
          },
          order: [['id', 'ASC']],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        const actor = accounts.find(
          (row) => Number(row.id) === actorId
        );

        const target = accounts.find(
          (row) => Number(row.id) === targetId
        );

        if (!actor || actor.status !== true) {
          fail(401, 'Tu cuenta no tiene una sesión autorizada.');
        }

        if (
          !['ADMIN', 'SUPERADMIN'].includes(actor.role)
        ) {
          fail(403, 'No tienes permisos para eliminar cuentas.');
        }

        if (!target) {
          fail(404, 'La cuenta ya no existe.');
        }

        if (
          !['USER', 'DOCENTE', 'ADMIN'].includes(target.role)
        ) {
          fail(
            403,
            'No puedes eliminar una cuenta de superadministrador.'
          );
        }

        if (
          actor.role === 'ADMIN' &&
          !['USER', 'DOCENTE'].includes(target.role)
        ) {
          fail(
            403,
            'El director solo puede eliminar participantes y docentes.'
          );
        }

        if (
          String(target.email).trim().toLowerCase() !==
          confirmationEmail
        ) {
          fail(
            400,
            'El correo de confirmación no coincide con la cuenta.'
          );
        }

        const posts = await Foro.findAll({
          where: { userId: targetId },
          attributes: ['id'],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        const postIds = posts.map((post) => post.id);

        // Incluye sus comentarios y los comentarios
        // que recibió en publicaciones que se eliminarán.
        const commentWhere = {
          [Op.or]: [
            { userId: targetId },
            ...(postIds.length
              ? [{ postId: { [Op.in]: postIds } }]
              : []),
          ],
        };

        const comments = await ForoComment.findAll({
          where: commentWhere,
          attributes: ['id'],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        const commentIds = comments.map(
          (comment) => comment.id
        );

        // Elimina primero los avisos relacionados.
        await ForumNotificationRead.destroy({
          where: {
            [Op.or]: [
              { userId: targetId },
              ...(commentIds.length
                ? [
                    {
                      commentId: {
                        [Op.in]: commentIds,
                      },
                    },
                  ]
                : []),
            ],
          },
          transaction,
        });

        await ForoComment.destroy({
          where: commentWhere,
          transaction,
        });

        await Foro.destroy({
          where: { userId: targetId },
          transaction,
        });

        await CourseSurvey.destroy({
          where: { userId: targetId },
          transaction,
        });

        await PracticalSubmission.destroy({
          where: { userId: targetId },
          transaction,
        });

        await ReadingProgress.destroy({
          where: { userId: targetId },
          transaction,
        });

        await VideoProgress.destroy({
          where: { userId: targetId },
          transaction,
        });

        await EvaluationAttempt.destroy({
          where: { userId: targetId },
          transaction,
        });

        await Certificate.destroy({
          where: { userId: targetId },
          transaction,
        });

        await UserCourse.destroy({
          where: { userId: targetId },
          transaction,
        });

        await CourseTeacher.destroy({
          where: { userId: targetId },
          transaction,
        });

        // Conserva los recursos educativos.
        // Su responsable pasa a ser quien elimina la cuenta.
        const [transferredVideos] =
          await ComplementaryVideo.update(
            { createdBy: actorId },
            {
              where: { createdBy: targetId },
              transaction,
            }
          );

        await target.destroy({ transaction });

        return {
          userId: targetId,
          transferredVideos,
        };
      }
    );

    return res.status(200).json({
      message: 'Cuenta eliminada correctamente.',
      ...result,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({
        message: error.message,
      });
    }

    console.error('Error eliminando cuenta:', error);

    const databaseCode =
      error.original?.code || error.parent?.code;

    if (
      ['40001', '40P01'].includes(databaseCode)
    ) {
      return res.status(409).json({
        message:
          'La cuenta tuvo cambios simultáneos. Actualiza la lista e intenta nuevamente.',
      });
    }

    if (
      error.name ===
      'SequelizeForeignKeyConstraintError'
    ) {
      return res.status(409).json({
        message:
          'La cuenta tiene otros registros relacionados que deben revisarse. La operación se revirtió y no se eliminó la cuenta.',
      });
    }

    return res.status(500).json({
      message:
        'No se pudo eliminar la cuenta. No se guardaron cambios de esta operación.',
    });
  }
};

module.exports = {
  deleteManagedAccount,
};