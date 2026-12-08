import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './review/schema.js',
  out: './drizzle',
  dialect: 'sqlite',
});
