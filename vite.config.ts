import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Serves /api from the dev server itself, so `npm run dev` is the whole app
 * on one port. Server code is loaded through Vite and reloads when edited.
 */
function api(): Plugin {
  return {
    name: 'amerikano-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? '';
        if (path !== '/api' && !path.startsWith('/api/')) {
          next();
          return;
        }
        server
          .ssrLoadModule('/src/server/node.ts')
          .then((mod) => mod.handleNode(req, res))
          .catch((error: Error) => {
            server.ssrFixStacktrace(error);
            next(error);
          });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), api()],
  build: {
    outDir: 'dist',
    target: 'es2022',
  },
});
