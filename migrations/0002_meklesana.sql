-- Meklēšana bez garumzīmēm un reģistra: "verene" atrod "Vērene" (tā pati normalizācija kā app.js norm()).
-- Vērtību aizpilda db_data.js katrā datu ielādē.
ALTER TABLE vietas ADD COLUMN meklesana TEXT NOT NULL DEFAULT '';
