# PartyHub — Room Service

Node.js + TypeScript microservice responsible for 5-letter room code generation, lobby management, and ephemeral room state stored in Redis for **PartyHub**.

## Tech Stack

- **Runtime:** Node.js 22 + TypeScript
- **State Store:** Redis (`redis:6379`)
- **Auth:** Keycloak JWKS JWT validation (RS256)
- **Gateway Route:** `/api/rooms` (via Traefik Ingress)

## Service Responsibilities

- Generate unique 5-letter room codes and manage lobby lifecycle (create, join, leave, host controls).
- Store ephemeral room and participant state in Redis.
- Expose `GET /health` for Kubernetes liveness and readiness probes.
- Expose OpenAPI / Swagger documentation and automated tests (`npm test`).

## Environment Variables

| Variable | Description | Local Default |
| :--- | :--- | :--- |
| `PORT` | HTTP server port | `3002` |
| `REDIS_URL` | Redis connection string | `redis://localhost:6379` |
| `KEYCLOAK_ISSUER` | Keycloak realm issuer URL | `http://localhost:8080/realms/partyhub` |
| `KEYCLOAK_JWKS_URL` | Keycloak JWKS endpoint | `http://localhost:8080/realms/partyhub/protocol/openid-connect/certs` |

## Local Development

Requires local Redis and Keycloak running via [`Infrastructure/deploy/local`](https://github.com/M7011E-PartyHub/Infrastructure/tree/main/deploy/local) (`docker compose up -d`).

```bash
cp .env.example .env
npm ci
npm run dev
npm test
```

## CI/CD & Deployment

Merging to `main` triggers `.github/workflows/ci.yml`, which calls `M7011E-PartyHub/Infrastructure/.github/workflows/service-ci.yml@main`:
1. Runs `npm ci` and `npm test`.
2. Builds and pushes `ghcr.io/m7011e-partyhub/room-service:<sha>`.
3. Bumps `image.tag` in `Infrastructure/values/room-service.yaml`.
4. **Argo CD** automatically syncs the release to the `partyhub` namespace on K3s.
