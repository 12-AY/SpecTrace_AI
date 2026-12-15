// Runs in every test worker before the code under test is imported.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? '';
process.env.SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
process.env.WEB_ORIGIN = 'http://localhost:5173';
process.env.COOKIE_SECURE = 'false';
process.env.LLM_PROVIDER = 'mock';
// No job runs in the background of a test unless the test asks for it.
process.env.AI_RUNNER = 'manual';
process.env.LLM_MOCK_DELAY_MS = '0';
// The auth suites make dozens of register and login calls from one address; the rate-limit suite sets its own small limit.
process.env.AUTH_RATE_LIMIT = '1000';
