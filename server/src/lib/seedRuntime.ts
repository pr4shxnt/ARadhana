import bcrypt from 'bcrypt';
import { createRequire } from 'node:module';
import { setDbClient } from 'express-file-cluster';

const require = createRequire(import.meta.url);

export interface SeedPoolClient {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  release?: () => void;
}

export interface SeedPool {
  connect(): Promise<SeedPoolClient>;
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}

const { Pool } = require('pg') as {
  Pool: new (cfg: {
    connectionString: string;
    max: number;
    idleTimeoutMillis: number;
    connectionTimeoutMillis: number;
  }) => SeedPool;
};

export interface SeedWaypointDef {
  seedKey: string;
  name: string;
  description: string;
  type: 'start' | 'node' | 'milestone' | 'side_quest' | 'end';
  index: number;
  lat: number;
  long: number;
  media?: string;
  video?: string;
  model3d?: string;
}

export interface SeedQuestionDef {
  index: number;
  question: string;
  options: readonly string[];
  correct_index: number;
}

export interface SeedPlaceDef {
  seedKey: string;
  name: string;
  description: string;
  lat: number;
  long: number;
  badge?: string;
  visit_threshold_meters: number;
  waypoints: readonly SeedWaypointDef[];
  quiz?: {
    seedKey: string;
    questions: readonly SeedQuestionDef[];
  };
}

export const ORCHID_TOUR: SeedPlaceDef = {
  seedKey: 'place:orchid-college',
  name: 'Orchid College',
  description: 'A guided walk from Orchid College of Management to Orchid International College.',
  lat: 27.702247,
  long: 85.346473,
  badge: 'https://www.oic.edu.np/wp-content/uploads/2020/05/logo.png',
  visit_threshold_meters: 10,
  waypoints: [
    {
      seedKey: 'waypoint:orchid-college:0',
      name: 'Orchid college of Management',
      type: 'start',
      index: 0,
      lat: 27.702018,
      long: 85.348198,
      media: 'https://res.cloudinary.com/drddkl4on/image/upload/v1783706336/64956ae6-cf4c-42cc-bbe9-766432afd993.png',
      description: 'Starting point — Orchid College of Management.',
    },
    {
      seedKey: 'waypoint:orchid-college:1',
      name: 'Right turn',
      type: 'node',
      index: 1,
      lat: 27.702294,
      long: 85.347675,
      media: 'https://res.cloudinary.com/drddkl4on/image/upload/v1783706432/7476da40-c525-4e1f-aad4-7203aa09ee01.png',
      description: 'Take a right turn from here.',
    },
    {
      seedKey: 'waypoint:orchid-college:2',
      name: 'Visit Orchid Parking Area',
      type: 'milestone',
      index: 2,
      lat: 27.70196,
      long: 85.347353,
      video: 'https://res.cloudinary.com/drddkl4on/video/upload/v1783706749/random_d4qr3i.mp4',
      description: 'Watch the story of the Orchid parking area.',
    },
    {
      seedKey: 'waypoint:orchid-college:3',
      name: 'Left turn',
      type: 'node',
      index: 3,
      lat: 27.701961,
      long: 85.347259,
      media: 'https://res.cloudinary.com/drddkl4on/image/upload/v1783706432/7476da40-c525-4e1f-aad4-7203aa09ee01.png',
      description: 'Take a left turn from here.',
    },
    {
      seedKey: 'waypoint:orchid-college:4',
      name: 'Visit Bishwajit Medical Hall',
      type: 'side_quest',
      index: 4,
      lat: 27.702062,
      long: 85.347112,
      video: 'https://res.cloudinary.com/drddkl4on/video/upload/v1783706985/random2_la9nih.mp4',
      description: 'Optional side quest — spend at least 5 minutes at Bishwajit Medical Hall.',
    },
    {
      seedKey: 'waypoint:orchid-college:5',
      name: 'Left turn',
      type: 'node',
      index: 5,
      lat: 27.702437,
      long: 85.346749,
      media: 'https://res.cloudinary.com/drddkl4on/image/upload/v1783707271/8316b035-d76b-4d7b-b29e-1d4b2c253c8a.png',
      description: 'Turn here and continue along the route.',
    },
    {
      seedKey: 'waypoint:orchid-college:6',
      name: 'Visit Orchid International College',
      type: 'milestone',
      index: 6,
      lat: 27.702317,
      long: 85.346659,
      video: 'https://res.cloudinary.com/drddkl4on/video/upload/v1783707578/Abinash_Adhikari____Student_s_Testimonial_2____University_Topper_2080____TU_Top____acn2qz.mp4',
      description: 'Watch a student testimonial from Orchid International College.',
    },
    {
      seedKey: 'waypoint:orchid-college:7',
      name: 'Orchid International College',
      type: 'end',
      index: 7,
      lat: 27.702247,
      long: 85.346473,
      media: 'https://res.cloudinary.com/drddkl4on/image/upload/v1783707675/61950144-b202-443d-ae8b-8d6b2c01e482.png',
      description: 'You have reached Orchid International College — the end of the route.',
    },
  ],
  quiz: {
    seedKey: 'quiz:orchid-college',
    questions: [
      {
        index: 0,
        question: 'How many parking spots are there at the Orchid parking area?',
        options: ['15', '20', '25', '30'],
        correct_index: 2,
      },
      {
        index: 1,
        question: 'Who received the 2022 scholarship at Orchid College?',
        options: ['Abinash Adhikari', 'Rishu Prajapati', 'Sunita Shrestha', 'Bikash Thapa'],
        correct_index: 0,
      },
      {
        index: 2,
        question: 'Where is the futsal court located?',
        options: ['Behind the canteen', 'In the management block', 'Next to the parking area', 'On the rooftop'],
        correct_index: 1,
      },
      {
        index: 3,
        question: 'How many turns do you take along the campus walk?',
        options: ['2', '3', '4', '5'],
        correct_index: 1,
      },
      {
        index: 4,
        question: 'Where does the campus walk end?',
        options: ['Orchid College of Management', 'Orchid Parking Area', 'Bishwajit Medical Hall', 'Orchid International College'],
        correct_index: 3,
      },
    ],
  },
};

