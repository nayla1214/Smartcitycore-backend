const TIME_ZONE = 'America/Guayaquil';

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const getEcuadorDate = (now = new Date()) => {
  const parts = dateFormatter.formatToParts(now);

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );

  return `${values.year}-${values.month}-${values.day}`;
};

const isValidDate = (value) => {
  if (
    typeof value !== 'string' ||
    !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);

  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
};

const getCourseSchedule = (course, now = new Date()) => {
  const today = getEcuadorDate(now);

  const startDate = course.start_date ?? null;
  const endDate = course.end_date ?? null;

  const base = {
    start_date: startDate,
    end_date: endDate,
    timeZone: TIME_ZONE,
    serverDate: today,
    serverNow: now.toISOString(),
  };

  if (course.status !== true) {
    return {
      ...base,
      state: 'inactive',
      label: 'No disponible',
      canAccess: false,
    };
  }

  // Conserva el acceso de los cursos que todavía
  // no tienen fechas configuradas.
  if (startDate === null && endDate === null) {
    return {
      ...base,
      state: 'open',
      label: 'Disponible',
      canAccess: true,
    };
  }

  if (
    !isValidDate(startDate) ||
    !isValidDate(endDate) ||
    endDate < startDate
  ) {
    return {
      ...base,
      state: 'invalid',
      label: 'Fechas pendientes de revisión',
      canAccess: false,
    };
  }

  if (today < startDate) {
    return {
      ...base,
      state: 'upcoming',
      label: 'Próximamente',
      canAccess: false,
    };
  }

  // Incluye todo el día de finalización.
  if (today > endDate) {
    return {
      ...base,
      state: 'finished',
      label: 'Finalizado',
      canAccess: false,
    };
  }

  return {
    ...base,
    state: 'available',
    label: 'Disponible',
    canAccess: true,
  };
};

module.exports = {
  isValidDate,
  getEcuadorDate,
  getCourseSchedule,
};