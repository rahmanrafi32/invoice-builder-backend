/**
 * HTTP-level tests: real controllers, global guards, pipes, interceptors,
 * exception filter and JWT/Passport strategies. Only persistence is mocked,
 * so no database is needed.
 */
import { Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import type { App } from 'supertest/types';
import { GLOBAL_PROVIDERS } from '../src/app.providers';
import { configureApp } from '../src/app.setup';
import { validateEnv } from '../src/config/env.validation';
import { AuthModule } from '../src/auth/auth.module';
import { ClientsModule } from '../src/clients/clients.module';
import { InvoicesModule } from '../src/invoices/invoices.module';
import { UsersService } from '../src/users/users.service';
import { ClientsService } from '../src/clients/clients.service';
import { InvoicesService } from '../src/invoices/invoices.service';
import { User } from '../src/users/entities/user.entity';
import { Client } from '../src/clients/entities/client.entity';
import { Invoice } from '../src/invoices/entities/invoice.entity';
import { IdempotencyKey } from '../src/idempotency/idempotency-key.entity';
import { IdempotencyService } from '../src/idempotency/idempotency.service';

const env = {
  NODE_ENV: 'test',
  JWT_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
  DB_HOST: 'localhost',
  DB_USERNAME: 'test',
  DB_PASSWORD: 'test',
  DB_NAME: 'test',
  CLOUDINARY_CLOUD_NAME: 'test',
  CLOUDINARY_API_KEY: 'test',
  CLOUDINARY_API_SECRET: 'test',
  CORS_ORIGINS: 'http://localhost:5173',
};

describe('HTTP API (e2e)', () => {
  let app: NestExpressApplication;
  let http: App;
  let token: string;

  const passwordHash = bcrypt.hashSync('SecurePass123!', 4);
  const user = Object.assign(new User(), {
    id: '0b6f6a4e-3f1d-4c55-9c3a-2f2b1f6f7a10',
    email: 'john@example.com',
    name: 'John',
    isActive: true,
    // Simulates a hash accidentally loaded onto the entity: must never be serialized.
    password: passwordHash,
    refreshToken: 'stored-hash',
  });

  const users = {
    findActiveById: jest.fn().mockResolvedValue(user),
    findByEmailWithPassword: jest.fn(),
    setRefreshToken: jest.fn(),
    updateProfile: jest.fn().mockResolvedValue(user),
  };
  const clients = {
    findAll: jest.fn().mockResolvedValue({
      data: [],
      total: 0,
      page: 1,
      limit: 10,
      totalPages: 0,
    }),
  };
  const invoices = {
    findAll: jest.fn().mockResolvedValue({
      data: [],
      total: 0,
      page: 1,
      limit: 10,
      totalPages: 0,
    }),
    create: jest.fn().mockResolvedValue({ id: 'x' }),
    markPaid: jest.fn().mockResolvedValue({ id: 'x' }),
    markUnpaid: jest.fn().mockResolvedValue({ id: 'x' }),
  };

  const idempotency = {
    claim: jest.fn().mockResolvedValue({ kind: 'claimed', id: 'k1' }),
    complete: jest.fn(),
    release: jest.fn(),
  };

  beforeAll(async () => {
    Logger.overrideLogger(false);
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validate: () => validateEnv(env),
        }),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }]),
        AuthModule,
        ClientsModule,
        InvoicesModule,
      ],
      providers: GLOBAL_PROVIDERS,
    })
      .overrideProvider(getRepositoryToken(User))
      .useValue({})
      .overrideProvider(getRepositoryToken(Client))
      .useValue({})
      .overrideProvider(getRepositoryToken(Invoice))
      .useValue({})
      .overrideProvider(getRepositoryToken(IdempotencyKey))
      .useValue({})
      .overrideProvider(IdempotencyService)
      .useValue(idempotency)
      .overrideProvider(UsersService)
      .useValue(users)
      .overrideProvider(ClientsService)
      .useValue(clients)
      .overrideProvider(InvoicesService)
      .useValue(invoices)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as App;
    token = moduleRef.get(JwtService).sign({ sub: user.id, email: user.email });
  });

  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  const auth = () => ({ Authorization: `Bearer ${token}` });

  describe('authentication', () => {
    it('rejects protected routes without a token, with a consistent error body', async () => {
      const res = await request(http).get('/clients').expect(401);
      expect(res.body).toMatchObject({
        statusCode: 401,
        message: 'Unauthorized',
        error: 'Unauthorized',
        path: '/clients',
      });
      expect(res.body.timestamp).toBeDefined();
    });

    it('rejects an invalid token', () =>
      request(http)
        .get('/clients')
        .set('Authorization', 'Bearer nope')
        .expect(401));

    it('logs in with valid credentials (200) without leaking secrets', async () => {
      users.findByEmailWithPassword.mockResolvedValue({
        ...user,
        password: passwordHash,
      });
      const res = await request(http)
        .post('/auth/login')
        .send({ email: user.email, password: 'SecurePass123!' })
        .expect(200);

      expect(res.body.access_token).toBeDefined();
      expect(res.body.refresh_token).toBeDefined();
      expect(res.body.user.email).toBe(user.email);
      expect(res.body.user).not.toHaveProperty('password');
      expect(res.body.user).not.toHaveProperty('refreshToken');
    });

    it('rejects invalid credentials with 401', async () => {
      users.findByEmailWithPassword.mockResolvedValue(null);
      await request(http)
        .post('/auth/login')
        .send({ email: user.email, password: 'wrong' })
        .expect(401);
    });

    it('validates the refresh body', () =>
      request(http)
        .post('/auth/refresh')
        .send({ refresh_token: 'not-a-jwt' })
        .expect(400));
  });

  describe('serialization', () => {
    it('never returns password or refresh token hashes', async () => {
      const res = await request(http)
        .get('/auth/profile')
        .set(auth())
        .expect(200);
      expect(res.body.email).toBe(user.email);
      expect(res.body).not.toHaveProperty('password');
      expect(res.body).not.toHaveProperty('refreshToken');
    });
  });

  describe('validation', () => {
    it('strips email/password from profile updates', async () => {
      await request(http)
        .put('/auth/profile')
        .set(auth())
        .send({ name: 'Jane', email: 'hacker@x.com', password: 'x' })
        .expect(200);
      expect(users.updateProfile).toHaveBeenCalledWith(user.id, {
        name: 'Jane',
      });
    });

    it('converts and bounds pagination params', async () => {
      await request(http)
        .get('/clients?page=2&limit=5&search=%20acme%20')
        .set(auth())
        .expect(200);
      const query = clients.findAll.mock.calls[0][1];
      expect(query).toMatchObject({
        page: 2,
        limit: 5,
        search: 'acme',
        skip: 5,
      });

      await request(http).get('/clients?limit=1000').set(auth()).expect(400);
      await request(http).get('/clients?page=0').set(auth()).expect(400);
    });

    it('accepts the empty filters the frontend sends', async () => {
      await request(http)
        .get('/invoices?page=1&limit=10&month=')
        .set(auth())
        .expect(200);
      await request(http)
        .get('/invoices?month=2025-04')
        .set(auth())
        .expect(200);
      expect(invoices.findAll.mock.calls[1][1]).toMatchObject({
        month: '2025-04',
      });
    });

    it('rejects malformed ids and payloads', async () => {
      await request(http).get('/invoices/not-a-uuid').set(auth()).expect(400);
      await request(http)
        .post('/invoices')
        .set(auth())
        .send({ clientId: user.id, amount: -5, month: 'April' })
        .expect(400);
    });

    it('accepts a valid invoice payload', async () => {
      await request(http)
        .post('/invoices')
        .set(auth())
        .send({ clientId: user.id, amount: 5000, month: '2025-04' })
        .expect(201);
      expect(invoices.create).toHaveBeenCalledWith(
        expect.objectContaining({ id: user.id }),
        expect.objectContaining({ amount: 5000, month: '2025-04' }),
      );
    });
  });

  describe('payment', () => {
    const paymentUrl = `/invoices/${user.id}/payment`;

    it('marks paid with a payment advice sent as multipart/form-data', async () => {
      await request(http)
        .post(paymentUrl)
        .set(auth())
        .attach('paymentAdvice', Buffer.from('%PDF-1.7'), 'advice.pdf')
        .expect(200);
      expect(invoices.markPaid).toHaveBeenCalledWith(
        user.id,
        user.id,
        undefined,
        expect.objectContaining({ buffer: Buffer.from('%PDF-1.7'), size: 8 }),
      );
    });

    it('marks paid without a payment advice', async () => {
      await request(http).post(paymentUrl).set(auth()).expect(200);
      expect(invoices.markPaid).toHaveBeenCalledWith(
        user.id,
        user.id,
        undefined,
        undefined,
      );
    });

    it('passes the payment date sent as a form field', async () => {
      await request(http)
        .post(paymentUrl)
        .set(auth())
        .field('paidAt', '2026-12-01')
        .attach('paymentAdvice', Buffer.from('%PDF-1.7'), 'advice.pdf')
        .expect(200);
      expect(invoices.markPaid).toHaveBeenCalledWith(
        user.id,
        user.id,
        '2026-12-01',
        expect.objectContaining({ size: 8 }),
      );
    });

    it('rejects files over 10 MB, malformed dates and extra form fields', async () => {
      await request(http)
        .post(paymentUrl)
        .set(auth())
        .attach('paymentAdvice', Buffer.alloc(10 * 1024 * 1024 + 1), 'big.pdf')
        .expect(413);
      await request(http)
        .post(paymentUrl)
        .set(auth())
        .attach('other', Buffer.from('%PDF-1.7'), 'advice.pdf')
        .expect(400);
      await request(http)
        .post(paymentUrl)
        .set(auth())
        .field('paidAt', '14/12/2026')
        .expect(400);
      await request(http)
        .post(paymentUrl)
        .set(auth())
        .field('paidAt', '2026-12-01')
        .field('note', 'x')
        .expect(400);
      expect(invoices.markPaid).not.toHaveBeenCalled();
    });

    it('marks unpaid', async () => {
      await request(http).delete(paymentUrl).set(auth()).expect(200);
      expect(invoices.markUnpaid).toHaveBeenCalledWith(user.id, user.id);
    });
  });

  describe('idempotency', () => {
    it('replays a stored response for a repeated Idempotency-Key', async () => {
      idempotency.claim.mockResolvedValueOnce({
        kind: 'replay',
        body: { id: 'existing-invoice' },
      });

      const res = await request(http)
        .post('/invoices')
        .set(auth())
        .set('Idempotency-Key', 'b6a7c0f2-1d6e-4f7e-9a51-0c2d3e4f5a6b')
        .send({ clientId: user.id, amount: 5000, month: '2025-04' })
        .expect(201);

      expect(res.body).toEqual({ id: 'existing-invoice' });
      expect(res.headers['idempotent-replayed']).toBe('true');
      expect(invoices.create).not.toHaveBeenCalled();
    });

    it('releases the key when the request fails validation', async () => {
      await request(http)
        .post('/invoices')
        .set(auth())
        .set('Idempotency-Key', 'k-invalid-payload')
        .send({ amount: -1 })
        .expect(400);
      // The key was claimed by the interceptor, then released because the request failed.
      expect(idempotency.release).toHaveBeenCalledWith('k1');
    });
  });

  describe('security headers', () => {
    it('sets helmet headers and CORS for allowed origins', async () => {
      const res = await request(http)
        .get('/clients')
        .set(auth())
        .set('Origin', 'http://localhost:5173')
        .expect(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['access-control-allow-origin']).toBe(
        'http://localhost:5173',
      );
    });
  });
});
