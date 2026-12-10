/**
 * Integration tests against a real PostgreSQL database: migrations (up and
 * down), SQL, transactions, locking and constraints. Only Cloudinary's network
 * calls are replaced (the real CloudinaryService, retry and link signing run).
 *
 * Requires an empty database; configure with TEST_DB_HOST / TEST_DB_PORT /
 * TEST_DB_USERNAME / TEST_DB_PASSWORD / TEST_DB_NAME.
 */
import { Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinarySdk } from 'cloudinary';
import { join } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { GLOBAL_PROVIDERS } from '../../src/app.providers';
import { configureApp } from '../../src/app.setup';
import { validateEnv } from '../../src/config/env.validation';
import { databaseConfigFactory } from '../../src/config/database.config';
import { AuthModule } from '../../src/auth/auth.module';
import { UsersModule } from '../../src/users/users.module';
import { ClientsModule } from '../../src/clients/clients.module';
import { InvoicesModule } from '../../src/invoices/invoices.module';
import { HealthModule } from '../../src/health/health.module';
import { CLOUDINARY } from '../../src/cloudinary/cloudinary.provider';

const db = {
  host: process.env.TEST_DB_HOST ?? 'localhost',
  port: Number(process.env.TEST_DB_PORT ?? 5432),
  username: process.env.TEST_DB_USERNAME ?? 'postgres',
  password: process.env.TEST_DB_PASSWORD ?? 'postgres',
  database: process.env.TEST_DB_NAME ?? 'invoice_test',
};

const env = {
  NODE_ENV: 'test',
  JWT_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
  DB_HOST: db.host,
  DB_PORT: String(db.port),
  DB_USERNAME: db.username,
  DB_PASSWORD: db.password,
  DB_NAME: db.database,
  CLOUDINARY_CLOUD_NAME: 'test-cloud',
  CLOUDINARY_API_KEY: 'test-key',
  CLOUDINARY_API_SECRET: 'test-secret',
};

/** Cloudinary SDK with its network calls replaced by an in-memory store. */
function fakeCloudinary() {
  cloudinarySdk.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  const files = new Map<string, { buffer: Buffer; type: string }>();
  const failures: { http_code: number; message: string }[] = [];
  const uploads: Record<string, unknown>[] = [];
  return {
    files,
    failures,
    uploads,
    url: cloudinarySdk.url.bind(cloudinarySdk),
    utils: cloudinarySdk.utils,
    uploader: {
      upload_stream: (
        options: Record<string, string>,
        callback: (error?: unknown, result?: unknown) => void,
      ) => ({
        end: (buffer: Buffer) => {
          uploads.push(options);
          const failure = failures.shift();
          if (failure) return callback(failure);
          const publicId = `${options.folder}/${options.public_id}.${options.format}`;
          files.set(publicId, { buffer, type: options.type });
          callback(undefined, { public_id: publicId });
        },
      }),
      destroy: (publicId: string) =>
        Promise.resolve({
          result: files.delete(publicId) ? 'ok' : 'not found',
        }),
    },
  };
}

