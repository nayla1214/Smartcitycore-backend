const { Course } = require('../models');

const {
  isValidDate,
  getCourseSchedule,
} = require('../utils/courseSchedule');

const getSchedule = async (req, res) => {
  try {
    const course = await Course.findByPk(req.params.id);

    if (!course) {
      return res.status(404).json({
        message: 'Curso no encontrado.',
      });
    }

    res.set('Cache-Control', 'no-store');

    return res.status(200).json({
      courseId: course.id,
      ...getCourseSchedule(course),
    });
  } catch (error) {
    console.error(
      'Error consultando fechas del curso:',
      error.name
    );

    return res.status(500).json({
      message: 'No se pudieron consultar las fechas.',
    });
  }
};

const updateSchedule = async (req, res) => {
  try {
    if (req.user?.role !== 'ADMIN') {
      return res.status(403).json({
        message:
          'Solo el administrador tutor puede modificar las fechas.',
      });
    }

    const { start_date, end_date } = req.body || {};

    if (
      !isValidDate(start_date) ||
      !isValidDate(end_date)
    ) {
      return res.status(400).json({
        message:
          'Selecciona una fecha de inicio y una fecha de finalización válidas.',
      });
    }

    if (end_date < start_date) {
      return res.status(400).json({
        message:
          'La finalización no puede ser anterior al inicio.',
      });
    }

    const course = await Course.findByPk(req.params.id);

    if (!course) {
      return res.status(404).json({
        message: 'Curso no encontrado.',
      });
    }

    await course.update({
      start_date,
      end_date,
    });

    res.set('Cache-Control', 'no-store');

    return res.status(200).json({
      message: 'Fechas del curso actualizadas.',
      courseId: course.id,
      ...getCourseSchedule(course),
    });
  } catch (error) {
    console.error(
      'Error guardando fechas del curso:',
      error.name
    );

    return res.status(500).json({
      message: 'No se pudieron guardar las fechas.',
    });
  }
};

module.exports = {
  getSchedule,
  updateSchedule,
};