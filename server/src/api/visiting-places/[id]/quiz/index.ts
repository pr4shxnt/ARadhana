import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { getPlaceQuizForUser, savePlaceQuiz } from '../../../../lib/quiz.js';
import { assertAuthUuid, authIdentity, resolveEntityId } from '../../../../lib/ids.js';
import { contentRoute, objectBody } from '../../../../lib/content.js';

export const meta: RouteMeta = {
  GET: {
    description: "The visiting place's optional quiz. Locked (no questions) until the caller has completed the place; correct answers are always stripped.",
    request: { params: { id: '64f0...' } },
    response: { status: 200, body: { locked: false, quiz: { id: 'q1', questions: [{ question: 'Q?', options: ['a', 'b'] }] }, attempted: false, earned_points: 0 } },
  },
  PUT: {
    description: 'Create or replace the quiz for a visiting place — exactly 5 questions (admin only).',
    request: { params: { id: '64f0...' }, body: { questions: [{ question: 'Q?', options: ['a', 'b', 'c'], correct_index: 0 }] } },
    response: { status: 200, body: { message: 'Quiz saved', quiz: {} } },
  },
};

export const middlewares = [requireAuth('user', 'admin'), assertAuthUuid];

export const GET = contentRoute(async (req, res) => {
  const placeId = await resolveEntityId('VisitingPlace', req.params.id);
  const { id: userId, role } = authIdentity(req);
  const result = await getPlaceQuizForUser(placeId, userId, role);
  if (!result) return res.status(404).json({ error: 'This place has no quiz yet.' });
  res.json(result);
});

export const PUT = contentRoute(async (req, res) => {
  if (authIdentity(req).role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  const placeId = await resolveEntityId('VisitingPlace', req.params.id);
  const body = objectBody(req.body);
  const quiz = await savePlaceQuiz(placeId, body.questions);
  res.json({ message: 'Quiz saved', quiz });
});
