import { loadConfig } from './config.js';
import { createApp } from './http/app.js';

const config = loadConfig();
const server = createApp({ publicDir: config.publicDir });

server.listen(config.port, () => {
  console.log(`Server running at http://localhost:${server.address().port}`);
  console.log('Try /health, then press Ctrl+C to stop.');
});
