# NestJS Bookmarks API

A REST API for saving and managing bookmarks, built with **NestJS**, **Prisma** and **PostgreSQL**. Users sign up, log in with JWT authentication, and manage their own private list of bookmarks. The project is covered by an end-to-end test suite that runs against a real, throwaway Postgres database.

## Features

- Email and password signup and signin, with passwords hashed using **argon2**
- **JWT** authentication with Passport, with routes protected by a guard
- Authenticated users can read and edit their own profile
- Full **CRUD for bookmarks**, scoped to the logged-in user (no one can read or change another user's data)
- Request validation with `class-validator` DTOs
- Database access through **Prisma 7** with the `pg` driver adapter
- Local PostgreSQL databases for development and testing via **Docker Compose**
- **End-to-end tests** with Vitest and Pactum

## Tech stack

| Area | Tools |
| --- | --- |
| Framework | NestJS 12, Express |
| Language | TypeScript (ESM) |
| Database | PostgreSQL 13, Prisma 7, `@prisma/adapter-pg` |
| Auth | Passport, `@nestjs/jwt`, argon2 |
| Validation | class-validator, class-transformer |
| Testing | Vitest, Pactum, SWC (via `unplugin-swc`) |
| Tooling | Docker Compose, dotenv-cli, oxlint, Prettier |

## Architecture

The app is split into feature modules. Each request passes through a guard and a validation pipe before it reaches a controller, which hands off to a service that talks to the database through Prisma.

```mermaid
flowchart LR
    Client([Client]) --> Guard{{JwtGuard}}
    Guard -->|valid token| Pipe[ValidationPipe]
    Guard -->|missing or invalid| E401[401 Unauthorized]
    Pipe -->|valid body| Controller[Controller]
    Pipe -->|invalid body| E400[400 Bad Request]
    Controller --> Service[Service]
    Service --> Prisma[PrismaService]
    Prisma --> DB[(PostgreSQL)]
```

Public routes (`/auth/signup`, `/auth/signin`) skip the guard. Every other route is protected.

### Modules

```mermaid
flowchart TD
    App[AppModule] --> Auth[AuthModule]
    App --> User[UserModule]
    App --> Bookmark[BookmarkModule]
    App --> PrismaM[PrismaModule]
    Auth -.uses.-> PrismaM
    User -.uses.-> PrismaM
    Bookmark -.uses.-> PrismaM
```

## Authentication flow

Signup stores a password hash, and signin verifies it and returns a signed JWT. The client sends that token on every protected request.

```mermaid
sequenceDiagram
    actor C as Client
    participant A as AuthController
    participant S as AuthService
    participant D as PostgreSQL

    C->>A: POST /auth/signup (email, password)
    A->>S: signup(dto)
    S->>S: hash password with argon2
    S->>D: insert user (email, hash)
    D-->>S: user
    S-->>C: 201 { access_token }

    C->>A: POST /auth/signin (email, password)
    A->>S: signin(dto)
    S->>D: find user by email
    D-->>S: user
    S->>S: verify password against hash
    S-->>C: 200 { access_token }

    C->>A: GET /users/me (Authorization: Bearer token)
    Note over A: JwtGuard validates the token and attaches the user
    A-->>C: 200 user
```

## Data model

One user has many bookmarks. Deleting access is always scoped by `userId`.

```mermaid
erDiagram
    User ||--o{ Bookmark : owns
    User {
        int id PK
        string email UK
        string hash
        string firstName
        string lastName
        datetime createdAt
        datetime updatedAt
    }
    Bookmark {
        int id PK
        string title
        string description
        string link
        int userId FK
        datetime createdAt
        datetime updatedAt
    }
```

The Prisma schema behind it (the connection URL lives in `prisma.config.ts`, as Prisma 7 requires):

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}

model User {
  id        Int      @id @default(autoincrement())
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  email String @unique
  hash  String

  firstName String?
  lastName  String?

  bookmarks Bookmark[]

  @@map("users")
}

