const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_EXERCISES = [
  { id: 'pullups', name: 'Klimmzüge', setCount: 4 },
  { id: 'pushups', name: 'Liegestütze', setCount: 4 },
];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function writeJsonAtomically(filePath, value) {
  const temporaryPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');

  try {
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    fs.rmSync(temporaryPath, { force: true });
    throw error;
  }
}

function readJsonArray(filePath) {
  let value;

  try {
    value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`JSON-Datei kann nicht gelesen werden: ${filePath}`, { cause: error });
  }

  if (!Array.isArray(value)) {
    throw new Error(`JSON-Datei muss ein Array enthalten: ${filePath}`);
  }

  return value;
}

function isValidDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function mergeWorkoutsByDate(workouts) {
  const mergedByDate = new Map();

  for (const workout of [...workouts].sort((left, right) =>
    Number(left.id) - Number(right.id))) {
    if (!workout || typeof workout.date !== 'string') continue;
    const workoutNote = typeof workout.notes === 'string' ? workout.notes.trim() : '';
    const entries = (Array.isArray(workout.entries) ? workout.entries : []).map((entry) => {
      const entryNote = typeof entry.notes === 'string' ? entry.notes.trim() : '';
      const notes = workoutNote
        ? (entryNote ? `${entryNote}\n${workoutNote}` : workoutNote)
        : entryNote;
      return { ...entry, ...(notes ? { notes } : {}) };
    });
    const existing = mergedByDate.get(workout.date);
    if (!existing) {
      mergedByDate.set(workout.date, {
        id: workout.id,
        date: workout.date,
        entries,
      });
      continue;
    }

    existing.id = workout.id;
    for (const entry of entries) {
      const index = existing.entries.findIndex((item) => item.exerciseId === entry.exerciseId);
      if (index >= 0) {
        const existingNote = typeof existing.entries[index].notes === 'string'
          ? existing.entries[index].notes.trim()
          : '';
        const entryNote = typeof entry.notes === 'string' ? entry.notes.trim() : '';
        existing.entries[index] = {
          ...entry,
          ...(existingNote || entryNote
            ? { notes: [existingNote, entryNote].filter(Boolean).join('\n') }
            : {}),
        };
      } else {
        existing.entries.push(entry);
      }
    }
  }

  return [...mergedByDate.values()].sort((left, right) =>
    right.date.localeCompare(left.date) || Number(right.id) - Number(left.id));
}

function createExerciseId(name, exercises) {
  const baseId = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'exercise';
  let id = baseId;
  let suffix = 2;

  while (exercises.some((exercise) => exercise.id === id)) {
    id = `${baseId}-${suffix}`;
    suffix += 1;
  }

  return id;
}

