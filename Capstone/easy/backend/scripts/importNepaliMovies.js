/**
 * Import Nepali_movie_details.xlsx into the movies table.
 *
 * Reads the XLSX from the project root and inserts/updates Movie rows.
 * - Movies with a TMDB id: upsert (posterUrl, genres, director, cast)
 * - Movies without a TMDB id (LOCAL): insert as new Nepali movie
 *
 * Run from the backend directory:
 *   node scripts/importNepaliMovies.js
 *   # or with a custom path:
 *   node scripts/importNepaliMovies.js /path/to/Nepali_movie_details.xlsx
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { prisma } from '../src/config/db.js';
import { buildMovieSlug } from '../src/utils/tmdbMapper.js';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

const DEFAULT_PATH = path.resolve(
    process.cwd(),
    '..', '..', '..', 'Nepali_movie_details.xlsx'
);

async function importNepaliMovies(xlsxPath) {
    if (!fs.existsSync(xlsxPath)) {
        console.error(`File not found: ${xlsxPath}`);
        console.error(`Pass the path as an argument or place the file at ${DEFAULT_PATH}`);
        process.exit(1);
    }

    console.log(`Reading ${xlsxPath}`);
    const wb = XLSX.readFile(xlsxPath);
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet);
    console.log(`Found ${rows.length} rows`);

    let imported = 0, updated = 0, skipped = 0, errors = 0;

    for (const row of rows) {
        try {
            const title = (row.title || '').toString().trim();
            if (!title) { skipped++; continue; }

            const tmdbRaw = row.tmdb_id;
            const tmdbId = (tmdbRaw !== null && tmdbRaw !== undefined && tmdbRaw !== '')
                ? parseInt(tmdbRaw, 10)
                : null;
            const hasTmdb = Number.isFinite(tmdbId);

            const source = (row.source || 'NEPALI').toString().trim().toUpperCase();
            // Map XLSX values to Prisma enum: TMDB stays TMDB, everything else → NEPALI
            const prismaSource = source === 'TMDB' ? 'TMDB' : 'NEPALI';
            const releaseYear = parseInt(row.release_year, 10);
            const hasYear = Number.isFinite(releaseYear);

            const genres = (row.themes_genres || '')
                .toString()
                .split(',')
                .map(s => s.trim())
                .filter(Boolean);

            const director = (row.director || '').toString().trim() || null;
            const cast = (row.cast || '').toString().trim() || null;
            const posterUrl = (row.poster_link || '').toString().trim() || null;
            const language = (row.language || 'ne').toString().trim().toLowerCase();
            const originalTitle = (row.original_title || '').toString().trim() || null;
            const xlsxMovieUuid = (row.movie_uuid || '').toString().trim() || null;

            // Build description from director/cast if no real description
            const description = (director && cast)
                ? `Director: ${director}. Cast: ${cast}.`
                : (director ? `Director: ${director}.` : (cast ? `Cast: ${cast}.` : null));

            // Find existing by TMDB id (preferred) or by slug
            let existing = null;
            if (hasTmdb) {
                existing = await prisma.movie.findFirst({ where: { tmdbId } });
            }
            if (!existing) {
                const slug = buildMovieSlug(title, hasYear ? `${releaseYear}-01-01` : null);
                existing = await prisma.movie.findFirst({
                    where: { OR: [{ slug: `${slug}-${xlsxMovieUuid || Date.now()}` }, { title }] }
                });
            }

            const releaseDate = hasYear
                ? new Date(`${releaseYear}-01-01`)
                : null;

            const movieData = {
                title,
                source: prismaSource,
                description,
                language,
                genres,
                posterUrl,
                releaseDate,
                status: 'Released',
            };
            if (hasTmdb) movieData.tmdbId = tmdbId;

            if (existing) {
                await prisma.movie.update({
                    where: { id: existing.id },
                    data: movieData,
                });
                updated++;
            } else {
                const slug = buildMovieSlug(title, hasYear ? `${releaseYear}-01-01` : null);
                await prisma.movie.create({
                    data: {
                        ...movieData,
                        slug: `${slug}-${xlsxMovieUuid || Date.now()}`,
                    },
                });
                imported++;
            }
        } catch (e) {
            errors++;
            if (errors < 5) console.error(`  err: ${e.message}`);
        }
    }

    console.log(`\nDone: ${imported} imported, ${updated} updated, ${skipped} skipped, ${errors} errors`);
    await prisma.$disconnect();
}

const xlsxPath = process.argv[2] || DEFAULT_PATH;
importNepaliMovies(path.resolve(xlsxPath));