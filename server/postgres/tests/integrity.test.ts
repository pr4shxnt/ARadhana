import { expect, test } from 'vitest';
import { migrated, insert, graph, quizGraph, catalog, modelCheck } from './helpers/schema.js';
import { randomUUID } from 'node:crypto';

test('integrity account place waypoint graph round-trips numeric coordinates and distinct orders', async () => {
  const target = await migrated();
  try {
    expect((await target.db.query("SELECT to_regclass('users')::text AS name")).rows[0]?.name).toBe('users');
    const user = await insert(target.db, 'users', { name: 'Visitor', email: 'visitor@example.test', password: 'preserved-hash', role: 'user', isVerified: true, isActive: true });
    const place = await insert(target.db, 'places', { name: 'Campus', description: 'Tour', lat: 90, long: -180, visit_threshold_meters: 10, visitor_count: 0 });
    for (const index of [0, 1]) await insert(target.db, 'waypoints', { place: place.id, name: 'Gate', description: 'Gate', type: 'node', lat: 90, long: -180, index });
    expect(user.id).toMatch(/^[a-f0-9-]{36}$/);
    expect((await target.db.query('SELECT lat, long, index FROM waypoints ORDER BY index')).rows).toEqual([{ lat: 90, long: -180, index: 0 }, { lat: 90, long: -180, index: 1 }]);
  } finally { await target.close(); }
});

test('integrity raw SQL enforces account scope, session XOR and restrictive references', async () => {
  const t = await migrated();
  try {
    const { user, place } = await graph(t.db);
    await expect(insert(t.db, 'users', { ...user, id: randomUUID() })).rejects.toMatchObject({ code: '23505' });
    const admin = await insert(t.db, 'admins', { name: 'Admin', email: user.email, password: 'hash', role: 'admin', isActive: true, permissions: '{}' });
    const data = { token: 'secret', ip: '127.0.0.1', userAgent: 'Test', expiresAt: new Date(), isActive: true };
    for (const owners of [{}, { user: user.id, admin: admin.id }, { user: randomUUID() }, { admin: randomUUID() }]) await expect(insert(t.db, 'sessions', { ...data, ...owners })).rejects.toBeDefined();
    await insert(t.db, 'sessions', { ...data, user: user.id });
    await insert(t.db, 'sessions', { ...data, token: 'admin-token', admin: admin.id });
    await expect(t.db.query('DELETE FROM users WHERE id=$1', [user.id])).rejects.toMatchObject({ code: '23001' });
    await expect(t.db.query('DELETE FROM places WHERE id=$1', [place.id])).rejects.toMatchObject({ code: '23001' });
    for (const email of ['', '   ', null]) await expect(insert(t.db, 'users', { ...user, id: randomUUID(), email })).rejects.toBeDefined();
    const columns = await catalog(t.db, ['users', 'admins', 'sessions', 'places', 'waypoints', 'quizes', 'questions', 'options']);
    for (const [table, column] of [['users', 'email'], ['sessions', 'token'], ['waypoints', 'place'], ['questions', 'correct_index'], ['places', 'lat']]) expect(columns.find(row => row.table_name === table && row.column_name === column)?.is_nullable).toBe('NO');
    expect(columns.find(row => row.table_name === 'sessions' && row.column_name === 'user')?.is_nullable).toBe('YES');
  } finally { await t.close(); }
});

