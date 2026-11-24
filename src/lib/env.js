// Loads .env into process.env when the file exists. Import this module first.
// On hosting platforms the variables are set in the dashboard and there is no .env file.
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
// Render tells the app its own public address.
if (!process.env.PUBLIC_URL && process.env.RENDER_EXTERNAL_URL) process.env.PUBLIC_URL = process.env.RENDER_EXTERNAL_URL;
