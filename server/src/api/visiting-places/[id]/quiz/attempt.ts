import { requireAuth } from 'express-file-cluster/auth';
import type { RouteMeta } from 'express-file-cluster';
import { submitQuizAttemptAtomic } from '../../../../lib/quiz.js';
import { assertAuthUuid, authIdentity, resolveEntityId } from '../../../../lib/ids.js';
import { contentRoute, objectBody } from '../../../../lib/content.js';

export const meta: RouteMeta = {
  POST: {
    description: 'Submit quiz answers (one attempt per quiz, ever). Grades them, pays out AR points, and reveals the correct answers.',
    request: { params: { id: '64f0...' }, body: { answers: [0, 2, 1, 3, 0] } },
    response: { status: 200, body: { correct_count: 4, points_awarded: 30, correct_indexes: [0, 1, 1, 3, 2] } },
  },
};

export const middlewares = [requireAuth('user'), assertAuthUuid];

export const POST = contentRoute(async (req, res) => {
  const placeId = await resolveEntityId('VisitingPlace', req.params.id);
  const { id: userId } = authIdentity(req);
  const body = objectBody(req.body);
  const result = await submitQuizAttemptAtomic({ placeId, userId, answers: body.answers });
  res.json(result);
});
