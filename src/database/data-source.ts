/**
 * DataSource used by the TypeORM CLI (migrations only).
 * The running application configures TypeORM through `src/config/database.config.ts`.
 */
import 'reflect-metadata';
import { config } from 'dotenv';
import { DataSource } from 'typeorm';
import { resolveDbCredentials } from '../config/database.config';
import type { EnvironmentVariables } from '../config/env.validation';

config();

const env = {
  get<K extends keyof EnvironmentVariables>(key: K): EnvironmentVariables[K] {
    const raw = process.env[key];
    const numeric = ['DB_PORT', 'DB_SLAVE_PORT'];
    return (
      numeric.includes(key) && raw ? Number(raw) : raw
    ) as EnvironmentVariables[K];
  },
};

// Migrations always run against the primary; the replica is never used here.
const { master } = resolveDbCredentials(env);

export default new DataSource({
  type: 'postgres',
  ...master,
  entities: [__dirname + '/../**/*.entity{.ts,.js}'],
  migrations: [__dirname + '/migrations/*{.ts,.js}'],
  synchronize: false,
  logging: ['error', 'migration'],
});
