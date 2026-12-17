(function (root, factory) {
  const utils = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = utils;
  }
  root.ChartUtils = utils;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function aggregateDaily(workouts, exerciseId, metric) {
    const valuesByDate = new Map();

    for (const workout of workouts) {
      for (const entry of workout.entries) {
        if (entry.exerciseId !== exerciseId) continue;
        const values = valuesByDate.get(workout.date) || [];
        values.push(...entry.sets);
        valuesByDate.set(workout.date, values);
      }
    }

    const result = new Map();
    for (const [date, values] of [...valuesByDate].sort(([left], [right]) => left.localeCompare(right))) {
      const total = values.reduce((sum, value) => sum + value, 0);
      result.set(date, metric === 'total' ? total
        : metric === 'max' ? Math.max(...values)
          : total / values.length);
    }
    return result;
  }

  return { aggregateDaily };
});