model Bookmark {
  id        Int      @id @default(autoincrement())
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  title       String
  description String?
  link        String

  userId Int
  user   User @relation(fields: [userId], references: [id])

  @@map("bookmarks")
}
```

## API endpoints

| Method | Route | Auth | Description |
| --- | --- | --- | --- |
| POST | `/auth/signup` | No | Create an account, returns an access token |
| POST | `/auth/signin` | No | Log in, returns an access token |
| GET | `/users/me` | Yes | Get the current user |
| PATCH | `/users` | Yes | Edit the current user (email, first name, last name) |
| POST | `/bookmarks` | Yes | Create a bookmark |
| GET | `/bookmarks` | Yes | List your bookmarks |
| GET | `/bookmarks/:id` | Yes | Get one of your bookmarks |
| PATCH | `/bookmarks/:id` | Yes | Edit one of your bookmarks |
| DELETE | `/bookmarks/:id` | Yes | Delete one of your bookmarks (returns 204) |

Protected routes expect the header `Authorization: Bearer <access_token>`.

### Example requests

Sign up and get a token:

```bash
curl -X POST http://localhost:3333/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"email": "vlad@example.com", "password": "Password12345$"}'
```

```json
{ "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." }
```

Create a bookmark:

```bash
curl -X POST http://localhost:3333/bookmarks \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title": "NestJS Docs", "link": "https://docs.nestjs.com"}'
```

```json
{
  "id": 1,
  "createdAt": "2026-12-08T13:00:00.000Z",
  "updatedAt": "2026-12-08T13:00:00.000Z",
  "title": "NestJS Docs",
  "description": null,
  "link": "https://docs.nestjs.com",
  "userId": 1
}
```

Edit it:

```bash
curl -X PATCH http://localhost:3333/bookmarks/1 \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"description": "The official NestJS documentation"}'
```

Validation errors return `400`, a missing or invalid token returns `401`, and touching someone else's bookmark returns `403`.

## Key code

### Validation with DTOs

```ts
export class AuthDto {
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}
```

`ValidationPipe` is registered with `whitelist: true`, so any field not declared in the DTO is stripped from the request.

### Reading the current user in a route

A custom decorator pulls the user (or one field of it) off the request:

```ts
export const GetUser = createParamDecorator(
  (data: keyof User | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest<{ user: User }>();
    return data ? request.user[data] : request.user;
  },
);
```

```ts
@UseGuards(JwtGuard)
@Controller('bookmarks')
export class BookmarkController {
  @Get()
  getBookmarks(@GetUser('id') userId: number) {
    return this.bookmarkService.getBookmarks(userId);
  }
}
```

### Ownership check

Edits and deletes confirm the bookmark belongs to the caller before touching it:

```ts
const bookmark = await this.prisma.bookmark.findUnique({
  where: { id: bookmarkId },
});

if (!bookmark || bookmark.userId !== userId)
  throw new ForbiddenException('Access to resource denied');

return this.prisma.bookmark.update({
  where: { id: bookmarkId },
  data: { ...dto },
});
```

## Project structure

```
src/
  auth/        signup, signin, JWT strategy, guard, @GetUser decorator
  user/        profile endpoints
  bookmark/    bookmark CRUD
  prisma/      PrismaService (database client and test cleanup helper)
  generated/   generated Prisma client (not committed)
prisma/
  schema.prisma
  migrations/
test/
  app.e2e-spec.ts    end-to-end tests
