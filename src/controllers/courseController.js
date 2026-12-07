const { Course, Module, Evaluation, EvaluationAttempt, UserCourse } = require('../models');

// @desc    Get all courses
// @route   GET /api/courses
// @access  Public
const getCourses = async (req, res) => {
    try {
        const courses = await Course.findAll({
            where: { status: true },
            include: [{ model: Module, attributes: ['id', 'title', 'order_number'] }]
        });
        res.status(200).json(courses);
    } catch (error) {
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Get all courses (Admin)
// @route   GET /api/courses/admin
// @access  Private/Admin
const getAdminCourses = async (req, res) => {
    try {
        const courses = await Course.findAll({
            include: [{ model: Module }]
        });
        res.status(200).json(courses);
    } catch (error) {
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Get course by ID
// @route   GET /api/courses/:id
// @access  Public
const getCourseById = async (req, res) => {
    try {
        const course = await Course.findByPk(req.params.id, {
            include: [{ model: Module, order: [['order_number', 'ASC']] }]
        });

        if (!course) {
            return res.status(404).json({ message: 'Course not found' });
        }
        res.status(200).json(course);
    } catch (error) {
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Create a course
// @route   POST /api/courses
// @access  Private/Admin
const createCourse = async (req, res) => {
    try {
        const { name, description, image_url, status } = req.body;
        const course = await Course.create({
            name,
            description,
            image_url,
            status
        });
        res.status(201).json(course);
    } catch (error) {
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Update a course
// @route   PUT /api/courses/:id
// @access  Private/Admin
const updateCourse = async (req, res) => {
    try {
        const course = await Course.findByPk(req.params.id);
        if (!course) {
            return res.status(404).json({ message: 'Course not found' });
        }

        const { name, description, image_url, status } = req.body;
        await course.update({
            name: name !== undefined ? name : course.name,
            description: description !== undefined ? description : course.description,
            image_url: image_url !== undefined ? image_url : course.image_url,
            status: status !== undefined ? status : course.status
        });

        res.status(200).json(course);
    } catch (error) {
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Get user progress for a course
// @route   GET /api/courses/:id/progress
// @access  Private
const getCourseProgress = async (req, res) => {
    try {
        const courseId = req.params.id;
        const userId = req.user.id;

        const modules = await Module.findAll({
            where: { courseId },
            order: [['order_number', 'ASC']],
        });

        const topicCountByModule = {
            1: 4,
            2: 3,
            3: 3,
        };

        const progressData = [];

        for (const mod of modules) {
            const moduleNumber = Number(mod.order_number);
            const topicCount = topicCountByModule[moduleNumber] || 0;

            const evaluations = await Evaluation.findAll({
                where: {
                    moduleId: mod.id,
                    is_final: false,
                },
            });

            const topics = [];

            for (let topicIndex = 1; topicIndex <= topicCount; topicIndex += 1) {
                const topicNumber = `${moduleNumber}.${topicIndex}`;

                // El título debe contener "Tema 1.1", "Tema 1.2", etc.
                const evaluation = evaluations.find((item) =>
                    new RegExp(
                        `\\btema\\s+${moduleNumber}\\.${topicIndex}\\b`,
                        'i'
                    ).test(item.title || '')
                );

                if (!evaluation) {
                    topics.push({
                        topicNumber,
                        evaluationId: null,
                        passed: false,
                        percentage: null,
                    });
                    continue;
                }

                const attempts = await EvaluationAttempt.findAll({
                    where: {
                        userId,
                        evaluationId: evaluation.id,
                    },
                    order: [['attempted_at', 'DESC']],
                });

                const passed = attempts.some(
                    (attempt) => Number(attempt.score) >= 70
                );

                topics.push({
                    topicNumber,
                    evaluationId: evaluation.id,
                    passed,
                    percentage: attempts.length
                        ? Number(attempts[0].score)
                        : null,
                });
            }

            progressData.push({
                moduleId: mod.id,
                order_number: moduleNumber,
                passed: topicCount > 0 && topics.every((topic) => topic.passed),
                topics,
            });
        }

        const userCourse = await UserCourse.findOne({
            where: { userId, courseId },
        });

        return res.status(200).json({
            modules: progressData,
            isCompleted: userCourse?.is_completed === true,
            finalScore: userCourse?.final_score ?? null,
        });
    } catch (error) {
        console.error('Error al consultar progreso del curso:', error);
        return res.status(500).json({
            message: 'No se pudo consultar el progreso del curso.',
        });
    }
};
// POST /api/courses/:id/delete
// Exclusivo del administrador tutor.
// POST /api/courses/:id/delete
// Eliminación definitiva exclusiva del administrador tutor.
const deleteCourse = async (req, res) => {
  const httpError = (status, message) => {
    const error = new Error(message);
    error.status = status;
    return error;
  };

  try {
    if (req.user?.role !== 'ADMIN') {
      return res.status(403).json({
        message:
          'Solo el administrador tutor puede eliminar cursos.',
      });
    }

    const courseId = Number(req.params.id);

    if (
      !Number.isSafeInteger(courseId) ||
      courseId < 1
    ) {
      return res.status(400).json({
        message:
          'El identificador del curso no es válido.',
      });
    }

    const confirmationName =
      typeof req.body?.confirmationName === 'string'
        ? req.body.confirmationName.trim()
        : '';

    if (!confirmationName) {
      return res.status(400).json({
        message:
          'Escribe el nombre del curso para confirmar su eliminación.',
      });
    }

    const { Op } = require('sequelize');

    const {
      User,
      Video,
      VideoProgress,
      Question,
      Option,
      EvaluationActivity,
      Certificate,
      Topic,
      CourseTeacher,
      Foro,
      ForoComment,
    } = require('../models');

    const ComplementaryVideo = require(
      '../models/ComplementaryVideo'
    );

    const CourseSurvey = require(
      '../models/CourseSurvey'
    );

    const PracticalSubmission = require(
      '../models/PracticalSubmission'
    );

    const ReadingProgress = require(
      '../models/ReadingProgress'
    );

    const ForumNotificationRead = require(
      '../models/ForumNotificationRead'
    );

    const result = await Course.sequelize.transaction(
      {
        isolationLevel: 'SERIALIZABLE',
      },
      async (transaction) => {
        // Vuelve a comprobar los permisos en la base de datos.
        const actor = await User.findByPk(
          req.user.id,
          {
            transaction,
            lock: transaction.LOCK.UPDATE,
          }
        );

        if (
          !actor ||
          actor.status !== true ||
          actor.role !== 'ADMIN'
        ) {
          throw httpError(
            403,
            'Tu cuenta no tiene permisos para eliminar cursos.'
          );
        }

        const course = await Course.findByPk(
          courseId,
          {
            transaction,
            lock: transaction.LOCK.UPDATE,
          }
        );

        if (!course) {
          throw httpError(
            404,
            'Curso no encontrado.'
          );
        }

        if (
          confirmationName !==
          String(course.name).trim()
        ) {
          throw httpError(
            400,
            'El nombre escrito no coincide con el curso.'
          );
        }

        const modules = await Module.findAll({
          where: { courseId },
          attributes: ['id'],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        const moduleIds = modules.map(
          (item) => item.id
        );

        const videos =
          moduleIds.length > 0
            ? await Video.findAll({
                where: {
                  moduleId: {
                    [Op.in]: moduleIds,
                  },
                },

                attributes: ['id'],
                transaction,
                lock: transaction.LOCK.UPDATE,
              })
            : [];

        const videoIds = videos.map(
          (item) => item.id
        );

        // Incluye evaluaciones del curso y de sus módulos.
        const evaluations = await Evaluation.findAll({
          where: {
            [Op.or]: [
              { courseId },

              ...(moduleIds.length > 0
                ? [
                    {
                      moduleId: {
                        [Op.in]: moduleIds,
                      },
                    },
                  ]
                : []),
            ],
          },

          attributes: [
            'id',
            'courseId',
            'moduleId',
          ],

          transaction,
          lock: transaction.LOCK.UPDATE,
        });

        // Evita borrar datos si hay relaciones inconsistentes
        // que conectan evaluaciones con otro curso.
        const inconsistentEvaluation =
          evaluations.some((item) => {
            const differentCourse =
              item.courseId !== null &&
              item.courseId !== undefined &&
              Number(item.courseId) !== courseId;

            const differentModule =
              item.moduleId !== null &&
              item.moduleId !== undefined &&
              !moduleIds.some(
                (id) =>
                  Number(id) === Number(item.moduleId)
              );

            return differentCourse || differentModule;
          });

        if (inconsistentEvaluation) {
          throw httpError(
            409,
            'Hay evaluaciones vinculadas de forma inconsistente a otro curso. No se eliminó ningún registro.'
          );
        }

        const evaluationIds = evaluations.map(
          (item) => item.id
        );

        /*
         * Los foros actuales y las lecturas se identifican
         * por topicNumber y corresponden al curso 1.
         * No se borran por número de tema para otros cursos.
         */
        if (courseId === 1) {
          const topicNumbers = [
            '1.1',
            '1.2',
            '1.3',
            '1.4',
            '2.1',
            '2.2',
            '2.3',
            '3.1',
            '3.2',
            '3.3',
          ];

          const posts = await Foro.findAll({
            where: {
              topicNumber: {
                [Op.in]: topicNumbers,
              },
            },

            attributes: ['id'],
            transaction,
            lock: transaction.LOCK.UPDATE,
          });

          const postIds = posts.map(
            (item) => item.id
          );

          if (postIds.length > 0) {
            const comments = await ForoComment.findAll({
              where: {
                postId: {
                  [Op.in]: postIds,
                },
              },

              attributes: ['id'],
              transaction,
              lock: transaction.LOCK.UPDATE,
            });

            const commentIds = comments.map(
              (item) => item.id
            );

            if (commentIds.length > 0) {
              await ForumNotificationRead.destroy({
                where: {
                  commentId: {
                    [Op.in]: commentIds,
                  },
                },
                transaction,
              });
            }

            await ForoComment.destroy({
              where: {
                postId: {
                  [Op.in]: postIds,
                },
              },
              transaction,
            });

            await Foro.destroy({
              where: {
                id: {
                  [Op.in]: postIds,
                },
              },
              transaction,
            });
          }

          await ReadingProgress.destroy({
            where: {
              topicNumber: {
                [Op.in]: topicNumbers,
              },
            },
            transaction,
          });
        }

        if (evaluationIds.length > 0) {
          const questions = await Question.findAll({
            where: {
              evaluationId: {
                [Op.in]: evaluationIds,
              },
            },

            attributes: ['id'],
            transaction,
          });

          const questionIds = questions.map(
            (item) => item.id
          );

          if (questionIds.length > 0) {
            await Option.destroy({
              where: {
                questionId: {
                  [Op.in]: questionIds,
                },
              },
              transaction,
            });
          }

          await Question.destroy({
            where: {
              evaluationId: {
                [Op.in]: evaluationIds,
              },
            },
            transaction,
          });

          await EvaluationActivity.destroy({
            where: {
              evaluationId: {
                [Op.in]: evaluationIds,
              },
            },
            transaction,
          });

          await PracticalSubmission.destroy({
            where: {
              evaluationId: {
                [Op.in]: evaluationIds,
              },
            },
            transaction,
          });

          await EvaluationAttempt.destroy({
            where: {
              evaluationId: {
                [Op.in]: evaluationIds,
              },
            },
            transaction,
          });

          await Evaluation.destroy({
            where: {
              id: {
                [Op.in]: evaluationIds,
              },
            },
            transaction,
          });
        }

        if (videoIds.length > 0) {
          await VideoProgress.destroy({
            where: {
              videoId: {
                [Op.in]: videoIds,
              },
            },
            transaction,
          });

          await Video.destroy({
            where: {
              id: {
                [Op.in]: videoIds,
              },
            },
            transaction,
          });
        }

        if (moduleIds.length > 0) {
          await ComplementaryVideo.destroy({
            where: {
              moduleId: {
                [Op.in]: moduleIds,
              },
            },
            transaction,
          });

          await Topic.destroy({
            where: {
              moduleId: {
                [Op.in]: moduleIds,
              },
            },
            transaction,
          });
        }

        await CourseSurvey.destroy({
          where: { courseId },
          transaction,
        });

        await Certificate.destroy({
          where: { courseId },
          transaction,
        });

        await UserCourse.destroy({
          where: { courseId },
          transaction,
        });

        await CourseTeacher.destroy({
          where: { courseId },
          transaction,
        });

        if (moduleIds.length > 0) {
          await Module.destroy({
            where: {
              id: {
                [Op.in]: moduleIds,
              },
            },
            transaction,
          });
        }

        const deletedName = course.name;

        await course.destroy({
          transaction,
        });

        return {
          courseId,
          message:
            `El curso "${deletedName}" y sus registros asociados se eliminaron correctamente.`,
        };
      }
    );

    return res.status(200).json(result);
  } catch (error) {
    console.error(
      'Error eliminando curso:',
      error
    );

    if (error.status) {
      return res.status(error.status).json({
        message: error.message,
      });
    }

    if (
      error.name ===
      'SequelizeForeignKeyConstraintError'
    ) {
      return res.status(409).json({
        message:
          'Existe otra relación que impide eliminar el curso. La operación se canceló y no se eliminó ningún registro. Revisa el detalle en la terminal del backend.',
      });
    }

    if (
      ['40001', '40P01'].includes(
        error.original?.code ||
        error.parent?.code
      )
    ) {
      return res.status(409).json({
        message:
          'El curso estaba siendo actualizado. No se completó la eliminación. Vuelve a intentarlo.',
      });
    }

    return res.status(500).json({
      message:
        'No se pudo eliminar el curso. La operación se canceló. Revisa el error en la terminal del backend.',
    });
  }
};
module.exports = {
  getCourses,
  getAdminCourses,
  getCourseById,
  createCourse,
  updateCourse,
  getCourseProgress,
  deleteCourse,
};
