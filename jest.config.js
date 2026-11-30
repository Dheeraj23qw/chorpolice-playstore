/**
 * Targeted unit tests for pure game/network logic (no device needed).
 * Native modules are replaced by lightweight fakes in /__mocks__.
 */
module.exports = {
  testEnvironment: "node",
  testMatch: ["**/?(*.)+(test).[jt]s?(x)"],
  testPathIgnorePatterns: ["/node_modules/", "/android/", "/dist/"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/$1",
    "^react-native-tcp-socket$": "<rootDir>/__mocks__/react-native-tcp-socket.js",
    "^react-native-mmkv$": "<rootDir>/__mocks__/react-native-mmkv.js",
  },
  transformIgnorePatterns: ["node_modules/(?!(nanoid|@reduxjs/toolkit|immer|redux|reselect)/)"],
  globals: { __DEV__: false },
};
