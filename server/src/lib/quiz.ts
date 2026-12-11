import { HttpError } from 'express-file-cluster';
import { pgPool, withPgTransaction, type PgConnection } from './pgTx.js';
import { QUIZ_POINTS_BY_CORRECT } from './rewards.js';
import { hasCompletedPlace } from './tripSummaries.js';

export interface QuizQuestionInput {
  question: string;
  options: string[];
  correct_index: number;
}

export interface QuizWithQuestions {
  id: string;
  visiting_place_id: string;
  questions: QuizQuestionInput[];
}

export function validateQuizQuestions(raw: unknown): QuizQuestionInput[] {
  if (!Array.isArray(raw) || raw.length !== 5) {
    throw new HttpError(400, 'A quiz must have exactly 5 questions.');
  }
  return raw.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new HttpError(400, 'Each question must be an object.');
    }
    const q = item as Record<string, unknown>;
    if (typeof q.question !== 'string' || !q.question.trim()) {
      throw new HttpError(400, 'Each question needs non-empty text.');
    }
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.some((o) => typeof o !== 'string' || !o.trim())) {
      throw new HttpError(400, 'Each question needs at least 2 non-empty options.');
    }
    const correctIndex = q.correct_index;
    if (
      typeof correctIndex !== 'number' ||
      !Number.isInteger(correctIndex) ||
      correctIndex < 0 ||
      correctIndex >= q.options.length
    ) {
      throw new HttpError(400, 'Each question needs a valid integer correct_index.');
    }
    return {
      question: q.question.trim(),
      options: (q.options as string[]).map((o) => o.trim()),
      correct_index: correctIndex,
    };
  });
}

async function loadQuizQuestions(
  quizId: string,
  placeId: string,
  client?: PgConnection,
): Promise<QuizWithQuestions> {
  const q = client ?? pgPool();
  const qRows = (
    await q.query<{ id: string; index: number; question: string; correct_index: number }>(
      `SELECT id, index, question, correct_index FROM questions WHERE quiz = $1 ORDER BY index ASC`,
      [quizId],
    )
  ).rows;

  const qIds = qRows.map((r) => r.id);
  const oRows =
    qIds.length > 0
      ? (
          await q.query<{ question: string; index: number; label: string }>(
            `SELECT question, index, label FROM options WHERE question = ANY($1::uuid[]) ORDER BY question, index ASC`,
            [qIds],
          )
        ).rows
      : [];

  const optionsByQ = new Map<string, string[]>();
  for (const o of oRows) {
    const list = optionsByQ.get(o.question) ?? [];
    list.push(o.label);
    optionsByQ.set(o.question, list);
  }

  return {
    id: quizId,
    visiting_place_id: placeId,
    questions: qRows.map((row) => ({
      question: row.question,
      options: optionsByQ.get(row.id) ?? [],
      correct_index: Number(row.correct_index),
    })),
  };
}

export async function getPlaceQuizForUser(placeId: string, userId: string, role: 'user' | 'admin') {
  const quizRow = (await pgPool().query<{ id: string }>(`SELECT id FROM quizes WHERE place = $1`, [placeId])).rows[0];
  if (!quizRow) return null;

  if (role !== 'admin' && !(await hasCompletedPlace(userId, placeId))) {
    return { locked: true, attempted: false, earned_points: 0 };
  }

  const quiz = await loadQuizQuestions(quizRow.id, placeId);

  if (role === 'admin') {
    return {
      locked: false,
      quiz: {
        id: quiz.id,
        questions: quiz.questions.map(({ question, options }) => ({ question, options })),
      },
      attempted: false,
      earned_points: 0,
      review: null,
    };
  }

  const attemptRow = (
    await pgPool().query<{
      answers: number[];
      snapshot: QuizQuestionInput[];
      correct_count: number;
      points: number;
    }>(
      `SELECT answers, snapshot, correct_count, points
       FROM quizattempts WHERE "user" = $1 AND quiz = $2`,
      [userId, quiz.id],
    )
  ).rows[0];

  const reviewQuestions = attemptRow && Array.isArray(attemptRow.snapshot) && attemptRow.snapshot.length === 5
    ? attemptRow.snapshot
    : quiz.questions;

  return {
    locked: false,
    quiz: {
      id: quiz.id,
      questions: reviewQuestions.map(({ question, options }) => ({ question, options })),
    },
    attempted: Boolean(attemptRow),
    earned_points: attemptRow ? Number(attemptRow.points) : 0,
    review: attemptRow
      ? {
          answers: attemptRow.answers.map(Number),
          correct_indexes: reviewQuestions.map((q) => Number(q.correct_index)),
          correct_count: Number(attemptRow.correct_count),
        }
      : null,
  };
}