export const PASHUPATI_TOUR: SeedPlaceDef = {
  seedKey: 'place:pashupatinath-temple',
  name: 'Pashupatinath Temple',
  description: 'A guided walk through the sacred Pashupatinath Temple.',
  lat: 27.710341,
  long: 85.349026,
  badge: 'https://res.cloudinary.com/drddkl4on/image/upload/v1783793888/badge_avgnui.png',
  visit_threshold_meters: 10,
  waypoints: [
    {
      seedKey: 'waypoint:pashupatinath-temple:0',
      name: 'Main Gate',
      type: 'start',
      index: 0,
      lat: 27.712387,
      long: 85.347429,
      media: 'https://res.cloudinary.com/drddkl4on/image/upload/v1783792013/ae14b2da-1d98-4ca5-a99d-3fd77dabf555.png',
      description: 'Starting point — main gate',
    },
    {
      seedKey: 'waypoint:pashupatinath-temple:1',
      name: 'Religious virtue: place your shoes on the shoe rack',
      type: 'milestone',
      index: 1,
      lat: 27.711337,
      long: 85.347215,
      media: 'https://res.cloudinary.com/drddkl4on/image/upload/v1783792379/6f8d0e7d-7275-4649-add3-29727c7e52b8.png',
      description: 'Religious virtue: place your shoes on the shoe',
    },
    {
      seedKey: 'waypoint:pashupatinath-temple:2',
      name: 'Gate no.3',
      type: 'node',
      index: 2,
      lat: 27.71098,
      long: 85.347078,
      media: 'https://res.cloudinary.com/p8hr2mve/image/upload/v1783756022/main_gate_vmsrok.jpg',
      description: 'Turn left for the yellow gate no. 3.',
    },
    {
      seedKey: 'waypoint:pashupatinath-temple:3',
      name: 'Nepal sbi bank',
      type: 'node',
      index: 3,
      lat: 27.710789,
      long: 85.347802,
      media: 'https://res.cloudinary.com/p8hr2mve/image/upload/v1783759387/sbi_bank_z67e1t.jpg',
      description: 'St from the main gate and right side the 1st white building.',
    },
    {
      seedKey: 'waypoint:pashupatinath-temple:4',
      name: 'Nandi Statue',
      type: 'node',
      index: 4,
      lat: 27.710721,
      long: 85.348191,
      model3d: 'https://res.cloudinary.com/drddkl4on/image/upload/v1783822268/150th_model_-_golden_ox_w3_lod_-_nepal_heritage_asdv3m.glb',
      description:
        'Nandi is the sacred bull and divine vehicle (vahana) of Lord Shiva, traditionally placed facing the main sanctum as an eternal devotee keeping watch over the deity. This bronze Nandi statue, seated just before the main Pashupatinath gate, has stood here for generations of pilgrims and is one of the most photographed shrines on the approach to the temple. In Hindu iconography, Nandi represents strength, virility, and unwavering devotion — pilgrims traditionally pause here to seek blessings before proceeding to the main temple.',
    },
    {
      seedKey: 'waypoint:pashupatinath-temple:5',
      name: 'Main pashupatinath gate',
      type: 'milestone',
      index: 5,
      lat: 27.710706,
      long: 85.348261,
      media: 'https://res.cloudinary.com/p8hr2mve/image/upload/v1783759932/pashupati_temple_gate_d2bdga.jpg',
      video: 'https://res.cloudinary.com/drddkl4on/video/upload/v1783793419/pashupati_vrxqgw.mp4',
      description: 'St from sbi bank until u reach a yellow coloured gate having the sculpture of shiva.',
    },
    {
      seedKey: 'waypoint:pashupatinath-temple:6',
      name: 'Main temple',
      type: 'end',
      index: 6,
      lat: 27.710341,
      long: 85.349026,
      media: 'https://res.cloudinary.com/p8hr2mve/image/upload/v1783762084/main_temple_ir9w88.jpg',
      description: 'You are not allowed to take the phone here.',
    },
  ],
  quiz: {
    seedKey: 'quiz:pashupatinath-temple',
    questions: [
      {
        index: 0,
        question: 'What color is Gate no. 3?',
        options: ['Red', 'Green', 'Yellow', 'Blue'],
        correct_index: 2,
      },
      {
        index: 1,
        question: 'What building is located on the right side straight from the main gate?',
        options: ['Nabil Bank', 'Nepal sbi bank', 'Everest Bank', 'Himalayan Bank'],
        correct_index: 1,
      },
      {
        index: 2,
        question: 'What is featured on the yellow coloured main Pashupatinath gate?',
        options: ['Sculpture of Shiva', 'Sculpture of Vishnu', 'Sculpture of Buddha', 'Sculpture of Ganesh'],
        correct_index: 0,
      },
      {
        index: 3,
        question: 'Which checkpoint is designated as the end of the route?',
        options: ['Nepal sbi bank', 'Gate no. 3', 'Main gate', 'Main temple'],
        correct_index: 3,
      },
      {
        index: 4,
        question: 'What are you not allowed to take to the main temple?',
        options: ['Water bottle', 'Bag', 'Phone', 'Shoes'],
        correct_index: 2,
      },
    ],
  },
};

