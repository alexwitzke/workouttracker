(function (root, factory) {
  const utils = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = utils;
  }
  root.WeekUtils = utils;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function isoWeek(dateString) {
    const date = new Date(`${dateString}T00:00:00.000Z`);
    const weekday = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - weekday);
    const isoYear = date.getUTCFullYear();
    const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
    const firstThursdayWeekday = firstThursday.getUTCDay() || 7;
    firstThursday.setUTCDate(firstThursday.getUTCDate() - firstThursdayWeekday + 4);
    const week = 1 + Math.round((date - firstThursday) / 604800000);
    return `${isoYear}-W${String(week).padStart(2, '0')}`;
  }

  function mondayOfWeek(weekKey) {
    const [yearText, weekText] = weekKey.split('-W');
    const year = Number(yearText);
    const week = Number(weekText);
    const janFourth = new Date(Date.UTC(year, 0, 4));
    const weekday = janFourth.getUTCDay() || 7;
    janFourth.setUTCDate(janFourth.getUTCDate() - weekday + 1 + (week - 1) * 7);
    return janFourth;
  }

  return { isoWeek, mondayOfWeek };
});
