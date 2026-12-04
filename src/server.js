import { loadConfig } from './config.js';
import { createApp } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/apiRoutes.js';
import { openDatabase } from './db/connection.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createEventService } from './services/eventService.js';
import { createBookingService } from './services/bookingService.js';
import { createAuthService } from './services/authService.js';

const config = loadConfig();
if (typeof config.tokenSecret !== 'string' || config.tokenSecret.length < 16) {
  console.error('TOKEN_SECRET is missing or too short. Copy .env.example to .env and set a long random value.');
  process.exit(1);
}

// Build the pieces and hand each one its tools. Services never import the repository.
const repos = createSqliteRepository(openDatabase());
const gateway = createMockPaymentGateway();
const router = new Router();
registerApiRoutes(router, {
  eventService: createEventService({ repos }),
  bookingService: createBookingService({ repos, gateway }),
  authService: createAuthService({ repos, tokenSecret: config.tokenSecret }),
});

const server = createApp({ publicDir: config.publicDir, router });

server.listen(config.port, () => {
  console.log(`Server running at http://localhost:${server.address().port}`);
  console.log('Try /health, then press Ctrl+C to stop.');
});