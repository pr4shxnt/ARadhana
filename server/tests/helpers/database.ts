import { randomUUID } from 'node:crypto';
import mongoose, { type Connection } from 'mongoose';

const prefix = 'aradhana_baseline_test';
const collections = new Set(['users', 'admins', 'visitingplaces', 'visitingroutes', 'sentinels']);

/** Reject configuration before any connector can run. No .env or application URI fallback. */
export function fixtureTarget(input: string | undefined) {
  if (!input) throw new Error('ARADHANA_TEST_MONGO_URI must explicitly select a loopback test database');
  let url: URL;
  try { url = new URL(input); } catch { throw new Error('Invalid test Mongo URI'); }
  if (url.protocol !== 'mongodb:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.username || url.password || url.search || url.hash
      || !/^\/aradhana_baseline_test(?:_[a-z0-9]+)*$/.test(url.pathname)) {
    throw new Error('Unsafe test Mongo URI: explicit loopback test namespace without credentials/options required');
  }
  const owner = randomUUID().replaceAll('-', '');
  const name = `${prefix}_${owner}`;
  url.pathname = `/${name}`;
  return { uri: url.href, name, owner };
}

/** Owns only this run's IDs. SIGKILL may leave records; later runs never seize them. */
export class FixtureDatabase {
  readonly target: ReturnType<typeof fixtureTarget>;
  readonly records = new Map<string, Set<string>>();
  connection?: Connection;
  private closed = false;

  constructor(input: string | undefined) { this.target = fixtureTarget(input); }

  async connect(useDefault = false): Promise<this> {
    const options = { serverSelectionTimeoutMS: 3_000, connectTimeoutMS: 3_000,
      socketTimeoutMS: 5_000, maxPoolSize: 2, autoIndex: false };
    try {
      if (useDefault) {
        this.connection = mongoose.connection;
        await mongoose.connect(this.target.uri, options);
      } else {
        this.connection = mongoose.createConnection(this.target.uri, options);
        await this.connection.asPromise();
      }
      this.checkName();
      await this.connection.collection('_baseline_owners').insertOne({
        _id: new mongoose.Types.ObjectId(this.target.owner.slice(0, 24)), owner: this.target.owner,
        database: this.target.name,
      });
      return this;
    } catch (error) {
      await this.connection?.close();
      throw error;
    }
  }

  private checkName() {
    if (!this.connection || this.connection.name !== this.target.name
        || !new RegExp(`^${prefix}_[a-f0-9]{32}$`).test(this.target.name)) {
      throw new Error('Fixture database identity mismatch');
    }
  }

  async assertOwner(owner = this.target.owner, namespace = this.target.name) {
    this.checkName();
    if (owner !== this.target.owner || namespace !== this.target.name) throw new Error('Fixture ownership mismatch');
    const marker = await this.connection!.collection('_baseline_owners').findOne({
      owner: this.target.owner, database: this.target.name,
    });
    if (!marker) throw new Error('Fixture owner marker missing');
  }

  async create<T extends { id: string }>(collection: string, create: () => Promise<T>): Promise<T> {
    if (!collections.has(collection)) throw new Error('Unowned fixture collection');
    await this.assertOwner();
    const record = await create();
    const ids = this.records.get(collection) ?? new Set<string>();
    ids.add(record.id);
    this.records.set(collection, ids);
    const tagged = await this.connection!.collection(collection).updateOne(
      { _id: new mongoose.Types.ObjectId(record.id) }, { $set: { _baselineOwner: this.target.owner } },
    );
    if (tagged.matchedCount !== 1) throw new Error('Fixture record was not created in the owned collection');
    return record;
  }

  async sentinel(value: string) {
    return this.create('sentinels', async () => {
      const id = new mongoose.Types.ObjectId();
      await this.connection!.collection('sentinels').insertOne({ _id: id, value });
      return { id: id.toHexString(), value };
    });
  }

  async cleanup(owner = this.target.owner, namespace = this.target.name) {
    if (this.closed) {
      if (owner !== this.target.owner || namespace !== this.target.name) throw new Error('Fixture ownership mismatch');
      return;
    }
    if (!this.connection) return;
    await this.assertOwner(owner, namespace);
    for (const [collection, ids] of this.records) {
      await this.assertOwner(owner, namespace);
      if (!collections.has(collection)) throw new Error('Unowned fixture collection');
      const tracked = { _id: { $in: [...ids].map(id => new mongoose.Types.ObjectId(id)) } };
      if (await this.connection.collection(collection).countDocuments({ ...tracked, _baselineOwner: { $ne: owner } })) {
        throw new Error('Fixture record ownership mismatch');
      }
      const filter = { ...tracked, _baselineOwner: owner };
      await this.connection.collection(collection).deleteMany(filter);
      if (await this.connection.collection(collection).countDocuments(tracked)) throw new Error('Fixture cleanup incomplete');
    }
    await this.connection.collection('_baseline_owners').deleteOne({ owner, database: namespace });
    this.closed = true;
  }

  async close() {
    try { await this.cleanup(); } finally { await this.connection?.close(); }
  }
}

export async function withFixtureDatabase<T>(input: string | undefined, run: (fixture: FixtureDatabase) => Promise<T>) {
  const fixture = new FixtureDatabase(input);
  try {
    await fixture.connect();
    return await run(fixture);
  } finally {
    await fixture.close();
  }
}
