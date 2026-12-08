import '@testing-library/jest-dom/vitest';

// Keep unit and component tests off the developer's durable database.
process.env.A_E_DATABASE_PATH ??= ':memory:';
