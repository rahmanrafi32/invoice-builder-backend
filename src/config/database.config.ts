import { ConfigService } from '@nestjs/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { Environment, EnvironmentVariables } from './env.validation';

type Credentials = {
  url?: string;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  database?: string;
  ssl?: boolean | { rejectUnauthorized: boolean };
};

/**
 * Resolves the primary/replica connection settings.
 * Production uses connection URLs (with TLS); other environments use discrete
 * DB_* settings. A read replica is only configured when one is provided.
 */
export function resolveDbCredentials(env: {
  get<K extends keyof EnvironmentVariables>(key: K): EnvironmentVariables[K];
}): { master: Credentials; slave?: Credentials } {
  if (env.get('NODE_ENV') === Environment.Production) {
    const ssl = { rejectUnauthorized: true };
    const slaveUrl = env.get('DATABASE_URL_SLAVE');
    return {
      master: { url: env.get('DATABASE_URL_MASTER'), ssl },
      slave: slaveUrl ? { url: slaveUrl, ssl } : undefined,
    };
  }

  const base = {
    host: env.get('DB_HOST'),
    username: env.get('DB_USERNAME'),
    password: env.get('DB_PASSWORD'),
    database: env.get('DB_NAME'),
    ssl: false,
  };
  const slavePort = env.get('DB_SLAVE_PORT');
  return {
    master: { ...base, port: env.get('DB_PORT') },
    slave: slavePort ? { ...base, port: slavePort } : undefined,
  };
}

export const databaseConfigFactory = (
  config: ConfigService<EnvironmentVariables, true>,
): TypeOrmModuleOptions => {
  const { master, slave } = resolveDbCredentials({
    get: (key) => config.get(key, { infer: true }),
  });

  return {
    type: 'postgres',
    autoLoadEntities: true,
    synchronize: false,
    migrationsRun: false,
    logging:
      config.get('NODE_ENV', { infer: true }) === Environment.Development
        ? ['error', 'warn', 'migration']
        : ['error'],
    ...(slave ? { replication: { master, slaves: [slave] } } : master),
  };
};