export const SAMPLE_TOURS: readonly SeedPlaceDef[] = [ORCHID_TOUR, PASHUPATI_TOUR];

export function resolvePostgresUrl(env: Record<string, string | undefined> = process.env): string {
  const url = env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL must be explicitly configured as a PostgreSQL URL (postgres:// or postgresql://)');
  }
  if (!/^postgres(?:ql)?:\/\//i.test(url)) {
    throw new Error('DATABASE_URL must use a postgres:// or postgresql:// scheme; MongoDB URLs are not supported');
  }
  return url;
}

export async function withScriptPool<T>(
  fn: (pool: SeedPool) => Promise<T>,
  env: Record<string, string | undefined> = process.env,
): Promise<T> {
  const connectionString = resolvePostgresUrl(env);
  const pool = new Pool({
    connectionString,
    max: 2,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 3000,
  });
  setDbClient(pool as unknown as Record<string, unknown>);
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}

function normalizedQuizSignature(questions: readonly SeedQuestionDef[]): string {
  return JSON.stringify(
    [...questions]
      .sort((a, b) => a.index - b.index)
      .map((q) => ({
        index: q.index,
        question: q.question,
        correct_index: q.correct_index,
        options: [...q.options],
      })),
  );
}

async function readStoredQuizQuestions(conn: SeedPoolClient, quizId: string): Promise<SeedQuestionDef[]> {
  const qRows = (
    await conn.query(
      `SELECT id, index, question, correct_index FROM questions WHERE quiz = $1 ORDER BY index ASC`,
      [quizId],
    )
  ).rows;
  const result: SeedQuestionDef[] = [];
  for (const row of qRows) {
    const oRows = (
      await conn.query(`SELECT label FROM options WHERE question = $1 ORDER BY index ASC`, [row.id])
    ).rows;
    result.push({
      index: Number(row.index),
      question: String(row.question),
      correct_index: Number(row.correct_index),
      options: oRows.map((o) => String(o.label)),
    });
  }
  return result;
}

export interface SeedContentSummary {
  placesCreated: number;
  placesUpdated: number;
  waypointsCreated: number;
  waypointsUpdated: number;
  quizzesCreated: number;
  quizzesPreserved: number;
}

/**
 * Constraint-backed, advisory-locked, non-destructive PostgreSQL content upsert.
 * Never deletes places, waypoints, progress, visits, attempts, or wallets.
 */
