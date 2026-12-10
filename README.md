<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

<h1 align="center">Invoice Builder Backend</h1>

<p align="center">
  <strong>A professional, scalable, and secure API for generating, managing, and storing invoices with advanced features including PDF generation, cloud storage, and real-time monitoring.</strong>
</p>

<p align="center">
  Built with <a href="http://nestjs.com/" target="_blank"><strong>NestJS</strong></a> • TypeScript • PostgreSQL • Docker
</p>

---

## 📋 Table of Contents

- [Features](#features)
- [Technology Stack](#technology-stack)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Running the Application](#running-the-application)
- [API Documentation](#api-documentation)
- [Database Migrations](#database-migrations)
- [Testing](#testing)
- [Project Structure](#project-structure)
- [Core Modules](#core-modules)
- [Monitoring & Observability](#monitoring--observability)
- [Development](#development)
- [Deployment](#deployment)
- [Error Handling](#error-handling)
- [Security Considerations](#security-considerations)
- [Contributing](#contributing)
- [License](#license)

---

## ✨ Features

### 🔐 Authentication & Authorization
- **JWT-based Authentication** - Secure token-based authentication with Passport.js
- **Local Strategy** - Username/password login with bcrypt password hashing
- **JWT Strategy** - Stateless request authentication using JWT tokens
- **Role-Based Access Control** - Protect routes with authentication guards
- **Secure Password Storage** - Industry-standard bcrypt hashing (salting rounds: 10)
- **Refresh Token Support** - Long-lived sessions with refresh token mechanism
- **User Profile Management** - Customizable user profiles and settings

### 📄 Invoice Management
- **Create Invoices** - Generate professional invoices with auto-incrementing invoice numbers
- **List Invoices** - Paginated invoice listing with search and filter capabilities
- **Search & Filter** - Find invoices by client name or filter by month
- **Retrieve Invoice Details** - Get comprehensive invoice information
- **Delete Invoices** - Remove invoices and associated PDF files from cloud storage
- **Auto-Generated Invoice Numbers** - Customizable invoice prefix (e.g., INV, INVOICE)
- **Payment Terms** - Configurable payment terms in days
- **Multi-Currency Support** - Default currency configuration per user (USD, EUR, etc.)

### 👥 Client Management
- **Create Clients** - Add and manage client information
- **List Clients** - View all clients with pagination support
- **Update Clients** - Modify client details
- **Delete Clients** - Remove clients from the system
- **Client Contact Information** - Store email, phone, and address details

### 📑 PDF Generation & Management
- **Automatic PDF Generation** - pdfmake 0.3 with embedded fonts (Latin, Cyrillic, Greek, plus
  Bengali, Devanagari and Thai via Noto Sans fallback)
- **Private Storage** - PDFs are stored in Cloudinary as `authenticated` files: they cannot be
  opened through a public URL
- **Signed, Expiring Links** - preview and download links are signed and expire
  (`PDF_URL_TTL_SECONDS`, default 1 hour); the API returns `pdfUrlExpiresAt`
- **Resilient Uploads** - per-request timeout and automatic retry with backoff on transient errors
- **Automatic Cleanup** - Delete PDFs from Cloudinary when invoices are removed

### 💾 Database Features
- **PostgreSQL 16** - Robust relational database
- **Database Replication** - Master-replica setup for high availability
- **TypeORM Integration** - Type-safe database operations
- **Database Migrations** - Version-controlled database schema changes
- **Connection Pooling** - Optimized database connections

### 📊 Monitoring & Observability
- **Prometheus Integration** - Metrics collection and monitoring
- **Grafana Dashboards** - Visual monitoring and alerting
- **Health Checks** - Application health monitoring endpoints
- **Performance Metrics** - Track request latency and throughput

### 🐳 Infrastructure
- **Docker Support** - Containerized application and services
- **Docker Compose** - Multi-container orchestration (PostgreSQL, Prometheus, Grafana)
- **Environment Configuration** - Flexible configuration management with .env support
- **Network Isolation** - Secure container networking

### 📚 API Documentation
- **Swagger/OpenAPI** - Interactive API documentation
- **Auto-generated Endpoints** - Swagger UI with all endpoints documented
- **Request/Response Examples** - Detailed API schemas with examples
- **Authentication Documentation** - Bearer token setup guide

### ✅ Quality Assurance
- **Jest Testing Framework** - Unit and integration testing
- **E2E Testing** - End-to-end test support
- **Test Coverage Reports** - Comprehensive coverage analysis
- **ESLint & Prettier** - Code quality and formatting

---

## 🛠 Technology Stack

| Category | Technology |
|----------|-----------|
| **Runtime** | Node.js |
| **Framework** | NestJS 11.x |
| **Language** | TypeScript 5.x |
| **Database** | PostgreSQL 16 |
| **ORM** | TypeORM 0.3.x |
| **Authentication** | Passport.js, JWT |
| **PDF Generation** | PDFMake |
| **Cloud Storage** | Cloudinary |
| **API Documentation** | Swagger/OpenAPI 3.0 |
| **Validation** | class-validator, class-transformer |
| **Password Hashing** | bcrypt |
| **Monitoring** | Prometheus, Grafana |
| **Testing** | Jest, Supertest |
| **Code Quality** | ESLint, Prettier |
| **Container** | Docker, Docker Compose |
| **Environment** | dotenv |

---

## 📋 Prerequisites

Before you begin, ensure you have the following installed:

- **Node.js** (v22.12 or higher; needed by pdfmake 0.3's ES-module dependencies)
- **npm** (v9.0.0 or higher)
- **Docker** & **Docker Compose** (for containerized setup)
- **PostgreSQL** (v16 - can also use Docker)
- **Git**

---

## 🚀 Installation

### Option 1: Local Setup

```bash
# Clone the repository
git clone https://github.com/yourusername/invoice-builder-backend.git
cd invoice-builder-backend

# Install dependencies
npm install
```

### Option 2: Docker Setup (Recommended)

```bash
# Ensure Docker and Docker Compose are installed
cp .env.example .env   # then set DB_PASSWORD and DB_REPLICATION_PASSWORD
docker compose up -d
```

This starts, bound to `127.0.0.1` only:
- PostgreSQL 16 primary (`DB_PORT`, default 5432)
- PostgreSQL 16 streaming read replica (`DB_SLAVE_PORT`, default 5433)

Credentials come from `.env`; the database config lives in `postgres/`. Init scripts
run only on a fresh volume, so after changing DB credentials run `docker compose down -v`
(this deletes local data).

---

## ⚙️ Configuration

### Environment Variables

Copy `.env.example` to `.env` and fill in the values:

```bash
cp .env.example .env
```

All variables are validated at startup (`src/config/env.validation.ts`); the app refuses to boot
if a required value is missing or malformed, so there are no insecure fallback secrets.

| Variable | Required | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | | `development` | `development` \| `production` \| `test` |
| `PORT` | | `3000` | |
| `CORS_ORIGINS` | recommended | any origin | Comma-separated allow-list |
| `SWAGGER_ENABLED` | | `true` | Serves docs at `/api/docs` |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | ✅ | | ≥ 32 chars each, must differ |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | | `15m` / `7d` | |
| `THROTTLE_TTL_MS` / `THROTTLE_LIMIT` | | `60000` / `100` | Global per-IP rate limit (auth endpoints: 10/min) |
| `DATABASE_URL_MASTER` | ✅ in production | | TLS enforced |
| `DATABASE_URL_SLAVE` | | | Optional read replica |
| `DB_HOST`, `DB_USERNAME`, `DB_PASSWORD`, `DB_NAME` | ✅ outside production | | |
| `DB_PORT` / `DB_SLAVE_PORT` | | `5432` / – | Replica is used only when `DB_SLAVE_PORT` is set |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | ✅ | | |
| `PDF_URL_TTL_SECONDS` | | `3600` | Lifetime of signed PDF links (60 s – 7 days) |
| `CLOUDINARY_UPLOAD_TIMEOUT_MS` | | `20000` | Per-attempt upload timeout (3 attempts) |

### Database Configuration

- Runtime: `src/config/database.config.ts` (entities are auto-loaded, `synchronize` is always off).
- Migrations CLI: `src/database/data-source.ts` (always targets the primary).
- When a replica is configured, TypeORM sends reads to it and writes/transactions to the primary.
  Code paths that must read their own writes (e.g. invoice numbering) run inside a transaction.

---

## 🏃 Running the Application

### Development Mode

```bash
# Watch mode - auto-reload on file changes
npm run start:dev

# Debug mode
npm run start:debug

# Regular start
npm run start
```

The application will be available at `http://localhost:3000`

### Production Mode

```bash
# Build the application
npm run build

# Run production build
npm run start:prod
```

### Using Docker

```bash
# Build Docker image
docker build -t invoice-builder-backend .

# Run container
docker run -p 3000:3000 --env-file .env invoice-builder-backend

# Or use docker-compose
docker-compose up
```

---

## 📚 API Documentation

Once the application is running, access the interactive Swagger documentation:

**URL:** `http://localhost:3000/api/docs`

The Swagger UI provides:
- Complete API endpoint documentation
- Request/response schemas
- Live API testing interface
- Authentication setup guide

---

## 💾 Database Migrations

Migrations live in `src/database/migrations/`.

```bash
# Create an empty migration
npm run migration:create -- src/database/migrations/AddSomething

# Generate a migration from entity changes
npm run migration:generate -- src/database/migrations/AddSomething

# Apply / revert / list (TypeScript sources, for development)
npm run migration:run
npm run migration:revert
npm run migration:show

# Apply compiled migrations (CI/CD, after `npm run build`)
npm run migration:run:prod
```

### One-off: make legacy PDFs private

PDFs uploaded before private storage was introduced are marked `pdfDeliveryType = 'upload'` by the
migration and keep working through their old public links. To convert them (their public URLs then
stop working), run once after deploying:

```bash
npm run build
npm run pdf:make-private -- --dry-run   # lists what would change
npm run pdf:make-private                # safe to re-run; exits 1 if any file failed
```

---

## ✅ Testing

```bash
npm test            # unit tests (services, utils, env validation, PDF rendering)
npm run test:e2e    # HTTP-level tests: real guards, pipes, interceptors, filter; mocked persistence
npm run test:cov    # coverage report in coverage/

# Integration tests against a real, EMPTY PostgreSQL (the schema is dropped and recreated):
# migrations up/down/up, transactions, row locks, idempotency, the full HTTP flow.
# Only Cloudinary's network calls are faked.
TEST_DB_HOST=localhost TEST_DB_PORT=5432 TEST_DB_USERNAME=postgres \
TEST_DB_PASSWORD=postgres TEST_DB_NAME=invoice_test npm run test:integration
```

CI (`.github/workflows/ci.yml`) runs lint, format check, type check, unit + e2e tests and the build
on every pull request, plus the integration tests against a PostgreSQL service container; the
deployment workflow runs the same gates before migrating and deploying.

---

## 📁 Project Structure

```
src/
├── main.ts                     # Bootstrap: Swagger, shutdown hooks, listen
├── app.setup.ts                # Helmet, CORS, global ValidationPipe (shared with e2e tests)
├── app.module.ts               # Root module
├── app.providers.ts            # Global guards/interceptors/filter (via DI)
├── config/
│   ├── env.validation.ts       # Typed, validated environment schema
│   ├── database.config.ts      # TypeORM options (primary + optional replica)
│   └── swagger.config.ts
├── common/
│   ├── decorators/             # @Public(), @CurrentUser()
│   ├── dto/                    # Pagination query/response, message response
│   ├── filters/                # AllExceptionsFilter (consistent error body, DB error mapping)
│   ├── interceptors/           # LoggingInterceptor
│   ├── transformers/           # NUMERIC -> number column transformer
│   └── utils/                  # SQL helpers, withRetry (exponential backoff)
├── database/
│   ├── data-source.ts          # TypeORM CLI data source
│   └── migrations/
├── auth/                       # Register, login, refresh, logout, profile, change password
│   ├── guards/                 # JwtAuthGuard (global, honours @Public), LocalAuthGuard
│   ├── strategies/             # Passport JWT + local strategies
│   ├── interfaces/             # JWT payload types
│   └── dto/
├── users/                      # User entity + UsersService (all user persistence)
├── clients/                    # Client CRUD (soft delete / archive)
├── invoices/                   # Invoice CRUD, numbering, InvoicePdfService (pdfmake),
│                               # PdfFontRegistry (per-character font fallback)
├── cloudinary/                 # Injectable Cloudinary client: private upload (retry), signed links, delete
├── idempotency/                # Idempotency-Key interceptor, @Idempotent(), key storage
├── health/                     # /health (liveness), /health/ready (DB readiness, Terminus)
├── scripts/                    # One-off operational scripts (make legacy PDFs private)
└── types/                      # Ambient typings for untyped packages
test/
├── app.e2e-spec.ts             # HTTP pipeline tests (mocked persistence)
├── integration/                # Real PostgreSQL tests (npm run test:integration)
└── esm-to-cjs.transformer.js   # Lets Jest load pdfkit's ES-module dependencies
```

### Request pipeline

1. **Helmet / CORS** (`app.setup.ts`)
2. **ThrottlerGuard** (global) – per-IP rate limiting, stricter on credential endpoints
3. **JwtAuthGuard** (global) – every route needs a Bearer token unless marked `@Public()`
4. **ValidationPipe** (global) – whitelists and transforms DTOs
5. **IdempotencyInterceptor** (`@Idempotent()` on `POST /invoices`, `POST /clients`) – see below
6. **LoggingInterceptor** + **ClassSerializerInterceptor** – request logs; `@Exclude()`d fields
   (password / refresh-token hashes) never leave the API
7. **AllExceptionsFilter** – uniform error body; unique violations become `409`, unknown errors a
   generic `500` (stack traces are logged, never returned)

---

## 🔧 Core Modules

### Auth (`/auth`)
- `POST /auth/register` (201), `POST /auth/login` (200), `POST /auth/refresh` (200), `POST /auth/logout` (200)
- `GET /auth/profile`, `PUT /auth/profile` (email and password are not changeable here)
- `PATCH /auth/password` – change password; requires the current password and revokes the refresh token
- Access tokens are short-lived JWTs. Refresh tokens are rotated on every use and stored as a
  SHA-256 digest, so a previously used refresh token is rejected.

### Clients (`/clients`)
- CRUD with pagination (`page`, `limit` ≤ 100) and name search.
- `DELETE` archives the client (soft delete) so existing invoices keep their history; archived
  clients can no longer be read, updated or invoiced.

### Invoices (`/invoices`)
- `POST` allocates the next per-user invoice number inside a transaction (row lock), renders the
  PDF and uploads it to Cloudinary. If the PDF step fails, the invoice is rolled back.
- `GET` supports `page`, `limit`, `search` (client name), `month` (`YYYY-MM`) and `clientId`.
- Responses include `taxAmount`, `totalAmount`, `clientName`, `pdfPreviewUrl`, `pdfDownloadUrl`
  and `pdfUrlExpiresAt`. The PDF links are signed and expire: fetch the invoice again for fresh
  links instead of storing them.

### Idempotency (`Idempotency-Key` header)
Creating requests (`POST /invoices`, `POST /clients`) accept an optional `Idempotency-Key` header
(1–255 printable ASCII characters; a UUID per form submission is recommended):

- The first request is processed and its response stored for 24 hours (per user and key).
- Repeating it (network retry, double click) returns the stored response with the header
  `Idempotent-Replayed: true` instead of creating a duplicate.
- While the first request is still running, a repeat gets `409`; reusing the key with a different
  payload gets `422`. If the request fails, the key is released so the client can retry it.
- Requests without the header behave as before.

### Cloudinary
- Injectable, configured client (`CLOUDINARY` token) built from `ConfigService`.
- Uploads are private (`type: authenticated`) with a timeout and up to 3 attempts (retrying only
  timeouts, network errors, 429 and 5xx). Links are generated with `private_download_url`.
- Stores the Cloudinary `public_id` in `invoice.pdfPath` and the delivery type in
  `invoice.pdfDeliveryType`; legacy public files (and legacy full URLs) are still served.

---

## 📊 Monitoring & Observability

### Prometheus Metrics

Prometheus is configured to collect application metrics:

**Access:** `http://localhost:9090`

**Default Configuration:** `prometheus/prometheus.yml`

### Grafana Dashboards

Grafana provides visual monitoring and alerting:

**Access:** `http://localhost:3000` (when using docker-compose)

**Features:**
- Real-time metrics visualization
- Request latency monitoring
- Error rate tracking
- Uptime monitoring

### Health Checks

```bash
GET /health        # liveness: the process is up
GET /health/ready  # readiness: database reachable (503 otherwise)
```

---

## 👨‍💻 Development

### Code Quality Tools

```bash
# Run ESLint
npm run lint

# Format code with Prettier
npm run format

# Build project
npm run build
```

### Debugging

**VS Code Launch Config (.vscode/launch.json):**

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "type": "node",
      "request": "launch",
      "name": "Debug",
      "program": "${workspaceFolder}/node_modules/.bin/nest",
      "args": ["start", "--debug", "--watch"],
      "console": "integratedTerminal",
      "internalConsoleOptions": "neverOpen"
    }
  ]
}
```

### Development Best Practices

1. **Use DTOs** for input validation
2. **Create migrations** for schema changes
3. **Write tests** for critical paths
4. **Use async/await** for asynchronous operations
5. **Follow NestJS conventions** for modularity
6. **Document complex logic** with comments
7. **Use guards** for authentication/authorization

---

## 🚢 Deployment

> **Azure VM (Node + systemd + Nginx, no Docker):** see [DEPLOYMENT.md](DEPLOYMENT.md). After the one-time setup, every push to `master` is tested and built in GitHub Actions and deployed to the VM; roll back with `current/scripts/release.sh rollback` on the VM.

### Preparing for Production

1. **Update environment variables** in `.env`
2. **Run database migrations**: `npm run migration:run`
3. **Build application**: `npm run build`
4. **Set NODE_ENV=production**
5. **Configure Cloudinary credentials**
6. **Set up PostgreSQL replication** (optional)

### Docker Deployment

```bash
# Build image with specific tag
docker build -t invoice-builder-backend:1.0.0 .

# Push to registry
docker push your-registry/invoice-builder-backend:1.0.0

# Run in production
docker run -d \
  --name invoice-builder \
  -p 3000:3000 \
  --env-file .env.production \
  invoice-builder-backend:1.0.0
```

### Cloud Platforms

The application can be deployed to:
- **AWS** (EC2, ECS, EKS)
- **Google Cloud** (Cloud Run, GKE)
- **Azure** (App Service, AKS)
- **DigitalOcean** (App Platform, Kubernetes)
- **Heroku**
- **Railway**
- **Render**

---

## 🔒 Security Considerations

### Authentication & Authorization
- ✅ JWT tokens with expiration
- ✅ Refresh token rotation
- ✅ bcrypt password hashing
- ✅ Bearer token validation
- ✅ Route-level guards

### Database Security
- ✅ SQL injection prevention via TypeORM
- ✅ Connection pooling
- ✅ Environmental variable configuration
- ✅ Database replication for high availability

### API Security
- ✅ CORS configuration (implement as needed)
- ✅ Rate limiting (recommended: implement)
- ✅ Input validation with class-validator
- ✅ Request/response logging
- ✅ Error handling without sensitive data exposure

### Best Practices
1. Never commit `.env` files
2. Regularly rotate JWT secrets
3. Use HTTPS in production
4. Implement rate limiting
5. Regular security audits
6. Keep dependencies updated
7. Implement request signing
8. Add API versioning

---

## ❌ Error Handling

All errors go through `AllExceptionsFilter` and share one shape:

```json
{
  "statusCode": 400,
  "message": ["month must be in YYYY-MM or YYYY-MM-DD format"],
  "error": "Bad Request",
  "path": "/invoices",
  "timestamp": "2025-05-10T10:30:00.000Z"
}
```

---

## 🛠️ Troubleshooting

### Issue: Database Connection Error
```bash
# Check PostgreSQL is running
docker-compose ps

# View container logs
docker-compose logs postgres
```

### Issue: Cloudinary Upload Failed
```bash
# Verify Cloudinary credentials in .env
# Check API key and secret
# Ensure account is active
```

### Issue: JWT Token Invalid
```bash
# Verify JWT_SECRET is set correctly
# Check token expiration
# Ensure Authorization header format: "Bearer <token>"
```

### Issue: Port Already in Use
```bash
# Find process using port 3000
lsof -i :3000

# Kill process
kill -9 <PID>
```

---

## 📞 Support & Contact

For issues, questions, or suggestions:

1. **GitHub Issues** - Report bugs and feature requests
2. **Documentation** - Check [NestJS docs](https://docs.nestjs.com)
3. **Discord** - Join [NestJS Discord](https://discord.gg/G7Qnnhy)

---

## 📄 License

This project is licensed under the MIT License - see the LICENSE file for details.

---

## 🤝 Contributing

Contributions are welcome! Please follow these steps:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit changes (`git commit -m 'Add AmazingFeature'`)
4. Push to branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

---

## 🎯 Roadmap

Planned features:
- [ ] Email notifications
- [ ] Invoice templates
- [ ] Multi-language support
- [ ] Advanced reporting
- [ ] Mobile app
- [ ] Payment gateway integration
- [ ] API rate limiting
- [ ] Webhook support
- [ ] Invoice scheduling
- [ ] Tax calculations

---

## ⭐ Show Your Support

If you find this project useful, please consider giving it a star on GitHub!

---

**Last Updated:** May 10, 2025

**Version:** 0.0.1
