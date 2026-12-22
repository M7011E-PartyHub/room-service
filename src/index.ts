import express from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yamljs';
import path from 'path';
import { config } from './config';
import { redis } from './lib/redis';
import { requireAuth } from './middleware/auth';
import { roomsRouter } from './routes/rooms';

const app = express();
app.use(cors());
app.use(express.json());

// Liveness/readiness för K3s
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'room-service' });
});

app.get('/ready', async (_req, res) => {
  try {
    await redis.ping();
    res.json({ status: 'ok', service: 'room-service' });
  } catch (err) {
    console.error('Readiness check failed:', err);
    res.status(503).json({ status: 'error', redis: 'unreachable' });
  }
});

// Swagger docs
const swaggerDoc = YAML.load(path.join(__dirname, '../openapi.yaml'));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDoc));

// Temp test-route to verify Stage 1 auth. 
app.get('/api/rooms/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.use('/api/rooms', roomsRouter);

app.listen(config.port, () => {
  console.log(`room-service listening on port ${config.port}`);
});