export async function upsertSeedContent(
  pool: SeedPool,
  tours: readonly SeedPlaceDef[] = SAMPLE_TOURS,
): Promise<SeedContentSummary> {
  const conn = await pool.connect();
  const summary: SeedContentSummary = {
    placesCreated: 0,
    placesUpdated: 0,
    waypointsCreated: 0,
    waypointsUpdated: 0,
    quizzesCreated: 0,
    quizzesPreserved: 0,
  };
  try {
    await conn.query('BEGIN');
    await conn.query(`SELECT pg_advisory_xact_lock(hashtext('aradhana_seed_content'))`);

    for (const tour of tours) {
      const existingPlace = (
        await conn.query(`SELECT id FROM places WHERE seed_key = $1`, [tour.seedKey])
      ).rows[0];
      let placeId: string;
      if (existingPlace) {
        placeId = String(existingPlace.id);
        await conn.query(
          `UPDATE places
           SET name = $2, description = $3, lat = $4, long = $5, badge = $6, visit_threshold_meters = $7, "updatedAt" = now()
           WHERE id = $1`,
          [placeId, tour.name, tour.description, tour.lat, tour.long, tour.badge ?? null, tour.visit_threshold_meters],
        );
        summary.placesUpdated += 1;
      } else {
        const inserted = (
          await conn.query(
            `INSERT INTO places (name, description, lat, long, badge, seed_key, visit_threshold_meters, visitor_count, "createdAt", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, 0, now(), now())
             RETURNING id`,
            [tour.name, tour.description, tour.lat, tour.long, tour.badge ?? null, tour.seedKey, tour.visit_threshold_meters],
          )
        ).rows[0]!;
        placeId = String(inserted.id);
        summary.placesCreated += 1;
      }

      for (const wp of tour.waypoints) {
        const existingWp = (
          await conn.query(`SELECT id, place, index, type FROM waypoints WHERE seed_key = $1`, [wp.seedKey])
        ).rows[0];
        if (existingWp) {
          if (String(existingWp.place) !== placeId || Number(existingWp.index) !== wp.index || String(existingWp.type) !== wp.type) {
            throw new Error(
              `Refusing to mutate structural identity (place/index/type) for seeded waypoint "${wp.seedKey}"`,
            );
          }
          await conn.query(
            `UPDATE waypoints
             SET name = $2, description = $3, lat = $4, long = $5, media = $6, video = $7, model3d = $8, "updatedAt" = now()
             WHERE id = $1`,
            [
              existingWp.id,
              wp.name,
              wp.description,
              wp.lat,
              wp.long,
              wp.media ?? null,
              wp.video ?? null,
              wp.model3d ?? null,
            ],
          );
          summary.waypointsUpdated += 1;
        } else {
          await conn.query(
            `INSERT INTO waypoints (place, name, description, type, lat, long, index, media, video, model3d, seed_key, "createdAt", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now(), now())`,
            [
              placeId,
              wp.name,
              wp.description,
              wp.type,
              wp.lat,
              wp.long,
              wp.index,
              wp.media ?? null,
              wp.video ?? null,
              wp.model3d ?? null,
              wp.seedKey,
            ],
          );
          summary.waypointsCreated += 1;
        }
      }

      if (tour.quiz) {
        const existingQuiz = (
          await conn.query(`SELECT id FROM quizes WHERE seed_key = $1 OR place = $2`, [tour.quiz.seedKey, placeId])
        ).rows[0];
        if (existingQuiz) {
          const quizId = String(existingQuiz.id);
          const stored = await readStoredQuizQuestions(conn, quizId);
          const same = normalizedQuizSignature(stored) === normalizedQuizSignature(tour.quiz.questions);
          if (!same) {
            const attemptCount = Number(
              (await conn.query(`SELECT count(*)::int AS n FROM quizattempts WHERE quiz = $1`, [quizId])).rows[0]?.n ?? 0,
            );
            if (attemptCount > 0) {
              throw new Error(
                `Refusing incompatible seed update for quiz "${tour.quiz.seedKey}": ${attemptCount} historical quiz attempt(s) exist`,
              );
            }
            for (const q of tour.quiz.questions) {
              const qRow = (
                await conn.query(`SELECT id FROM questions WHERE quiz = $1 AND index = $2`, [quizId, q.index])
              ).rows[0]!;
              const qId = String(qRow.id);
              await conn.query(`DELETE FROM options WHERE question = $1`, [qId]);
              await conn.query(
                `UPDATE questions SET question = $2, correct_index = $3, "updatedAt" = now() WHERE id = $1`,
                [qId, q.question, q.correct_index],
              );
              for (let optIdx = 0; optIdx < q.options.length; optIdx += 1) {
                await conn.query(
                  `INSERT INTO options (question, index, label, "createdAt", "updatedAt") VALUES ($1, $2, $3, now(), now())`,
                  [qId, optIdx, q.options[optIdx]],
                );
              }
            }
          }
          summary.quizzesPreserved += 1;
        } else {
          const insertedQuiz = (
            await conn.query(
              `INSERT INTO quizes (place, seed_key, "createdAt", "updatedAt") VALUES ($1, $2, now(), now()) RETURNING id`,
              [placeId, tour.quiz.seedKey],
            )
          ).rows[0]!;
          const quizId = String(insertedQuiz.id);
          for (const q of tour.quiz.questions) {
            const insertedQ = (
              await conn.query(
                `INSERT INTO questions (quiz, index, question, correct_index, "createdAt", "updatedAt")
                 VALUES ($1, $2, $3, $4, now(), now())
                 RETURNING id`,
                [quizId, q.index, q.question, q.correct_index],
              )
            ).rows[0]!;
            const qId = String(insertedQ.id);
            for (let optIdx = 0; optIdx < q.options.length; optIdx += 1) {
              await conn.query(
                `INSERT INTO options (question, index, label, "createdAt", "updatedAt") VALUES ($1, $2, $3, now(), now())`,
                [qId, optIdx, q.options[optIdx]],
              );
            }
          }
          summary.quizzesCreated += 1;
        }
      }
    }

    await conn.query('COMMIT');
    return summary;
  } catch (error) {
    await conn.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    conn.release?.();
  }
}

