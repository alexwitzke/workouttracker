const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { createApp } = require('../server');
const { isoWeek, mondayOfWeek } = require('../public/week-utils');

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
    { id: 'pullups', name: 'Klimmzüge' },
    { id: 'pushups', name: 'Liegestütze' },
  ]);

  const pageResponse = await fetch(baseUrl);
  assert.equal(pageResponse.status, 200);
  const page = await pageResponse.text();
  assert.match(page, /Workout Tracker/);
  assert.match(page, /role="tab-control"/);
  assert.match(page, /id="tab-record"/);
  assert.match(page, /id="tab-chart"/);
  assert.match(page, /id="tab-history"/);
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

  const deleteResponse = await fetch(`${baseUrl}/api/workouts/${created.id}`, { method: 'DELETE' });
  assert.equal(deleteResponse.status, 204);
  assert.deepEqual(await (await fetch(`${baseUrl}/api/workouts`)).json(), []);
});

test('creates unique exercise IDs and rejects duplicate names', async () => {
  const first = await fetch(`${baseUrl}/api/exercises`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Bankdrücken' }),
  });
  assert.equal(first.status, 201);
  assert.equal((await first.json()).id, 'bankdrucken');

  const duplicate = await fetch(`${baseUrl}/api/exercises`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Bankdrücken' }),
  });
  assert.equal(duplicate.status, 409);
});

test('calculates ISO calendar weeks correctly across year boundaries', () => {
  assert.equal(isoWeek('2026-12-08'), '2026-W50');
  assert.equal(isoWeek('2026-12-15'), '2026-W51');
  assert.equal(isoWeek('2026-12-31'), '2026-W53');
  assert.equal(isoWeek('2027-01-01'), '2026-W53');
  assert.equal(isoWeek('2027-01-04'), '2027-W01');
  assert.equal(mondayOfWeek('2026-W50').toISOString(), '2026-12-07T00:00:00.000Z');
  assert.equal(mondayOfWeek('2027-W01').toISOString(), '2027-01-04T00:00:00.000Z');
});
