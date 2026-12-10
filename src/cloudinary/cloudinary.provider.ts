import { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import { EnvironmentVariables } from '../config/env.validation';

export const CLOUDINARY = Symbol('CLOUDINARY');
export type CloudinaryClient = typeof cloudinary;

/** Configured Cloudinary SDK, injectable with `@Inject(CLOUDINARY)`. */
export const CloudinaryProvider: Provider<CloudinaryClient> = {
  provide: CLOUDINARY,
  inject: [ConfigService],
  useFactory: (config: ConfigService<EnvironmentVariables, true>) => {
    cloudinary.config({
      cloud_name: config.get('CLOUDINARY_CLOUD_NAME', { infer: true }),
      api_key: config.get('CLOUDINARY_API_KEY', { infer: true }),
      api_secret: config.get('CLOUDINARY_API_SECRET', { infer: true }),
      secure: true,
    });
    return cloudinary;
  },
};
