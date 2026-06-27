/**
 * One-off import of combined_movies.csv into the movies table with tmdbId set.
 * Run from the backend directory:
 *   node scripts/importCombinedMovies.js /Users/johnshrestha/Documents/Recome/combined_movies.csv
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { prisma } from '../src/config/db.js';
import { buildMovieSlug } from '../src/utils/tmdbMapper.js';

const require = createRequire(import.meta.url);
const csv = require('csv-parser');

const parseArray = (val) => {
    if (!val) return [];
    return val.split(',').map((s) => s.trim()).filter(Boolean);
};

async function importCombined(csvPath) {
    const rows = [];
    await new Promise((resolve, reject) => {
        fs.createReadStream(csvPath)
            .pipe(csv())
            .on('data', (r) => rows.push(r))
            .on('end', resolve)
            .on('error', reject);
    });

    let imported = 0, skipped = 0, errors = 0;
    for (const row of rows) {
        try {
            const title = row.title?.trim();
            if (!title) { skipped++; continue; }
            const tmdbId = parseInt(row.movie_id, 10);
            if (!tmdbId || Number.isNaN(tmdbId)) { skipped++; continue; }

            const genres = parseArray(row.genres);
            const slug = buildMovieSlug(title, row.release_date || null);

            // Skip if a movie with this tmdbId already exists
            const existing = await prisma.movie.findFirst({
                where: { tmdbId }
            });
            if (existing) { skipped++; continue; }

            await prisma.movie.create({
                data: {
                    tmdbId,
                    source: row.is_regional && row.is_regional.toLowerCase() === 'true' ? 'NEPALI' : 'TMDB',
                    title,
                    slug: `${slug}-${tmdbId}`,
                    description: row.overview || null,
                    language: row.language || null,
                    genres,
                    status: 'Released',
                }
            });
            imported++;
            if (imported % 500 === 0) console.log(`  ... ${imported} imported`);
        } catch (e) {
            errors++;
            if (errors < 5) console.error('  err:', e.message);
        }
    }
    console.log(`\nDone: ${imported} imported, ${skipped} skipped, ${errors} errors`);
    await prisma.$disconnect();
}

const csvPath = process.argv[2];
if (!csvPath) {
    console.error('Usage: node scripts/importCombinedMovies.js <path-to-combined_movies.csv>');
    process.exit(1);
}
importCombined(path.resolve(csvPath));
