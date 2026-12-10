import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateIf,
  validateSync,
} from 'class-validator';

export enum Environment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

// Read the raw value: implicit conversion would turn the string "false" into true.
const toBoolean = ({
  obj,
  key,
}: {
  obj: Record<string, unknown>;
  key: string;
}) =>
  obj[key] === undefined ? undefined : obj[key] === true || obj[key] === 'true';

/**
 * Schema for every environment variable the application reads.
 * The app refuses to boot if a required value is missing or malformed,
 * instead of failing later at runtime (or silently using insecure defaults).
 */
export class EnvironmentVariables {
  @IsEnum(Environment)
  NODE_ENV: Environment = Environment.Development;

  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  /** Comma-separated list of allowed origins. Empty = same-origin only. */
  @IsString()
  @IsOptional()
  CORS_ORIGINS?: string;

  @Transform(toBoolean)
  @IsBoolean()
  SWAGGER_ENABLED: boolean = true;

  // ---------- Auth ----------
  @IsString()
  @MinLength(32)
  JWT_SECRET: string;

  @IsString()
  @MinLength(32)
  JWT_REFRESH_SECRET: string;

  @IsString()
  JWT_ACCESS_EXPIRES_IN: string = '15m';

  @IsString()
  JWT_REFRESH_EXPIRES_IN: string = '7d';

  // ---------- Rate limiting ----------
  @IsInt()
  @Min(1)
  THROTTLE_TTL_MS: number = 60_000;

  @IsInt()
  @Min(1)
  THROTTLE_LIMIT: number = 100;

  // ---------- Database (production: connection URLs) ----------
  @ValidateIf(
    (env: EnvironmentVariables) => env.NODE_ENV === Environment.Production,
  )
  @IsString()
  @IsNotEmpty()
  DATABASE_URL_MASTER?: string;

  /** Optional read replica. */
  @IsString()
  @IsOptional()
  DATABASE_URL_SLAVE?: string;

  // ---------- Database (non-production: discrete settings) ----------
  @ValidateIf(
    (env: EnvironmentVariables) => env.NODE_ENV !== Environment.Production,
  )
  @IsString()
  @IsNotEmpty()
  DB_HOST?: string;

  @IsInt()
  @IsOptional()
  DB_PORT?: number = 5432;

  /** Optional read-replica port on DB_HOST. */
  @IsInt()
  @IsOptional()
  DB_SLAVE_PORT?: number;

  @ValidateIf(
    (env: EnvironmentVariables) => env.NODE_ENV !== Environment.Production,
  )
  @IsString()
  @IsNotEmpty()
  DB_USERNAME?: string;

  @ValidateIf(
    (env: EnvironmentVariables) => env.NODE_ENV !== Environment.Production,
  )
  @IsString()
  DB_PASSWORD?: string;

  @ValidateIf(
    (env: EnvironmentVariables) => env.NODE_ENV !== Environment.Production,
  )
  @IsString()
  @IsNotEmpty()
  DB_NAME?: string;

  // ---------- Cloudinary ----------
  @IsString()
  @IsNotEmpty()
  CLOUDINARY_CLOUD_NAME: string;

  @IsString()
  @IsNotEmpty()
  CLOUDINARY_API_KEY: string;

  @IsString()
  @IsNotEmpty()
  CLOUDINARY_API_SECRET: string;

  /** Lifetime of the signed PDF preview/download links. */
  @IsInt()
  @Min(60)
  @Max(7 * 24 * 3600)
  PDF_URL_TTL_SECONDS: number = 3600;

  /** Per-attempt timeout for PDF uploads (failed attempts are retried). */
  @IsInt()
  @Min(1000)
  @Max(120_000)
  CLOUDINARY_UPLOAD_TIMEOUT_MS: number = 20_000;
}

export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validated, { skipMissingProperties: false });

  if (errors.length > 0) {
    const details = errors
      .map(
        (e) =>
          `  - ${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`,
      )
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  if (validated.JWT_SECRET === validated.JWT_REFRESH_SECRET) {
    throw new Error(
      'Invalid environment configuration: JWT_SECRET and JWT_REFRESH_SECRET must differ',
    );
  }

  return validated;
}
