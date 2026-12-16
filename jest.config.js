module.exports = {
    testEnvironment: 'jsdom',
    clearMocks: true,
    collectCoverage: false,
    setupFilesAfterEnv: ['<rootDir>/config/jest/afterEnv.js'],
};
