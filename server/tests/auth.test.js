const request = require('supertest');
const { startDb, stopDb, clearDb, app, registerUser, bearer } = require('./helpers');

const application = app();

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

describe('POST /api/auth/register', () => {
  it('creates a user, returns a token and never exposes the password', async () => {
    const { res } = await registerUser(application);
    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.password).toBeUndefined();
    expect(res.body.user.statusSlug).toEqual(expect.any(String));
  });

  it('rejects invalid input with per-field details', async () => {
    const res = await request(application)
      .post('/api/auth/register')
      .send({ name: 'A', email: 'not-an-email', password: 'short' });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['name', 'email', 'password']));
  });

  it('rejects a duplicate email with 409', async () => {
    const first = await registerUser(application);
    const res = await request(application).post('/api/auth/register').send(first.credentials);
    expect(res.status).toBe(409);
  });
});

describe('POST /api/auth/login', () => {
  it('logs in with correct credentials', async () => {
    const { credentials } = await registerUser(application);
    const res = await request(application)
      .post('/api/auth/login')
      .send({ email: credentials.email, password: credentials.password });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
  });

  it('returns the same 401 for a wrong password and an unknown email', async () => {
    const { credentials } = await registerUser(application);
    const wrongPassword = await request(application)
      .post('/api/auth/login')
      .send({ email: credentials.email, password: 'wrong-password' });
    const unknownEmail = await request(application)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'password123' });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.message).toBe(unknownEmail.body.error.message);
  });
});

describe('auth middleware', () => {
  it('blocks requests without a token', async () => {
    const res = await request(application).get('/api/monitors');
    expect(res.status).toBe(401);
  });

  it('blocks requests with a bad token', async () => {
    const res = await request(application).get('/api/monitors').set(bearer('garbage'));
    expect(res.status).toBe(401);
  });

  it('GET /auth/me returns the current user', async () => {
    const { token, user } = await registerUser(application);
    const res = await request(application).get('/api/auth/me').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(user.email);
  });
});