describe('API against PostgreSQL (integration)', () => {
  let app: NestExpressApplication;
  let http: App;
  let dataSource: DataSource;
  const cloudinary = fakeCloudinary();

  const register = (email: string) =>
    request(http).post('/auth/register').send({
      email,
      password: 'SecurePass123!',
      name: 'Test User',
      senderName: 'রহমান এন্টারপ্রাইজ',
      senderEmail: email,
      senderAddress: '12 Gulshan Ave, Dhaka',
      bankName: 'Test Bank',
      accountNumber: '123456789',
      accountHolderName: 'Test User',
      defaultCurrency: 'BDT',
    });

  beforeAll(async () => {
    Logger.overrideLogger(['error']);

    // Fresh schema, then every migration up, down and up again.
    const migrator = new DataSource({
      type: 'postgres',
      ...db,
      migrations: [join(__dirname, '../../src/database/migrations/*.ts')],
    });
    await migrator.initialize();
    await migrator.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    const applied = await migrator.runMigrations();
    expect(applied.length).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < applied.length; i++) await migrator.undoLastMigration();
    await migrator.runMigrations();
    await migrator.destroy();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validate: () => validateEnv(env),
        }),
        TypeOrmModule.forRootAsync({
          inject: [ConfigService],
          useFactory: databaseConfigFactory,
        }),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10_000 }]),
        AuthModule,
        UsersModule,
        ClientsModule,
        InvoicesModule,
        HealthModule,
      ],
      providers: GLOBAL_PROVIDERS,
    })
      .overrideProvider(CLOUDINARY)
      .useValue(cloudinary)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as App;
    dataSource = moduleRef.get(DataSource);
  });

  afterAll(() => app?.close());

  let tokenA: string;
  let tokenB: string;
  let refreshA: string;
  let clientA: string;
  const asA = () => ({ Authorization: `Bearer ${tokenA}` });
  const asB = () => ({ Authorization: `Bearer ${tokenB}` });
  const createInvoice = (
    headers: Record<string, string>,
    body: object,
    key?: string,
  ) => {
    const req = request(http).post('/invoices').set(headers);
    if (key) req.set('Idempotency-Key', key);
    return req.send(body);
  };

  it('reports readiness with the database up', async () => {
    const res = await request(http).get('/health/ready').expect(200);
    expect(res.body.info.database.status).toBe('up');
  });

  describe('auth', () => {
    it('registers users and rejects duplicates (case-insensitive)', async () => {
      const a = await register('alice@example.com').expect(201);
      const b = await register('bob@example.com').expect(201);
      tokenA = a.body.access_token;
      refreshA = a.body.refresh_token;
      tokenB = b.body.access_token;

      expect(a.body.user).not.toHaveProperty('password');
      await register('ALICE@example.com').expect(409);
    });

    it('rotates refresh tokens and rejects the old one', async () => {
      const res = await request(http)
        .post('/auth/refresh')
        .send({ refresh_token: refreshA })
        .expect(200);
      await request(http)
        .post('/auth/refresh')
        .send({ refresh_token: refreshA })
        .expect(401);
      refreshA = res.body.refresh_token;
      tokenA = res.body.access_token;
    });

    it('never stores or returns secrets in plain form', async () => {
      const [row] = await dataSource.query(
        `SELECT "password", "refreshToken" FROM "user" WHERE "email" = 'alice@example.com'`,
      );
      expect(row.password).toMatch(/^\$2b\$/);
      expect(row.refreshToken).toMatch(/^[0-9a-f]{64}$/);

      const profile = await request(http)
        .get('/auth/profile')
        .set(asA())
        .expect(200);
      expect(profile.body).not.toHaveProperty('password');
      expect(profile.body).not.toHaveProperty('refreshToken');
    });
  });

  describe('clients', () => {
    it('creates and scopes clients per user', async () => {
      const res = await request(http)
        .post('/clients')
        .set(asA())
        .send({
          name: 'শ্রীমঙ্গল টি এস্টেট',
          email: 'tea@example.com',
          address: 'Sylhet',
        })
        .expect(201);
      clientA = res.body.id;
      expect(res.body).not.toHaveProperty('user');

      await request(http).get(`/clients/${clientA}`).set(asB()).expect(404);
      const list = await request(http)
        .get('/clients?search=টি')
        .set(asA())
        .expect(200);
      expect(list.body.total).toBe(1);
    });
  });

  describe('invoices', () => {
    const body = () => ({
      clientId: clientA,
      amount: 1000,
      month: '2025-04',
      taxPercentage: 5,
    });
    let firstInvoiceId: string;

    it('creates an invoice with a private PDF and signed, expiring links', async () => {
      const res = await createInvoice(asA(), body()).expect(201);
      firstInvoiceId = res.body.id;

      expect(res.body).toMatchObject({
        invoiceNumber: 1,
        month: '2025-04',
        issueDate: '2025-04-30',
        dueDate: '2025-05-07',
        amount: 1000,
        taxAmount: 50,
        totalAmount: 1050,
        currency: 'BDT',
      });
      expect(res.body).not.toHaveProperty('user');
      expect(res.body).not.toHaveProperty('pdfDeliveryType');
      expect(res.body.pdfPreviewUrl).toMatch(
        /\/raw\/download\?.*type=authenticated/,
      );
      expect(res.body.pdfPreviewUrl).toMatch(/expires_at=\d+/);
      expect(res.body.pdfDownloadUrl).toMatch(/attachment=true/);
      expect(
        new Date(res.body.pdfUrlExpiresAt as string).getTime(),
      ).toBeGreaterThan(Date.now());

      const stored = cloudinary.files.get(res.body.pdfPath as string)!;
      expect(stored.type).toBe('authenticated');
      expect(stored.buffer.subarray(0, 4).toString()).toBe('%PDF');
      expect(stored.buffer.toString('latin1')).toContain('NotoSansBengali');
    });

    it('numbers invoices per user (a second user also starts at 1)', async () => {
      const client = await request(http)
        .post('/clients')
        .set(asB())
        .send({ name: 'Acme', email: 'acme@example.com', address: 'NYC' })
        .expect(201);
      const res = await createInvoice(asB(), {
        clientId: client.body.id,
        amount: 10,
        month: '2025-04',
      }).expect(201);
      expect(res.body.invoiceNumber).toBe(1);
    });

    it('allocates unique numbers under concurrent requests', async () => {
      const results = await Promise.all(
        Array.from({ length: 6 }, () => createInvoice(asA(), body())),
      );
      results.forEach((res) => expect(res.status).toBe(201));
      const numbers = results
        .map((res) => res.body.invoiceNumber as number)
        .sort((a, b) => a - b);
      expect(numbers).toEqual([2, 3, 4, 5, 6, 7]);
    });

    it('retries transient upload failures transparently', async () => {
      cloudinary.failures.push({
        http_code: 503,
        message: 'Service Unavailable',
      });
      const res = await createInvoice(asA(), body()).expect(201);
      expect(res.body.invoiceNumber).toBe(8);
    });

    it('rolls back the invoice when the PDF upload keeps failing', async () => {
      cloudinary.failures.push(
        { http_code: 503, message: 'down' },
        { http_code: 503, message: 'down' },
        { http_code: 503, message: 'down' },
      );
      await createInvoice(asA(), body()).expect(500);

      const res = await createInvoice(asA(), body()).expect(201);
      expect(res.body.invoiceNumber).toBe(9); // number 9 was released by the rollback
    });

    describe('Idempotency-Key', () => {
      const count = async () =>
        Number(
          (await dataSource.query(`SELECT COUNT(*) AS n FROM "invoice"`))[0].n,
        );

      it('returns the original invoice for a retried request', async () => {
        const before = await count();
        const first = await createInvoice(asA(), body(), 'retry-key-1').expect(
          201,
        );
        const retry = await createInvoice(asA(), body(), 'retry-key-1').expect(
          201,
        );

        expect(retry.headers['idempotent-replayed']).toBe('true');
        expect(retry.body.id).toBe(first.body.id);
        expect(retry.body.invoiceNumber).toBe(first.body.invoiceNumber);
        expect(await count()).toBe(before + 1);
      });

      it('creates only one invoice for concurrent duplicates (double click)', async () => {
        const before = await count();
        const results = await Promise.all([
          createInvoice(asA(), body(), 'double-click-1'),
          createInvoice(asA(), body(), 'double-click-1'),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual(
          expect.arrayContaining([201]),
        );
        results.forEach((r) => expect([201, 409]).toContain(r.status));
        expect(await count()).toBe(before + 1);
      });

      it('rejects a key reused with a different payload', async () => {
        await createInvoice(asA(), body(), 'reuse-key').expect(201);
        await createInvoice(
          asA(),
          { ...body(), amount: 2 },
          'reuse-key',
        ).expect(422);
      });

      it('scopes keys per user', async () => {
        const client = await request(http)
          .get('/clients')
          .set(asB())
          .expect(200);
        await createInvoice(
          asB(),
          { clientId: client.body.data[0].id, amount: 1, month: '2025-04' },
          'retry-key-1',
        ).expect(201);
      });

      it('lets the client retry with the same key after a failure', async () => {
        cloudinary.failures.push(
          { http_code: 503, message: 'down' },
          { http_code: 503, message: 'down' },
          { http_code: 503, message: 'down' },
        );
        await createInvoice(asA(), body(), 'after-failure').expect(500);
        await createInvoice(asA(), body(), 'after-failure').expect(201);
      });
    });

    it('lists with filters and pagination', async () => {
      const byClient = await request(http)
        .get(`/invoices?clientId=${clientA}&month=2025-04&limit=5&page=1`)
        .set(asA())
        .expect(200);
      expect(byClient.body.data).toHaveLength(5);
      expect(byClient.body.total).toBeGreaterThan(5);
      expect(byClient.body.data[0].clientName).toBe('শ্রীমঙ্গল টি এস্টেট');

      const none = await request(http)
        .get('/invoices?month=2024-01')
        .set(asA())
        .expect(200);
      expect(none.body.total).toBe(0);
    });

    it('keeps public links for legacy (pre-migration) PDFs', async () => {
      await dataSource.query(
        `UPDATE "invoice" SET "pdfDeliveryType" = 'upload' WHERE "id" = $1`,
        [firstInvoiceId],
      );
      const res = await request(http)
        .get(`/invoices/${firstInvoiceId}`)
        .set(asA())
        .expect(200);
      expect(res.body.pdfPreviewUrl).toMatch(
        /res\.cloudinary\.com\/test-cloud\/raw\/upload\//,
      );
      expect(res.body.pdfUrlExpiresAt).toBeNull();
    });

    it('marks paid with a private payment advice, and back to unpaid', async () => {
      const created = await createInvoice(asA(), {
        ...body(),
        month: '2026-12',
      }).expect(201);
      const paymentUrl = `/invoices/${created.body.id}/payment`;
      expect(created.body).toMatchObject({ paidAt: null, paymentAdvice: null });

      // Content decides the type, not the file name.
      await request(http)
        .post(paymentUrl)
        .set(asA())
        .attach('paymentAdvice', Buffer.from('<html>'), 'advice.pdf')
        .expect(415);

      const png = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1,
      ]);
      const before = Date.now();
      const paid = await request(http)
        .post(paymentUrl)
        .set(asA())
        .attach('paymentAdvice', png, 'advice.png')
        .expect(200);
      expect(
        new Date(paid.body.paidAt as string).getTime(),
      ).toBeGreaterThanOrEqual(before - 1000);
      const download = new URL(paid.body.paymentAdvice.downloadUrl as string);
      expect(download.searchParams.get('type')).toBe('authenticated');
      expect(download.searchParams.get('target_filename')).toBe(
        'payment_advice_December_2026.png',
      );
      expect(paid.body).not.toHaveProperty('paymentAdvicePath');

      const [row] = await dataSource.query<
        { paidAt: Date; paymentAdvicePath: string }[]
      >(`SELECT "paidAt", "paymentAdvicePath" FROM "invoice" WHERE "id" = $1`, [
        created.body.id,
      ]);
      expect(row.paidAt.toISOString()).toBe(paid.body.paidAt);
      const stored = cloudinary.files.get(row.paymentAdvicePath)!;
      expect(row.paymentAdvicePath).toMatch(/^payment-advices\/.+\.png$/);
      expect(stored).toEqual({ buffer: png, type: 'authenticated' });

      // Paid state is visible when listing, and to its owner only.
      const list = await request(http)
        .get('/invoices?month=2026-12')
        .set(asA())
        .expect(200);
      expect(list.body.data[0].paidAt).toBe(paid.body.paidAt);
      await request(http).post(paymentUrl).set(asB()).expect(404);

      await request(http).post(paymentUrl).set(asA()).expect(409);

      const unpaid = await request(http)
        .delete(paymentUrl)
        .set(asA())
        .expect(200);
      expect(unpaid.body).toMatchObject({ paidAt: null, paymentAdvice: null });
      expect(cloudinary.files.has(row.paymentAdvicePath)).toBe(false);
      await request(http).delete(paymentUrl).set(asA()).expect(409);

      // Paid without an advice; deleting the invoice removes any advice too.
      await request(http).post(paymentUrl).set(asA()).expect(200);
      await request(http)
        .delete(`/invoices/${created.body.id}`)
        .set(asA())
        .expect(200);
    });

    it('deletes the invoice and its PDF', async () => {
      const created = await createInvoice(asA(), body()).expect(201);
      expect(cloudinary.files.has(created.body.pdfPath as string)).toBe(true);

      await request(http)
        .delete(`/invoices/${created.body.id}`)
        .set(asA())
        .expect(200);
      expect(cloudinary.files.has(created.body.pdfPath as string)).toBe(false);
      await request(http)
        .get(`/invoices/${created.body.id}`)
        .set(asA())
        .expect(404);
    });

    it('cannot invoice an archived client', async () => {
      await request(http).delete(`/clients/${clientA}`).set(asA()).expect(200);
      await createInvoice(asA(), body()).expect(404);
    });
  });

  describe('change password', () => {
    it('requires the current password and revokes the refresh token', async () => {
      await request(http)
        .patch('/auth/password')
        .set(asA())
        .send({ currentPassword: 'wrong', newPassword: 'NewSecure456!' })
        .expect(401);
      await request(http)
        .patch('/auth/password')
        .set(asA())
        .send({
          currentPassword: 'SecurePass123!',
          newPassword: 'NewSecure456!',
        })
        .expect(200);

      await request(http)
        .post('/auth/refresh')
        .send({ refresh_token: refreshA })
        .expect(401);
      await request(http)
        .post('/auth/login')
        .send({ email: 'alice@example.com', password: 'SecurePass123!' })
        .expect(401);
      await request(http)
        .post('/auth/login')
        .send({ email: 'Alice@Example.com', password: 'NewSecure456!' })
        .expect(200);
    });
  });
});
