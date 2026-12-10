import 'reflect-metadata';
import { validateEnv } from './env.validation';

const base = {
  NODE_ENV: 'development',
  JWT_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
  DB_HOST: 'localhost',
  DB_USERNAME: 'admin',
  DB_PASSWORD: 'secret',
  DB_NAME: 'invoice_db',
  CLOUDINARY_CLOUD_NAME: 'cloud',
  CLOUDINARY_API_KEY: 'key',
  CLOUDINARY_API_SECRET: 'secret',
};

describe('validateEnv', () => {
  it('applies defaults and converts types', () => {
    const env = validateEnv({ ...base, PORT: '4000', DB_PORT: '5433' });
    expect(env.PORT).toBe(4000);
    expect(env.DB_PORT).toBe(5433);
    expect(env.JWT_ACCESS_EXPIRES_IN).toBe('15m');
    expect(env.SWAGGER_ENABLED).toBe(true);
  });

  it('parses SWAGGER_ENABLED=false as false', () => {
    expect(
      validateEnv({ ...base, SWAGGER_ENABLED: 'false' }).SWAGGER_ENABLED,
    ).toBe(false);
  });

  it('rejects missing or short JWT secrets', () => {
    expect(() => validateEnv({ ...base, JWT_SECRET: undefined })).toThrow(
      /JWT_SECRET/,
    );
    expect(() => validateEnv({ ...base, JWT_SECRET: 'short' })).toThrow(
      /JWT_SECRET/,
    );
  });

  it('rejects identical access and refresh secrets', () => {
    expect(() =>
      validateEnv({ ...base, JWT_REFRESH_SECRET: base.JWT_SECRET }),
    ).toThrow(/must differ/);
  });

  it('requires DATABASE_URL_MASTER only in production', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(
      /DATABASE_URL_MASTER/,
    );
    expect(() =>
      validateEnv({
        ...base,
        NODE_ENV: 'production',
        DB_HOST: undefined,
        DATABASE_URL_MASTER: 'postgres://u:p@h/db',
      }),
    ).not.toThrow();
  });
});