test('integrity raw coordinates reject null empty nonfinite bounds and invalid order or enum', async () => {
  const t = await migrated();
  try {
    const { place, waypoint } = await graph(t.db);
    for (const field of ['lat', 'long']) {
      const bound = field === 'lat' ? 90 : 180;
      for (const value of [null, '', 'NaN', 'Infinity', '-Infinity', bound + 0.01, -bound - 0.01]) await expect(t.db.query(`UPDATE waypoints SET "${field}"=$1 WHERE id=$2`, [value, waypoint.id])).rejects.toBeDefined();
      for (const value of [-bound, bound, 0]) await t.db.query(`UPDATE waypoints SET "${field}"=$1 WHERE id=$2`, [value, waypoint.id]);
      for (const value of [null, '', 'NaN', 'Infinity', '-Infinity', bound + 0.01, -bound - 0.01]) await expect(t.db.query(`UPDATE places SET "${field}"=$1 WHERE id=$2`, [value, place.id])).rejects.toBeDefined();
    }
    for (const index of [-1, '1.5', null, '']) await expect(insert(t.db, 'waypoints', { ...waypoint, id: randomUUID(), index })).rejects.toBeDefined();
    await expect(insert(t.db, 'waypoints', { ...waypoint, id: randomUUID() })).rejects.toMatchObject({ code: '23505' });
    for (const type of ['', 'unknown', null]) await expect(t.db.query('UPDATE waypoints SET type=$1 WHERE id=$2', [type, waypoint.id])).rejects.toBeDefined();
    await expect(insert(t.db, 'waypoints', { ...waypoint, id: randomUUID(), place: randomUUID() })).rejects.toMatchObject({ code: '23503' });
    const second = await insert(t.db, 'places', { ...place, id: randomUUID() });
    await insert(t.db, 'waypoints', { ...waypoint, id: randomUUID(), place: second.id });
  } finally { await t.close(); }
});

test('integrity ordered quiz requires five questions, real correct options and nonempty content', async () => {
  const t = await migrated();
  try {
    const { place } = await graph(t.db);
    await expect(insert(t.db, 'quizes', { place: place.id })).rejects.toMatchObject({ code: '23514' });
    const { quiz } = await quizGraph(t.db, place.id);
    expect((await t.db.query('SELECT index FROM questions WHERE quiz=$1 ORDER BY index', [quiz.id])).rows.map(row => row.index)).toEqual([0, 1, 2, 3, 4]);
    await expect(insert(t.db, 'quizes', { place: place.id })).rejects.toMatchObject({ code: '23505' });
    for (const sql of ["UPDATE questions SET correct_index=99", "UPDATE questions SET index=-1", "UPDATE questions SET question=''", "UPDATE options SET label=' '", "DELETE FROM options WHERE index=1", "DELETE FROM options WHERE index=0"]) await expect(t.db.query(sql)).rejects.toBeDefined();
    await expect(insert(t.db, 'options', { question: randomUUID(), index: 0, label: 'Orphan' })).rejects.toMatchObject({ code: '23503' });
  } finally { await t.close(); }
});

test('integrity native EFC model round-trip validates fields independently of SQL negatives', async () => {
  const t = await migrated();
  try {
    await modelCheck(t.url, `
      const {User,Admin,Session}=await import('./src/model/Identity.ts');
      const {Place,Waypoint}=await import('./src/model/Content.ts');
      const u=await User.create({data:{name:'Model',email:'model@example.test',password:'hash'}});
      const a=await Admin.create({data:{name:'Admin',email:u.email,password:'hash'}});
      const p=await Place.create({data:{name:'Model place',description:'Tour',lat:27.7,long:85.3}});
      const w=await Waypoint.create({data:{place:p.id,name:'Gate',description:'Gate',type:'node',lat:27.7,long:85.3,index:0}});
      assert.equal((await Waypoint.findUnique({where:{id:w.id}})).place,p.id);
      assert.equal((await User.findUnique({where:{id:u.id}})).email,a.email);
      await assert.rejects(()=>Place.create({data:{name:'Bad',description:'Bad',lat:91,long:0}}));
      await assert.rejects(()=>Waypoint.create({data:{place:p.id,name:'Bad',description:'Bad',type:'bad',lat:0,long:0,index:0}}));
      await assert.rejects(()=>Waypoint.create({data:{place:p.id,name:'Bad',description:'Bad',type:'node',lat:0,long:0,index:1.5}}));
      await assert.rejects(()=>Session.create({data:{token:'x',ip:'x',userAgent:'x',expiresAt:new Date()}}));
    `);
  } finally { await t.close(); }
});
