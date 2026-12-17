# Workout Tracker

Lokaler, mobil bedienbarer Trainings-Tracker für Klimmzüge, Liegestütze und eigene Übungen. Die Anwendung speichert alle Daten in JSON-Dateien und benötigt im Browser keine externe Verbindung.

## Lokal starten

```sh
npm install
npm start
```

Danach ist die Anwendung unter <http://localhost:3000> erreichbar. `npm test` führt die API-Tests aus.

## Mit Bash klonen und einrichten

Im Terminal Repository klonen, in den Projektordner wechseln und Abhängigkeiten installieren:

```bash
git clone https://github.com/alexwitzke/workouttracker.git
cd workouttracker
npm install
npm test
npm start
```

Die Anwendung läuft anschließend unter <http://localhost:3000>.

## Docker / Unraid

Im Projektverzeichnis das Image bauen:

```sh
docker build -t workout-tracker:local .
```

In Unraid einen Container mit Image `workout-tracker:local` anlegen und folgende Zuordnungen setzen:

| Container | Host (Beispiel) |
| --- | --- |
| Port `3000` | Port `3080` |
| Pfad `/app/data` | `/mnt/user/appdata/workout-tracker/data` |

Die Daten bleiben im gemounteten Verzeichnis erhalten. Die Anwendung initialisiert dort bei Bedarf den Übungskatalog und eine leere Trainingsliste.