export async function savePlaceQuiz(placeId: string, rawQuestions: unknown): Promise<QuizWithQuestions> {
  const questions = validateQuizQuestions(rawQuestions);

  return withPgTransaction(async (client) => {
    const place = (await client.query(`SELECT id FROM places WHERE id = $1`, [placeId])).rows[0];
    if (!place) throw new HttpError(404, 'Place not found');

    const existing = (
      await client.query<{ id: string }>(`SELECT id FROM quizes WHERE place = $1 FOR UPDATE`, [placeId])
    ).rows[0];

    let quizId: string;
    if (existing) {
      quizId = existing.id;
      const attemptCount = Number(
        (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM quizattempts WHERE quiz = $1`, [quizId])).rows[0]?.n ?? 0,
      );
      if (attemptCount > 0) {
        throw new HttpError(409, 'Cannot overwrite a quiz that already has recorded attempts.');
      }
      await client.query(`DELETE FROM options WHERE question IN (SELECT id FROM questions WHERE quiz = $1)`, [quizId]);
      await client.query(`DELETE FROM questions WHERE quiz = $1`, [quizId]);
      await client.query(`UPDATE quizes SET "updatedAt" = now() WHERE id = $1`, [quizId]);
    } else {
      const created = (
        await client.query<{ id: string }>(
          `INSERT INTO quizes (place, "createdAt", "updatedAt") VALUES ($1, now(), now()) RETURNING id`,
          [placeId],
        )
      ).rows[0]!;
      quizId = created.id;
    }

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i]!;
      const qRow = (
        await client.query<{ id: string }>(
          `INSERT INTO questions (quiz, index, question, correct_index, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, $4, now(), now())
           RETURNING id`,
          [quizId, i, q.question, q.correct_index],
        )
      ).rows[0]!;
      for (let optIdx = 0; optIdx < q.options.length; optIdx++) {
        await client.query(
          `INSERT INTO options (question, index, label, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, now(), now())`,
          [qRow.id, optIdx, q.options[optIdx]!],
        );
      }
    }

    return loadQuizQuestions(quizId, placeId, client);
  });
}

export async function submitQuizAttemptAtomic(
  params: {
    placeId: string;
    userId: string;
    answers: unknown;
  },
  options: { failAt?: string } = {},
): Promise<{ correct_count: number; points_awarded: number; correct_indexes: number[] }> {
  const { placeId, userId, answers: rawAnswers } = params;

  return withPgTransaction(async (client, checkpoint) => {
    const place = (
      await client.query<{ id: string; name: string }>(`SELECT id, name FROM places WHERE id = $1`, [placeId])
    ).rows[0];
    if (!place) throw new HttpError(404, 'Place not found');

    const quizRow = (
      await client.query<{ id: string }>(`SELECT id FROM quizes WHERE place = $1`, [placeId])
    ).rows[0];
    if (!quizRow) throw new HttpError(404, 'This place has no quiz yet.');

    const completedRow = (
      await client.query<{ completed: boolean }>(
        `SELECT
           EXISTS(SELECT 1 FROM rewardevents WHERE "user" = $1 AND place = $2 AND kind = 'place_complete')
           OR EXISTS(
             SELECT 1 FROM progresses p WHERE p."user" = $1 AND p.place = $2
               AND EXISTS(SELECT 1 FROM progresssteps s WHERE s.progress = p.id)
               AND NOT EXISTS(SELECT 1 FROM progresssteps s WHERE s.progress = p.id AND NOT s.visited)
           ) AS completed`,
        [userId, placeId],
      )
    ).rows[0];
    if (!completedRow?.completed) {
      throw new HttpError(403, 'Complete every checkpoint of this place to unlock the quiz.');
    }

    const quiz = await loadQuizQuestions(quizRow.id, placeId, client);
    if (quiz.questions.length !== 5) {
      throw new HttpError(500, 'Quiz does not have 5 valid questions.');
    }

    if (!Array.isArray(rawAnswers) || rawAnswers.length !== 5) {
      throw new HttpError(400, 'Expected answers as an array of 5 option indexes.');
    }
    const answers: number[] = [];
    for (let i = 0; i < 5; i++) {
      const a = rawAnswers[i];
      if (typeof a !== 'number' || !Number.isInteger(a) || a < 0 || a >= quiz.questions[i]!.options.length) {
        throw new HttpError(400, `Answer ${i} must be a valid option index.`);
      }
      answers.push(a);
    }

    const correctCount = quiz.questions.reduce((sum, q, i) => sum + (q.correct_index === answers[i] ? 1 : 0), 0);
    const points = QUIZ_POINTS_BY_CORRECT[correctCount] ?? 0;

    await client.query(
      `INSERT INTO wallets ("user", total, "createdAt", "updatedAt")
       VALUES ($1, 0, now(), now())
       ON CONFLICT ("user") DO NOTHING`,
      [userId],
    );

    // Insert permanent QuizAttempt FIRST; unique (user, quiz) serializes & blocks concurrent duplicates atomically.
    const attemptInsert = await client.query<{ id: string }>(
      `INSERT INTO quizattempts ("user", quiz, answers, snapshot, correct_count, points, "createdAt", "updatedAt")
       VALUES ($1, $2, $3::integer[], $4::jsonb, $5, $6, now(), now())
       ON CONFLICT ("user", quiz) DO NOTHING
       RETURNING id`,
      [userId, quiz.id, answers, JSON.stringify(quiz.questions), correctCount, points],
    );

    if (attemptInsert.rowCount !== 1) {
      throw new HttpError(409, 'You have already attempted this quiz.');
    }
    const attemptId = attemptInsert.rows[0]!.id;
    checkpoint('after_attempt');

    await client.query(
      `INSERT INTO rewardevents ("user", event_key, kind, attempt, label, points, earned_at, "createdAt", "updatedAt")
       VALUES ($1, $2, 'quiz', $3, $4, $5, now(), now(), now())`,
      [userId, `quiz:${quiz.id}`, attemptId, `Quiz · ${place.name}`, points],
    );
    checkpoint('after_event');

    if (points > 0) {
      await client.query(
        `UPDATE wallets SET total = total + $2, "updatedAt" = now() WHERE "user" = $1`,
        [userId, points],
      );
    }

    return {
      correct_count: correctCount,
      points_awarded: points,
      correct_indexes: quiz.questions.map((q) => q.correct_index),
    };
  }, options);
}
