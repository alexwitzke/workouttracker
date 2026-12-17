#!/bin/bash

container="workouttracker"
repository="https://github.com/alexwitzke/workouttracker.git"
directory="workouttracker"

echo "Stopping and removing old container..."
docker stop "$container" 2>/dev/null || true
docker rm "$container" 2>/dev/null || true

echo "Cloning repository..."
git clone "$repository" "$directory" || { echo "Failed to clone repository"; exit 1; }

cd "$directory" || { echo "Failed to cd into $directory"; exit 1; }

echo "Preparing persistent data directory..."
data_directory="/mnt/user/appdata/workout-tracker/data"
mkdir -p "$data_directory"

if [ ! -f "$data_directory/exercises.json" ]; then
    cp data/exercises.json "$data_directory/exercises.json"
fi

if [ ! -f "$data_directory/workouts.json" ]; then
    cp data/workouts.json "$data_directory/workouts.json"
fi

echo "Building container..."
docker build -t "$container:latest" .

echo "Starting container..."
docker run -d \
    --name "$container" \
    -v /mnt/user/appdata/workout-tracker/data:/app/data \
    -p 3080:3000 \
    --restart=unless-stopped \
    --log-driver json-file \
    --log-opt max-size=5m \
    --log-opt max-file=3 \
    "$container:latest"

if [ $? -eq 0 ]; then
    echo "Container '$container' successfully started."
else
    echo "Failed to start container!"
    exit 1
fi

echo "Cleaning up clone directory..."
cd ..
rm -rf "$directory"

echo "Done."