function createApp(options = {}) {
  const dataDir = options.dataDir || process.env.DATA_DIR || path.join(__dirname, 'data');
  const exerciseFile = path.join(dataDir, 'exercises.json');
  const workoutFile = path.join(dataDir, 'workouts.json');

  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(exerciseFile)) {
    writeJsonAtomically(exerciseFile, DEFAULT_EXERCISES);
  }
  const exercises = readJsonArray(exerciseFile);
  const normalizedExercises = exercises.map((exercise) => ({
    ...exercise,
    setCount: Number.isInteger(exercise.setCount) && exercise.setCount >= 1 && exercise.setCount <= 30
      ? exercise.setCount
      : 4,
  }));
  if (JSON.stringify(normalizedExercises) !== JSON.stringify(exercises)) {
    writeJsonAtomically(exerciseFile, normalizedExercises);
  }
  if (!fs.existsSync(workoutFile)) {
    writeJsonAtomically(workoutFile, []);
  }
  const workouts = readJsonArray(workoutFile);
  const migratedWorkouts = mergeWorkoutsByDate(workouts);
  if (JSON.stringify(migratedWorkouts) !== JSON.stringify(workouts)) {
    writeJsonAtomically(workoutFile, migratedWorkouts);
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/exercises', (request, response) => {
    response.json(readJsonArray(exerciseFile));
  });

  app.post('/api/exercises', (request, response) => {
    const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body)
      ? request.body
      : {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 80) {
      throw new HttpError(400, 'Der Übungsname muss zwischen 1 und 80 Zeichen lang sein.');
    }
    const setCount = body.setCount === undefined ? 4 : body.setCount;
    if (!Number.isInteger(setCount) || setCount < 1 || setCount > 30) {
      throw new HttpError(400, 'Die Anzahl der Sätze muss eine ganze Zahl zwischen 1 und 30 sein.');
    }

    const exercises = readJsonArray(exerciseFile);
    if (exercises.some((exercise) => exercise.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'))) {
      throw new HttpError(409, 'Diese Übung ist bereits vorhanden.');
    }

    const exercise = { id: createExerciseId(name, exercises), name, setCount };
    exercises.push(exercise);
    writeJsonAtomically(exerciseFile, exercises);
    response.status(201).json(exercise);
  });

  app.get('/api/workouts', (request, response) => {
    const workouts = readJsonArray(workoutFile);
    workouts.sort((left, right) => right.date.localeCompare(left.date) || right.id - left.id);
    response.json(workouts);
  });

  app.post('/api/workouts', (request, response) => {
    const body = request.body && typeof request.body === 'object' && !Array.isArray(request.body)
      ? request.body
      : {};
    const { date, entries, notes = '' } = body;
    if (!isValidDate(date)) {
      throw new HttpError(400, 'Das Datum muss ein gültiges Datum im Format YYYY-MM-DD sein.');
    }
    if (!Array.isArray(entries) || entries.length === 0) {
      throw new HttpError(400, 'Mindestens eine Übung muss eingetragen werden.');
    }
    if (typeof notes !== 'string' || notes.length > 1000) {
      throw new HttpError(400, 'Notizen dürfen höchstens 1000 Zeichen lang sein.');
    }

    const exercises = readJsonArray(exerciseFile);
    const normalizedEntries = entries.map((entry) => {
      if (!entry || typeof entry.exerciseId !== 'string') {
        throw new HttpError(400, 'Eine ausgewählte Übung ist ungültig.');
      }
      const exercise = exercises.find((item) => item.id === entry.exerciseId);
      if (!exercise) {
        throw new HttpError(400, 'Eine ausgewählte Übung ist ungültig.');
      }
      if (!Array.isArray(entry.sets) || entry.sets.length !== exercise.setCount
        || entry.sets.some((reps) => !Number.isInteger(reps) || reps < 1 || reps > 1000)) {
        throw new HttpError(400, `Diese Übung benötigt genau ${exercise.setCount} Sätze mit jeweils 1 bis 1000 Wiederholungen.`);
      }

      const entryNotes = typeof entry.notes === 'string'
        ? entry.notes.trim()
        : notes.trim();
      return {
        exerciseId: entry.exerciseId,
        sets: entry.sets,
        ...(entryNotes ? { notes: entryNotes } : {}),
      };
    });

    const workouts = readJsonArray(workoutFile);
    const existingWorkout = workouts.find((workout) => workout.date === date);
    if (existingWorkout) {
      for (const entry of normalizedEntries) {
        const existingEntryIndex = existingWorkout.entries.findIndex(
          (item) => item.exerciseId === entry.exerciseId,
        );
        if (existingEntryIndex >= 0) {
          const existingNote = typeof existingWorkout.entries[existingEntryIndex].notes === 'string'
            ? existingWorkout.entries[existingEntryIndex].notes.trim()
            : '';
          const entryNote = typeof entry.notes === 'string' ? entry.notes.trim() : '';
          existingWorkout.entries[existingEntryIndex] = {
            ...entry,
            ...(existingNote || entryNote
              ? { notes: [existingNote, entryNote].filter(Boolean).join('\n') }
              : {}),
          };
        } else {
          existingWorkout.entries.push(entry);
        }
      }
      writeJsonAtomically(workoutFile, workouts);
      response.status(200).json(existingWorkout);
      return;
    }

    let id = Date.now();
    while (workouts.some((workout) => Number(workout.id) === id)) {
      id += 1;
    }
    const workout = { id, date, entries: normalizedEntries };
    workouts.push(workout);
    writeJsonAtomically(workoutFile, workouts);
    response.status(201).json(workout);
  });

  app.delete('/api/workouts/:id', (request, response) => {
    const workouts = readJsonArray(workoutFile);
    const remaining = workouts.filter((workout) => String(workout.id) !== request.params.id);
    if (remaining.length === workouts.length) {
      throw new HttpError(404, 'Trainingseinheit nicht gefunden.');
    }

    writeJsonAtomically(workoutFile, remaining);
    response.status(204).end();
  });

  app.use('/vendor/pico', express.static(path.join(__dirname, 'node_modules', '@picocss', 'pico', 'css')));
  app.use(express.static(path.join(__dirname, 'public')));

  app.use((request, response) => {
    response.status(404).json({ error: 'Nicht gefunden.' });
  });

  app.use((error, request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }

    const status = error instanceof HttpError ? error.status : (error.status === 400 ? 400 : 500);
    if (status >= 500) {
      console.error(error);
    }
    response.status(status).json({
      error: status >= 500 ? 'Interner Serverfehler.' : error.message,
    });
  });

  return app;
}

if (require.main === module) {
  const app = createApp();
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Workout Tracker läuft auf Port ${port}.`);
  });
}

module.exports = { createApp, mergeWorkoutsByDate };
