import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const SWAGGER_PATH = 'api/docs';

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Invoice Builder API')
    .setDescription(
      'Invoice generation API with authentication, client management, and PDF export',
    )
    .setVersion('1.0.0')
    .addTag('Auth', 'Authentication and profile management')
    .addTag('Clients', 'Client/recipient management')
    .addTag('Invoices', 'Invoice creation and management')
    .addTag('Health', 'Liveness and readiness probes')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'jwt',
    )
    .build();

  SwaggerModule.setup(
    SWAGGER_PATH,
    app,
    () => SwaggerModule.createDocument(app, config),
    {
      swaggerOptions: {
        persistAuthorization: true,
        tagsSorter: 'alpha',
        operationsSorter: 'method',
      },
      customCss: '.topbar { display: none }',
    },
  );
}
