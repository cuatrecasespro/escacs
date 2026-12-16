import { defineConfig } from '@playwright/test';
// Each test runs two Stockfish workers; more parallel browsers starve the CPU and cause timeouts.
export default defineConfig({testDir:'tests/e2e', workers:2, use:{baseURL:'http://127.0.0.1:4175', channel:'msedge'}, webServer:{command:'npm run preview -- --host 127.0.0.1 --port 4175 --strictPort',url:'http://127.0.0.1:4175',reuseExistingServer:false}});