export interface SeedAdminResult {
  created: boolean;
  id: string;
  email: string;
}

export async function seedAdminAccount(
  pool: SeedPool,
  env: Record<string, string | undefined> = process.env,
): Promise<SeedAdminResult> {
  const rawEmail = env.SEED_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  const rawName = env.SEED_ADMIN_NAME?.trim() ?? '';
  const rawPassword = env.SEED_ADMIN_PASSWORD ?? '';

  if (!rawEmail || !rawEmail.includes('@')) {
    throw new Error('SEED_ADMIN_EMAIL must be a valid non-empty email address');
  }

  const conn = await pool.connect();
  try {
    await conn.query('BEGIN');
    await conn.query(`SELECT pg_advisory_xact_lock(hashtext('aradhana_seed_admin'))`);

    const existing = (
      await conn.query(`SELECT id, email FROM admins WHERE email = $1`, [rawEmail])
    ).rows[0];
    if (existing) {
      await conn.query('COMMIT');
      return { created: false, id: String(existing.id), email: String(existing.email) };
    }

    if (!rawName) {
      throw new Error('SEED_ADMIN_NAME is required when creating a new admin account');
    }
    if (rawPassword.trim().length < 8) {
      throw new Error('SEED_ADMIN_PASSWORD (at least 8 non-whitespace characters) is required when creating a new admin account');
    }

    const hashed = await bcrypt.hash(rawPassword, 10);
    const inserted = (
      await conn.query(
        `INSERT INTO admins (name, email, password, role, permissions, "isActive", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, 'admin', $4, true, now(), now())
         RETURNING id, email`,
        [rawName, rawEmail, hashed, ['*']],
      )
    ).rows[0]!;
    await conn.query('COMMIT');
    return { created: true, id: String(inserted.id), email: String(inserted.email) };
  } catch (error) {
    await conn.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    conn.release?.();
  }
}

export interface SeedBadgeResult {
  updated: boolean;
  placeId: string | null;
  placeName: string | null;
  badge: string;
}

export async function seedPlaceBadge(
  pool: SeedPool,
  env: Record<string, string | undefined> = process.env,
): Promise<SeedBadgeResult> {
  const badge =
    env.SEED_BADGE_URL?.trim() ||
    'https://res.cloudinary.com/drddkl4on/image/upload/v1783705278/hack_x_logo-CXqxm56r_ua1rmb.png';
  const seedKey = env.SEED_BADGE_PLACE_KEY?.trim();

  const row = seedKey
    ? (await pool.query(`SELECT id, name FROM places WHERE seed_key = $1 LIMIT 1`, [seedKey])).rows[0]
    : (await pool.query(`SELECT id, name FROM places ORDER BY "createdAt" ASC, id ASC LIMIT 1`)).rows[0];

  if (!row) {
    return { updated: false, placeId: null, placeName: null, badge };
  }

  await pool.query(`UPDATE places SET badge = $2, "updatedAt" = now() WHERE id = $1`, [row.id, badge]);
  return {
    updated: true,
    placeId: String(row.id),
    placeName: String(row.name),
    badge,
  };
}
