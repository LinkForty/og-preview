import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  treeshake: true,
  external: ['react', 'react-dom'],
  // Ship the stylesheet alongside the bundle so hosts can import
  // '@linkforty/og-react/styles'.
  publicDir: false,
  onSuccess: 'cp src/styles.css dist/styles.css',
});