docker-compose.yml   dev-db and test-db containers
```

## Getting started

### Prerequisites

- Node.js 20 or newer
- Yarn
- Docker (for the local databases)

### 1. Install dependencies

```bash
yarn install
```

### 2. Configure environment variables

Create a `.env` file for development:

```
DATABASE_URL="postgresql://postgres:123@localhost:5434/nest?schema=public"
JWT_SECRET="replace-with-a-long-random-string"
```

Create a `.env.test` file for the end-to-end tests. It points at a different database on a different port:

```
DATABASE_URL="postgresql://postgres:123@localhost:5435/nest?schema=public"
JWT_SECRET="replace-with-a-long-random-string"
```

Both files are ignored by git. Never commit real credentials.

### 3. Start the database and apply migrations

```bash
yarn db:dev:restart
```

This removes any old dev container, starts a fresh one, and applies the Prisma migrations.

### 4. Generate the Prisma client

```bash
yarn prisma generate
```

### 5. Run the app

```bash
yarn start:dev
```

## Scripts

| Script | What it does |
| --- | --- |
| `yarn start:dev` | Run the app in watch mode |
| `yarn build` / `yarn start:prod` | Build and run the compiled app |
| `yarn db:dev:restart` | Recreate the dev database and apply migrations |
| `yarn db:test:restart` | Recreate the test database and apply migrations |
| `yarn prisma:test:studio` | Open Prisma Studio on the test database |
| `yarn test` | Run unit tests |
| `yarn test:e2e` | Reset the test database, then run the e2e tests in watch mode |
| `yarn lint` / `yarn format` | Lint with oxlint, format with Prettier |

## Testing

The e2e suite starts the real application and sends HTTP requests to it with Pactum. It covers:

- Signup and signin, including validation failures (missing email, missing password, no body)
- Fetching and editing the current user
- The full bookmark lifecycle: empty list, create, list, get by id, edit, delete, and a final check that the list is empty again

### How a test run works

```mermaid
flowchart TD
    A[yarn test:e2e] --> B[pretest:e2e hook]
    B --> C[db:test:restart]
    C --> D[Remove old test-db container]
    D --> E[Start fresh test-db on port 5435]
    E --> F[Apply Prisma migrations]
    F --> G[dotenv loads .env.test]
    G --> H[Vitest starts the Nest app]
    H --> I[cleanDb clears all tables]
    I --> J[Pactum sends HTTP requests]
    J --> K{All tests pass?}
    K -->|yes| L[Green run]
    K -->|no| M[Failures reported]
```

Every run starts from a clean database on its own port, so the tests never touch the development database.

### The tests share state

Pactum stores values from one response and reuses them in later requests, so each step builds on the last:

```ts
// signin: store the token
.expectStatus(200)
.stores('userAt', 'access_token')

// later tests: send the stored token
.withHeaders({ Authorization: 'Bearer $S{userAt}' })

// create bookmark: store its id
.stores('bookmarkId', 'id')

// get, edit and delete use the stored id
.get('/bookmarks/{id}')
.withPathParams('id', '$S{bookmarkId}')
```

### Vitest config for decorators

NestJS validation depends on TypeScript's emitted decorator metadata, which Vitest's default transform doesn't produce. SWC fixes that:

```ts
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: false,
  plugins: [swc.vite()],
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
  },
});
```

## How I built it

```mermaid
flowchart LR
    A[Set up Nest and Prisma] --> B[Build auth]
    B --> C[Add users module]
    C --> D[Add bookmarks CRUD]
    D --> E[Write e2e tests]
    E --> F[Document and push]
```

1. **Set up the foundation.** Started with a NestJS project, added Prisma with a `User` and `Bookmark` model (one-to-many), and ran the first migrations against a Dockerised Postgres.
2. **Built auth first.** Signup hashes the password with argon2 and stores the user. Signin verifies the hash and returns a signed JWT. A Passport JWT strategy and guard protect every other route, and a custom `@GetUser()` decorator pulls the user (or a single field like `id`) out of the request.
3. **Added users and bookmarks.** Every bookmark query is scoped by `userId`, and edits and deletes check ownership before touching the row, so users can only change their own data.
4. **Tested end to end.** I wrote the e2e tests alongside the features, so each test builds on the last.

## Lessons learned

- **Prisma 7 changed how connections work.** The `url` is no longer allowed in `schema.prisma`; it lives in `prisma.config.ts`, and the client needs a driver adapter (`@prisma/adapter-pg`) at runtime.
- **Decorator metadata needs SWC under Vitest.** Without it, `ValidationPipe` silently validated nothing and bad requests returned 500s instead of 400s.
- **Keep the test database separate.** Tests wipe tables, so they must never share a database with development. `dotenv-cli` loads `.env.test`, a separate Docker container runs on its own port, and a guard in the cleanup helper refuses to run against a non-local database.
- **Docker only reads credentials on first creation.** Changing the Postgres user or password in `docker-compose.yml` has no effect on an existing volume, so the container must be recreated with `-v`.
- **Never return password hashes.** Prisma's `omit` option keeps the hash out of responses.

## Roadmap

- Refresh tokens and logout
- Pagination and search for bookmarks
- Swagger/OpenAPI documentation
- Docker image and a CI workflow that runs the e2e suite
- Deployment with a managed Postgres such as Neon

## License

UNLICENSED. This is a learning project.
