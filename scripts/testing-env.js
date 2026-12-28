// Loaded before every test file (npm test; kept outside test/ so the runner does not count it as a test): a fixed key so data encrypted at rest can be read back in tests.
process.env.DATA_ENCRYPTION_KEY ??= '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0';
