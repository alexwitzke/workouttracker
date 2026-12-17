const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { createApp, mergeWorkoutsByDate } = require('../server');
const { aggregateDaily } = require('../public/chart-utils');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workout-tracker-'));
const server = createApp({ dataDir }).listen(0);
let baseUrl;

before(async () => {
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('starts with the default exercise catalog and serves the offline frontend', async () => {
  const exercisesResponse = await fetch(`${baseUrl}/api/exercises`);
  assert.equal(exercisesResponse.status, 200);
  assert.deepEqual(await exercisesResponse.json(), [
    { id: 'pullups', name: 'Klimmzüge', setCount: 4 },
    { id: 'pushups', name: 'Liegestütze', setCount: 4 },
  ]);

  const pageResponse = await fetch(baseUrl);
  assert.equal(pageResponse.status, 200);
  const page = await pageResponse.text();
  assert.match(page, /Workout Tracker/);
  assert.match(page, /role="tab-control"/);
  assert.match(page, /id="tab-record"/);
  assert.match(page, /id="tab-chart"/);
  assert.match(page, /id="tab-history"/);
  assert.match(page, /id="workout-exercise"/);
  assert.doesNotMatch(page, /id="add-entry"/);
  assert.doesNotMatch(page, /id="set-count"/);
  assert.match(page, /id="new-exercise-set-count"/);
  assert.doesNotMatch(page, /Gesamt: ∑/);
  const picoResponse = await fetch(`${baseUrl}/vendor/pico/pico.min.css`);
  assert.equal(picoResponse.status, 200);
});

test('validates, saves, sorts, and deletes workout data', async () => {
  const invalidResponse = await fetch(`${baseUrl}/api/workouts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      date: '2026-02-30',
      entries: [{ exerciseId: 'pullups', sets: [7, 6] }],
    }),
  });
  assert.equal(invalidResponse.status, 400);

  const createResponse = await fetch(`${baseUrl}/api/workouts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      date: '2026-12-15',
      entries: [{ exerciseId: 'pullups', sets: [7, 6, 5, 4] }],
      notes: 'Gutes Training',
    }),
  });
  assert.equal(createResponse.status, 201);
  const created = await createResponse.json();
  assert.equal(created.entries[0].sets.reduce((sum, reps) => sum + reps, 0), 22);
  assert.match(fs.readFileSync(path.join(dataDir, 'workouts.json'), 'utf8'), /Gutes Training/);

  const listResponse = await fetch(`${baseUrl}/api/workouts`);
  assert.equal((await listResponse.json())[0].id, created.id);

  const mergeResponse = await fetch(`${baseUrl}/api/workouts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      date: '2026-12-15',
      entries: [{ exerciseId: 'pushups', sets: [17, 12, 8, 7] }],
      notes: 'Später am Tag',
    }),
  });
  assert.equal(mergeResponse.status, 200);
  const merged = await mergeResponse.json();
  assert.equal(merged.id, created.id);
  assert.equal(merged.entries.length, 2);
  assert.equal(merged.entries[1].exerciseId, 'pushups');
  assert.equal(merged.entries[0].notes, 'Gutes Training');
  assert.equal(merged.entries[1].notes, 'Später am Tag');

  const deleteResponse = await fetch(`${baseUrl}/api/workouts/${created.id}`, { method: 'DELETE' });
  assert.equal(deleteResponse.status, 204);
  assert.deepEqual(await (await fetch(`${baseUrl}/api/workouts`)).json(), []);
});

test('creates unique exercise IDs and rejects duplicate names', async () => {
  const first = await fetch(`${baseUrl}/api/exercises`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Bankdrücken', setCount: 5 }),
  });
  assert.equal(first.status, 201);
  const created = await first.json();
  assert.equal(created.id, 'bankdrucken');
  assert.equal(created.setCount, 5);

  const invalidSets = await fetch(`${baseUrl}/api/exercises`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Kreuzheben', setCount: 31 }),
  });
  assert.equal(invalidSets.status, 400);

  const duplicate = await fetch(`${baseUrl}/api/exercises`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Bankdrücken' }),
  });
  assert.equal(duplicate.status, 409);
});

test('aggregates workout values per training day', () => {
  const workouts = [
    { date: '2026-12-15', entries: [{ exerciseId: 'pushups', sets: [17, 12, 8, 7] }] },
    { date: '2026-12-11', entries: [{ exerciseId: 'pushups', sets: [13, 9, 8, 7] }] },
    { date: '2026-12-08', entries: [{ exerciseId: 'pushups', sets: [16, 11, 7, 6] }] },
  ];

  assert.deepEqual([...aggregateDaily(workouts, 'pushups', 'total')], [
    ['2026-12-08', 40],
    ['2026-12-11', 37],
    ['2026-12-15', 44],
  ]);
  assert.equal(aggregateDaily(workouts, 'pushups', 'max').get('2026-12-15'), 17);
  assert.equal(aggregateDaily(workouts, 'pushups', 'average').get('2026-12-15'), 11);
});

test('limits chart data to the latest 50 training days', () => {
  const workouts = Array.from({ length: 55 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 0, 1 + index));
    return {
      date: date.toISOString().slice(0, 10),
      entries: [{ exerciseId: 'pushups', sets: [index + 1] }],
    };
  });

  const daily = aggregateDaily(workouts, 'pushups', 'total');
  assert.equal(daily.size, 50);
  assert.equal(daily.has('2026-01-05'), false);
  assert.equal(daily.has('2026-02-23'), true);
  assert.equal(daily.has('2026-02-24'), true);
});

test('migrates separate workouts on the same day into one record', () => {
  const migrated = mergeWorkoutsByDate([
    { id: 1, date: '2026-12-15', entries: [{ exerciseId: 'pullups', sets: [7, 4, 3, 2] }], notes: '' },
    { id: 2, date: '2026-12-15', entries: [{ exerciseId: 'pushups', sets: [17, 12, 8, 7] }], notes: 'Nachmittags' },
  ]);

  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].id, 2);
  assert.deepEqual(migrated[0].entries.map((entry) => entry.exerciseId), ['pullups', 'pushups']);
  assert.equal(migrated[0].entries[0].notes, undefined);
  assert.equal(migrated[0].entries[1].notes, 'Nachmittags');
});
